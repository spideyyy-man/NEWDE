import {
  type GitHubAccount,
  type GitHubAccountInput,
  type GitHubAccountList,
  type GitHubCommitFile,
  type GitHubCommitFilesInput,
  type GitHubCommitPage,
  type GitHubCommitsInput,
  GitHubLibraryError,
  type GitHubLibraryFailure,
  GitHubLogin,
  type GitHubRepository,
  type GitHubRepositoryDetail,
  type GitHubRepositoryInput,
  GitHubRepositoryName,
  type GitHubSignInPrompt,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Cache from "effect/Cache";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as VcsProcess from "../vcs/VcsProcess.ts";

const HOST = "github.com";
const API = "https://api.github.com";
const PAGE_SIZE = 100;
// shortcut: lists an account's 500 latest repositories, load further pages on demand if people have more
const MAX_PAGES = 5;
const COMMITS_PER_PAGE = 30;
const MAX_README_LENGTH = 200_000;
const MAX_PATCH_LENGTH = 12_000;

export class GitHubLibrary extends Context.Service<
  GitHubLibrary,
  {
    /** Every GitHub account this computer is signed in to, each with its own repositories. */
    readonly accounts: Effect.Effect<GitHubAccountList, GitHubLibraryError>;
    readonly repository: (
      input: GitHubRepositoryInput,
    ) => Effect.Effect<GitHubRepositoryDetail, GitHubLibraryError>;
    readonly commits: (
      input: GitHubCommitsInput,
    ) => Effect.Effect<GitHubCommitPage, GitHubLibraryError>;
    readonly commitFiles: (
      input: GitHubCommitFilesInput,
    ) => Effect.Effect<ReadonlyArray<GitHubCommitFile>, GitHubLibraryError>;
    /** Starts adding an account and returns the code to enter on GitHub. Ends an earlier attempt. */
    readonly startSignIn: Effect.Effect<GitHubSignInPrompt, GitHubLibraryError>;
    readonly waitForSignIn: Effect.Effect<{ readonly login: string | null }, GitHubLibraryError>;
    readonly cancelSignIn: Effect.Effect<void>;
    readonly signOut: (input: GitHubAccountInput) => Effect.Effect<void, GitHubLibraryError>;
  }
>()("t3/sourceControl/GitHubLibrary") {}

const AuthStatus = Schema.fromJsonString(
  Schema.Struct({
    hosts: Schema.Record(
      Schema.String,
      Schema.Array(
        Schema.Struct({ state: Schema.String, active: Schema.Boolean, login: Schema.String }),
      ),
    ),
  }),
);
const decodeAuthStatus = Schema.decodeUnknownOption(AuthStatus);
const isLogin = Schema.is(GitHubLogin);

const Total = Schema.Struct({ totalCount: Schema.Number });
const Page = Schema.Struct({
  hasNextPage: Schema.Boolean,
  endCursor: Schema.NullOr(Schema.String),
});

const RepositoryNode = Schema.Struct({
  nameWithOwner: GitHubRepositoryName,
  description: Schema.NullOr(Schema.String),
  url: Schema.String,
  homepageUrl: Schema.NullOr(Schema.String),
  openGraphImageUrl: Schema.String,
  usesCustomOpenGraphImage: Schema.Boolean,
  isPrivate: Schema.Boolean,
  isFork: Schema.Boolean,
  isArchived: Schema.Boolean,
  stargazerCount: Schema.Number,
  forkCount: Schema.Number,
  issues: Total,
  pullRequests: Total,
  primaryLanguage: Schema.NullOr(
    Schema.Struct({ name: Schema.String, color: Schema.NullOr(Schema.String) }),
  ),
  pushedAt: Schema.NullOr(Schema.String),
});

const REPOSITORY_FIELDS = `
  nameWithOwner description url homepageUrl openGraphImageUrl usesCustomOpenGraphImage
  isPrivate isFork isArchived stargazerCount forkCount pushedAt
  issues(states: OPEN) { totalCount }
  pullRequests(states: OPEN) { totalCount }
  primaryLanguage { name color }`;

const ACCOUNT_QUERY = `query ($after: String) {
  viewer {
    name
    avatarUrl(size: 96)
    repositories(
      first: ${PAGE_SIZE}, after: $after, orderBy: { field: PUSHED_AT, direction: DESC }
      affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]
      ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]
    ) { totalCount pageInfo { hasNextPage endCursor } nodes { ${REPOSITORY_FIELDS} } }
  }
}`;
const AccountAnswer = Schema.Struct({
  viewer: Schema.Struct({
    name: Schema.NullOr(Schema.String),
    avatarUrl: Schema.String,
    repositories: Schema.Struct({
      totalCount: Schema.Number,
      pageInfo: Page,
      // One an organization keeps behind its own sign-in comes back as null.
      nodes: Schema.Array(Schema.NullOr(RepositoryNode)),
    }),
  }),
});

const REPOSITORY_QUERY = `query ($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    ${REPOSITORY_FIELDS}
    createdAt
    watchers { totalCount }
    licenseInfo { name }
    repositoryTopics(first: 12) { nodes { topic { name } } }
    latestRelease { name tagName url }
    languages(first: 8, orderBy: { field: SIZE, direction: DESC }) {
      totalSize edges { size node { name color } }
    }
    refs(refPrefix: "refs/heads/", first: 100) { nodes { name } }
    defaultBranchRef { name target { ... on Commit { history { totalCount } } } }
  }
}`;
const RepositoryAnswer = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      ...RepositoryNode.fields,
      createdAt: Schema.String,
      watchers: Total,
      licenseInfo: Schema.NullOr(Schema.Struct({ name: Schema.String })),
      repositoryTopics: Schema.Struct({
        nodes: Schema.Array(Schema.Struct({ topic: Schema.Struct({ name: Schema.String }) })),
      }),
      latestRelease: Schema.NullOr(
        Schema.Struct({
          name: Schema.NullOr(Schema.String),
          tagName: Schema.String,
          url: Schema.String,
        }),
      ),
      languages: Schema.NullOr(
        Schema.Struct({
          totalSize: Schema.Number,
          edges: Schema.Array(
            Schema.Struct({
              size: Schema.Number,
              node: Schema.Struct({ name: Schema.String, color: Schema.NullOr(Schema.String) }),
            }),
          ),
        }),
      ),
      refs: Schema.NullOr(
        Schema.Struct({ nodes: Schema.Array(Schema.Struct({ name: Schema.String })) }),
      ),
      defaultBranchRef: Schema.NullOr(
        Schema.Struct({
          name: Schema.String,
          target: Schema.Struct({ history: Schema.optional(Total) }),
        }),
      ),
    }),
  ),
});

