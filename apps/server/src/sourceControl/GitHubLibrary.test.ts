import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { VcsProcessTimeoutError } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as GitHubLibrary from "./GitHubLibrary.ts";

const node = (nameWithOwner: string, extra: object = {}) => ({
  nameWithOwner,
  description: null,
  url: `https://github.com/${nameWithOwner}`,
  homepageUrl: "",
  openGraphImageUrl: "https://opengraph.example/stock",
  usesCustomOpenGraphImage: false,
  isPrivate: false,
  isFork: false,
  isArchived: false,
  stargazerCount: 1,
  forkCount: 0,
  issues: { totalCount: 0 },
  pullRequests: { totalCount: 0 },
  primaryLanguage: null,
  pushedAt: null,
  ...extra,
});

const viewer = (nodes: ReadonlyArray<object | null>, next: string | null = null) => ({
  data: {
    viewer: {
      name: null,
      avatarUrl: "https://avatars.example/a",
      repositories: {
        totalCount: nodes.length,
        pageInfo: { hasNextPage: next !== null, endCursor: next },
        nodes,
      },
    },
  },
});

const statusOutput = JSON.stringify({
  hosts: {
    "github.com": [
      { state: "success", active: true, login: "ana" },
      { state: "success", active: false, login: "ben" },
    ],
  },
});

const said = (stdout: string) =>
  Effect.succeed({
    exitCode: ChildProcessSpawner.ExitCode(0),
    stdout,
    stderr: "",
    stdoutTruncated: false,
    stderrTruncated: false,
  });

const signedInTwice: VcsProcess.VcsProcess["Service"]["run"] = ({ args }) =>
  said(args[1] === "status" ? statusOutput : `token-${args.at(-1)}\n`);

/** `answer` sees whose token was sent, so a test can tell the accounts apart. */
const withLibrary = <A, E>(
  answer: (request: { token: string; url: string; body: string }) => Response,
  use: (library: GitHubLibrary.GitHubLibrary["Service"]) => Effect.Effect<A, E>,
  run = signedInTwice,
  spawner?: ChildProcessSpawner.ChildProcessSpawner["Service"],
) =>
  GitHubLibrary.GitHubLibrary.pipe(
    Effect.flatMap(use),
    Effect.provide(
      GitHubLibrary.layer.pipe(
        Layer.provide(
          spawner === undefined
            ? Layer.empty
            : Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner),
        ),
        Layer.provide(
          Layer.mergeAll(
            Layer.mock(VcsProcess.VcsProcess)({
              run,
            }),
            Layer.succeed(
              HttpClient.HttpClient,
              HttpClient.make((request) =>
                Effect.sync(() =>
                  HttpClientResponse.fromWeb(
                    request,
                    answer({
                      token: request.headers.authorization ?? "",
                      url: request.url,
                      body:
                        request.body._tag === "Uint8Array"
                          ? new TextDecoder().decode(request.body.body)
                          : "",
                    }),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
    Effect.provide(NodeServices.layer),
  );

it.effect("reads each account with its own sign-in, and keeps the others when one is refused", () =>
  withLibrary(
    ({ token, body }) => {
      if (token !== "Bearer token-ana") return new Response("", { status: 401 });
      return Response.json(
        body.includes('"after":null')
          ? viewer([node("ana/one", { homepageUrl: "one.example" }), null], "page-2")
          : viewer([node("ana/two")]),
      );
    },
    (library) =>
      Effect.gen(function* () {
        const { canSignIn, accounts } = yield* library.accounts;
        assert.isTrue(canSignIn);
        assert.deepStrictEqual(
          accounts.map((account) => [
            account.login,
            account.isMain,
            account.failure,
            account.repositories.map(({ nameWithOwner }) => nameWithOwner),
          ]),
          [
            ["ana", true, null, ["ana/one", "ana/two"]],
            ["ben", false, "signedOut", []],
          ],
        );
        const [first] = accounts[0]!.repositories;
        assert.strictEqual(first?.homepage, "https://one.example");
        assert.isNull(first?.image ?? null);
      }),
  ),
);

it.effect("says a hidden repository is missing and a used-up limit is temporary", () =>
  withLibrary(
    ({ token }) =>
      token === "Bearer token-ana"
        ? Response.json({ data: { repository: null }, errors: [{ type: "NOT_FOUND" }] })
        : new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0" } }),
    (library) =>
      Effect.gen(function* () {
        const input = { repository: "ana/secret", branch: "main", after: null };
        const missing = yield* Effect.flip(library.commits({ ...input, login: "ana" }));
        assert.strictEqual(missing.reason, "notFound");
        const limited = yield* Effect.flip(library.commits({ ...input, login: "ben" }));
        assert.strictEqual(limited.reason, "rateLimited");
      }),
  ),
);

it.effect("does not take a computer too busy to answer for one without accounts", () =>
  withLibrary(
    () => new Response(""),
    (library) =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(library.accounts);
        assert.strictEqual(error.reason, "unreachable");
      }),
    () =>
      Effect.fail(
        new VcsProcessTimeoutError({ operation: "status", command: "gh", cwd: "/", timeoutMs: 1 }),
      ),
  ),
);

it.effect("leaves pushes on the main account after another one is added", () => {
  const calls: Array<string> = [];
  let active = "ana";
  const spawner = ChildProcessSpawner.make(() =>
    Effect.sync(() => {
      active = "cleo";
      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        stdin: Sink.drain,
        stdout: Stream.empty,
        stderr: Stream.encodeText(
          Stream.make("code: AB12-CD34\n", "https://github.com/login/device\n"),
        ),
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      });
    }),
  );
  return withLibrary(
    () => new Response(""),
    (library) =>
      Effect.gen(function* () {
        const prompt = yield* library.startSignIn;
        assert.strictEqual(prompt.code, "AB12-CD34");
        assert.deepStrictEqual(yield* library.waitForSignIn, { login: "cleo" });
        assert.deepStrictEqual(calls, ["auth switch --hostname github.com --user ana"]);
      }),
    ({ args }) =>
      Effect.suspend(() => {
        if (args[0] === "config") return said(`${active}\n`);
        calls.push(args.join(" "));
        return said("");
      }),
    spawner,
  );
});

it("reads the code and page gh prints, once both are there", () => {
  const output =
    "! First copy your one-time code: AB12-CD34\nOpen this URL to continue in your web browser: https://github.com/login/device\n";
  assert.deepStrictEqual(GitHubLibrary.readSignInPrompt(output), {
    code: "AB12-CD34",
    url: "https://github.com/login/device",
  });
  assert.isNull(GitHubLibrary.readSignInPrompt("! First copy your one-time code: AB12-CD34"));
});

it("keeps only web pages as a repository's site", () => {
  assert.strictEqual(GitHubLibrary.homepageUrl(" zoo.example/a "), "https://zoo.example/a");
  assert.strictEqual(GitHubLibrary.homepageUrl("http://zoo.example"), "http://zoo.example");
  assert.isNull(GitHubLibrary.homepageUrl("javascript:alert(1)"));
  assert.isNull(GitHubLibrary.homepageUrl(""));
});