const COMMITS_QUERY = `query ($owner: String!, $name: String!, $ref: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    ref(qualifiedName: $ref) {
      target {
        ... on Commit {
          history(first: ${COMMITS_PER_PAGE}, after: $after) {
            pageInfo { hasNextPage endCursor }
            nodes {
              oid message committedDate url additions deletions
              author { name avatarUrl(size: 64) user { login } }
            }
          }
        }
      }
    }
  }
}`;
const CommitsAnswer = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      ref: Schema.NullOr(
        Schema.Struct({
          target: Schema.Struct({
            history: Schema.Struct({
              pageInfo: Page,
              nodes: Schema.Array(
                Schema.Struct({
                  oid: Schema.String,
                  message: Schema.String,
                  committedDate: Schema.String,
                  url: Schema.String,
                  additions: Schema.Number,
                  deletions: Schema.Number,
                  author: Schema.NullOr(
                    Schema.Struct({
                      name: Schema.NullOr(Schema.String),
                      avatarUrl: Schema.String,
                      user: Schema.NullOr(Schema.Struct({ login: Schema.String })),
                    }),
                  ),
                }),
              ),
            }),
          }),
        }),
      ),
    }),
  ),
});

const Contributors = Schema.Array(
  Schema.Struct({
    login: Schema.optional(Schema.String),
    avatar_url: Schema.optional(Schema.String),
  }),
);
const Pages = Schema.Struct({ html_url: Schema.optional(Schema.NullOr(Schema.String)) });
const CommitAnswer = Schema.Struct({
  files: Schema.optional(
    Schema.Array(
      Schema.Struct({
        filename: Schema.String,
        status: Schema.String,
        additions: Schema.Number,
        deletions: Schema.Number,
        patch: Schema.optional(Schema.String),
      }),
    ),
  ),
});

const decodeAccount = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ data: AccountAnswer })),
);
const decodeRepository = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ data: RepositoryAnswer })),
);
const decodeCommits = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ data: CommitsAnswer })),
);
const decodeContributors = Schema.decodeEffect(Schema.fromJsonString(Contributors));
const decodePages = Schema.decodeEffect(Schema.fromJsonString(Pages));
const decodeCommit = Schema.decodeEffect(Schema.fromJsonString(CommitAnswer));

/** Owners type this by hand, often without `https://`; anything but a web page is dropped. */
export function homepageUrl(text: string | null): string | null {
  const trimmed = text?.trim() ?? "";
  if (trimmed === "") return null;
  const url = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return URL.canParse(url) && /^https?:$/.test(new URL(url).protocol) ? url : null;
}

/** The one-time code and page `gh` prints before it starts waiting for GitHub. */
export function readSignInPrompt(output: string): GitHubSignInPrompt | null {
  const code = /\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/.exec(output)?.[0];
  const url = /https:\/\/github\.com\/login\/device\S*/.exec(output)?.[0];
  return code === undefined || url === undefined ? null : { code, url };
}

/** GitHub's own headline field cuts a long first line short. */
function splitMessage(message: string) {
  const [title = "", ...body] = message.trim().split("\n");
  return { title, body: body.join("\n").trim() };
}

const toRepository = (node: typeof RepositoryNode.Type): GitHubRepository => ({
  nameWithOwner: node.nameWithOwner,
  description: node.description,
  url: node.url,
  homepage: homepageUrl(node.homepageUrl),
  image: node.usesCustomOpenGraphImage ? node.openGraphImageUrl : null,
  isPrivate: node.isPrivate,
  isFork: node.isFork,
  isArchived: node.isArchived,
  stars: node.stargazerCount,
  forks: node.forkCount,
  openIssues: node.issues.totalCount,
  openPullRequests: node.pullRequests.totalCount,
  language: node.primaryLanguage,
  pushedAt: node.pushedAt,
});

const ownerAndName = (repository: string) => {
  const [owner = "", name = ""] = repository.split("/");
  return { owner, name };
};

function commitFileStatus(status: string): GitHubCommitFile["status"] {
  return status === "added" || status === "removed" || status === "renamed" ? status : "changed";
}

const fail = (reason: GitHubLibraryFailure, cause?: unknown) =>
  new GitHubLibraryError({ reason, ...(cause === undefined ? {} : { cause }) });

const make = Effect.gen(function* () {
  const vcsProcess = yield* VcsProcess.VcsProcess;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const httpClient = yield* HttpClient.HttpClient;
  const environment = yield* HostProcess.Environment;
  const cwd = yield* HostProcess.HomeDirectory;
  const scope = yield* Effect.scope;
  const signInLock = yield* Semaphore.make(1);

  // A token in the environment would answer for every account, and debug output would print one.
  const ghEnvironment = {
    GH_TOKEN: "",
    GITHUB_TOKEN: "",
    GH_DEBUG: "",
    GH_PROMPT_DISABLED: "1",
  };

  const gh = (
    operation: string,
    args: ReadonlyArray<string>,
    failure: GitHubLibraryFailure,
    allowNonZeroExit = false,
  ) =>
    vcsProcess
      .run({
        operation: `GitHubLibrary.${operation}`,
        command: "gh",
        args,
        cwd,
        env: ghEnvironment,
        allowNonZeroExit,
        timeoutMs: 60_000,
        concurrency: { key: "gh", limit: 4 },
      })
      .pipe(
        Effect.map((output) => output.stdout),
        Effect.mapError((error) =>
          error._tag === "VcsProcessSpawnError" &&
          error.cause instanceof PlatformError.PlatformError &&
          error.cause.reason._tag === "NotFound"
            ? fail("cliMissing", error)
            : // A busy computer answers late, which says nothing about the sign-in.
              fail(error._tag === "VcsProcessTimeoutError" ? "unreachable" : failure, error),
        ),
      );

  const signedIn = gh(
    "status",
    ["auth", "status", "--hostname", HOST, "--json", "hosts"],
    "unreachable",
  ).pipe(
    Effect.map((text) =>
      Option.match(decodeAuthStatus(text), {
        onNone: () => [],
        onSome: ({ hosts }) => (hosts[HOST] ?? []).filter(({ login }) => isLogin(login)),
      }),
    ),
  );

  /** Read from gh's own settings, without the network; empty while nobody is signed in. */
  const mainAccount = gh(
    "mainAccount",
    ["config", "get", "user", "--host", HOST],
    "signInFailed",
    true,
  ).pipe(Effect.map((text) => (isLogin(text.trim()) ? text.trim() : null)));

  const tokens = yield* Cache.makeWith(
    (login: string) =>
      gh("token", ["auth", "token", "--hostname", HOST, "--user", login], "signedOut").pipe(
        Effect.map((text) => Redacted.make(text.trim())),
      ),
    { capacity: 32, timeToLive: (exit) => (Exit.isSuccess(exit) ? "5 minutes" : 0) },
  );

  const send = Effect.fn("GitHubLibrary.send")(
    function* (login: string, request: HttpClientRequest.HttpClientRequest) {
      const token = yield* Cache.get(tokens, login);
      const response = yield* httpClient.execute(
        request.pipe(
          HttpClientRequest.bearerToken(token),
          HttpClientRequest.setHeader("user-agent", "ah777-code"),
        ),
      );
      const { status, headers } = response;
      if (status === 401) {
        yield* Cache.invalidate(tokens, login);
        return yield* fail("signedOut");
      }
      if (status === 429 || (status === 403 && headers["x-ratelimit-remaining"] === "0")) {
        return yield* fail("rateLimited");
      }
      if (status === 403 || status === 404 || status === 409) return yield* fail("notFound");
      if (status < 200 || status >= 300) return yield* fail("unreachable");
      return yield* response.text;
    },
    // Client spans would record private repository names.
    Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
    Effect.timeout("30 seconds"),
    Effect.mapError((error) =>
      error._tag === "GitHubLibraryError" ? error : fail("unreachable", error),
    ),
  );

  const query = <A>(
    login: string,
    decode: (body: string) => Effect.Effect<{ readonly data: A }, Schema.SchemaError>,
    text: string,
    variables: Record<string, string | null>,
  ) =>
    send(
      login,
      HttpClientRequest.post(`${API}/graphql`).pipe(
        HttpClientRequest.bodyJsonUnsafe({ query: text, variables }),
      ),
    ).pipe(
      Effect.flatMap((body) =>
        decode(body).pipe(Effect.mapError((cause) => fail("unreachable", cause))),
      ),
      Effect.map(({ data }) => data),
    );

  const rest = (login: string, path: string, accept = "application/vnd.github+json") =>
    send(
      login,
      HttpClientRequest.get(`${API}/${path}`).pipe(HttpClientRequest.setHeader("accept", accept)),
    );

  const restJson = <A>(
    login: string,
    path: string,
    decode: (body: string) => Effect.Effect<A, Schema.SchemaError>,
  ) =>
    rest(login, path).pipe(
      Effect.flatMap((body) =>
        decode(body).pipe(Effect.mapError((cause) => fail("unreachable", cause))),
      ),
    );

  const readAccount = Effect.fn("GitHubLibrary.readAccount")(function* (
    login: string,
    isMain: boolean,
  ) {
    const repositories: Array<GitHubRepository> = [];
    let after: string | null = null;
    for (let page = 1; ; page++) {
      const { viewer }: typeof AccountAnswer.Type = yield* query(
        login,
        decodeAccount,
        ACCOUNT_QUERY,
        { after },
      );
      for (const node of viewer.repositories.nodes) {
        if (node !== null) repositories.push(toRepository(node));
      }
      after = viewer.repositories.pageInfo.endCursor;
      if (page < MAX_PAGES && viewer.repositories.pageInfo.hasNextPage) continue;
      return {
        login,
        name: viewer.name,
        avatarUrl: viewer.avatarUrl,
        isMain,
        failure: null,
        repositories,
        totalRepositories: viewer.repositories.totalCount,
      } satisfies GitHubAccount;
    }
  });

  const accounts = signedIn.pipe(
    Effect.flatMap((logins) =>
      Effect.forEach(
        logins,
        ({ login, active }) =>
          readAccount(login, active).pipe(
            // One broken sign-in must not hide the other accounts.
            Effect.catch((error) =>
              Effect.succeed<GitHubAccount>({
                login,
                name: null,
                avatarUrl: null,
                isMain: active,
                failure: error.reason,
                repositories: [],
                totalRepositories: 0,
              }),
            ),
          ),
        { concurrency: 4 },
      ),
    ),
    Effect.map((list): GitHubAccountList => ({ canSignIn: true, accounts: list })),
    Effect.catchIf(
      (error) => error.reason === "cliMissing",
      () => Effect.succeed<GitHubAccountList>({ canSignIn: false, accounts: [] }),
    ),
    Effect.withSpan("GitHubLibrary.accounts"),
  );

  const repository = Effect.fn("GitHubLibrary.repository")(function* (
    input: GitHubRepositoryInput,
  ) {
    const { login } = input;
    const path = `repos/${input.repository}`;
    // The page is still useful when one of these extras cannot be read.
    const [answer, readme, contributors, site] = yield* Effect.all(
      [
        query(login, decodeRepository, REPOSITORY_QUERY, ownerAndName(input.repository)),
        rest(login, `${path}/readme`, "application/vnd.github.raw+json").pipe(Effect.option),
        restJson(login, `${path}/contributors?per_page=12`, decodeContributors).pipe(Effect.option),
        restJson(login, `${path}/pages`, decodePages).pipe(Effect.option),
      ],
      { concurrency: "unbounded" },
    );
    const found = answer.repository;
    if (found === null) return yield* fail("notFound");
    const base = toRepository(found);
    const { languages, defaultBranchRef, latestRelease } = found;
    return {
      repository: {
        ...base,
        homepage: base.homepage ?? homepageUrl(Option.getOrUndefined(site)?.html_url ?? null),
      },
      createdAt: found.createdAt,
      defaultBranch: defaultBranchRef?.name ?? null,
      branches: found.refs?.nodes.map(({ name }) => name) ?? [],
      totalCommits: defaultBranchRef?.target.history?.totalCount ?? 0,
      watchers: found.watchers.totalCount,
      license: found.licenseInfo?.name ?? null,
      topics: found.repositoryTopics.nodes.map(({ topic }) => topic.name),
      latestRelease:
        latestRelease === null
          ? null
          : { name: latestRelease.name || latestRelease.tagName, url: latestRelease.url },
      languages:
        languages === null || languages.totalSize === 0
          ? []
          : languages.edges.map(({ size, node }) => ({
              ...node,
              share: size / languages.totalSize,
            })),
      contributors: Option.getOrElse(contributors, () => []).flatMap((person) =>
        person.login === undefined || person.avatar_url === undefined
          ? []
          : [{ login: person.login, avatarUrl: person.avatar_url }],
      ),
      readme: Option.match(readme, {
        onNone: () => null,
        onSome: (text) => (text.trim() === "" ? null : text.slice(0, MAX_README_LENGTH)),
      }),
    } satisfies GitHubRepositoryDetail;
  });

  const commits = Effect.fn("GitHubLibrary.commits")(function* (input: GitHubCommitsInput) {
    const answer = yield* query(input.login, decodeCommits, COMMITS_QUERY, {
      ...ownerAndName(input.repository),
      ref: `refs/heads/${input.branch}`,
      after: input.after,
    });
    const history = answer.repository?.ref?.target.history;
    if (history === undefined) return yield* fail("notFound");
    return {
      commits: history.nodes.map((node) => ({
        sha: node.oid,
        ...splitMessage(node.message),
        committedAt: node.committedDate,
        url: node.url,
        additions: node.additions,
        deletions: node.deletions,
        author: {
          name: node.author?.name ?? node.author?.user?.login ?? "",
          avatarUrl: node.author?.avatarUrl ?? null,
        },
      })),
      next: history.pageInfo.hasNextPage ? history.pageInfo.endCursor : null,
    } satisfies GitHubCommitPage;
  });

  const commitFiles = Effect.fn("GitHubLibrary.commitFiles")(function* (
    input: GitHubCommitFilesInput,
  ) {
    const answer = yield* restJson(
      input.login,
      `repos/${input.repository}/commits/${input.sha}`,
      decodeCommit,
    );
    return (answer.files ?? []).map((file): GitHubCommitFile => ({
      path: file.filename,
      status: commitFileStatus(file.status),
      additions: file.additions,
      deletions: file.deletions,
      patch: file.patch?.slice(0, MAX_PATCH_LENGTH) ?? null,
    }));
  });

  interface SignIn {
    readonly fiber: Fiber.Fiber<void>;
    readonly done: Deferred.Deferred<{ readonly login: string | null }, GitHubLibraryError>;
  }
  let signIn: SignIn | null = null;

  const runSignIn = Effect.fn("GitHubLibrary.runSignIn")(function* (
    prompt: Deferred.Deferred<GitHubSignInPrompt, GitHubLibraryError>,
  ) {
    const main = yield* mainAccount;
    const child = yield* spawner.spawn(
      ChildProcess.make("gh", ["auth", "login", "--hostname", HOST, "--web", "--skip-ssh-key"], {
        cwd,
        env: { ...environment, ...ghEnvironment },
        stdin: "ignore",
        stdout: "ignore",
      }),
    );
    let output = "";
    yield* child.stderr.pipe(
      Stream.decodeText(),
      Stream.runForEach((text) => {
        output = (output + text).slice(-4_000);
        const found = readSignInPrompt(output);
        return found === null ? Effect.void : Deferred.succeed(prompt, found);
      }),
    );
    if (Number(yield* child.exitCode) !== 0) return yield* fail("signInFailed");
    return yield* Effect.uninterruptible(
      Effect.gen(function* () {
        const login = yield* mainAccount;
        // gh makes a new account the main one, which would change who the user's pushes come from.
        if (main !== null && main !== login) {
          yield* gh(
            "switch",
            ["auth", "switch", "--hostname", HOST, "--user", main],
            "signInFailed",
          );
        }
        if (login !== null) yield* Cache.invalidate(tokens, login);
        return { login };
      }),
    );
  }, Effect.scoped);

  const cancelSignIn = Effect.suspend(() => {
    const current = signIn;
    signIn = null;
    if (current === null) return Effect.void;
    return Fiber.interrupt(current.fiber).pipe(
      Effect.andThen(Deferred.fail(current.done, fail("signInEnded"))),
      Effect.asVoid,
    );
  });

  const startSignIn = Effect.gen(function* () {
    yield* cancelSignIn;
    const prompt = yield* Deferred.make<GitHubSignInPrompt, GitHubLibraryError>();
    const done = yield* Deferred.make<{ readonly login: string | null }, GitHubLibraryError>();
    const fiber = yield* runSignIn(prompt).pipe(
      Effect.timeout("15 minutes"),
      Effect.mapError((error) => {
        if (error._tag === "GitHubLibraryError") return error;
        const missing =
          error instanceof PlatformError.PlatformError && error.reason._tag === "NotFound";
        return fail(missing ? "cliMissing" : "signInFailed", error);
      }),
      Effect.onExit((exit) =>
        Effect.andThen(
          Deferred.done(done, exit),
          Deferred.fail(
            prompt,
            Option.getOrElse(Exit.findErrorOption(exit), () => fail("signInFailed")),
          ),
        ),
      ),
      Effect.ignoreCause,
      Effect.forkIn(scope),
    );
    signIn = { fiber, done };
    return yield* Deferred.await(prompt).pipe(
      Effect.timeoutOrElse({
        duration: "2 minutes",
        orElse: () => cancelSignIn.pipe(Effect.andThen(Effect.fail(fail("signInFailed")))),
      }),
    );
  }).pipe(signInLock.withPermits(1), Effect.withSpan("GitHubLibrary.startSignIn"));

  const waitForSignIn = Effect.suspend(() =>
    signIn === null ? Effect.fail(fail("signInEnded")) : Deferred.await(signIn.done),
  );

  const signOut = Effect.fn("GitHubLibrary.signOut")(function* ({ login }: GitHubAccountInput) {
    yield* gh("signOut", ["auth", "logout", "--hostname", HOST, "--user", login], "signOutFailed");
    yield* Cache.invalidate(tokens, login);
  });

  return GitHubLibrary.of({
    accounts,
    repository,
    commits,
    commitFiles,
    startSignIn,
    waitForSignIn,
    cancelSignIn,
    signOut,
  });
});

export const layer = Layer.effect(GitHubLibrary, make);
