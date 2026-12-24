import {
  ProviderSetupError,
  type ProviderAuthMethod,
  type ProviderInstanceId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import * as ProviderAuthFlow from "@t3tools/provider-core/server/providerAuthFlow";
import { spawnAndCollect } from "@t3tools/provider-core/server/snapshotProbe";
import { resolveSpawnCommand } from "@t3tools/shared/shell";

const METHODS: ReadonlyArray<ProviderAuthMethod> = [
  {
    id: "claudeai",
    name: "Claude account",
    description: "Pro, Max, Team or Enterprise plan.",
    type: "agent",
  },
  {
    id: "console",
    name: "Anthropic Console",
    description: "Pay per use with API billing.",
    type: "agent",
  },
];

// `claude auth login` prints the link as an OSC 8 hyperlink; its escape bytes are outside `!-~`.
export const claudeSignInUrl = (line: string) =>
  line.match(/https:\/\/[!-~]+?\/oauth\/[!-~]+/)?.[0];

export const makeClaudeAuth = Effect.fn("makeClaudeAuth")(function* (options: {
  readonly instanceId: ProviderInstanceId;
  readonly binaryPath: string;
  readonly configDir: string;
  readonly cwd: string;
  readonly environment: NodeJS.ProcessEnv;
  readonly onChanged: Effect.Effect<void>;
}) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fileSystem = yield* FileSystem.FileSystem;
  const failure = (operation: string, detail: string, cause?: unknown) =>
    new ProviderSetupError({
      instanceId: options.instanceId,
      operation,
      detail,
      ...(cause === undefined ? {} : { cause }),
    });
  const command = Effect.fn("ClaudeAuth.command")(function* (args: ReadonlyArray<string>) {
    const resolved = yield* resolveSpawnCommand(options.binaryPath, args, {
      env: options.environment,
    });
    return ChildProcess.make(resolved.command, resolved.args, {
      cwd: options.cwd,
      env: options.environment,
      shell: resolved.shell,
    });
  });

  const authenticate = Effect.fn("ClaudeAuth.authenticate")(function* (
    methodId: string,
    context: ProviderAuthFlow.ProviderAuthFlowContext,
  ) {
    // A new account's folder may not exist yet; the CLI keeps its sign-in there.
    yield* fileSystem
      .makeDirectory(options.configDir, { recursive: true })
      .pipe(
        Effect.mapError((cause) =>
          failure("start", "Could not create this account's Claude folder.", cause),
        ),
      );
    const child = yield* command(["auth", "login", `--${methodId}`]).pipe(
      Effect.flatMap((login) => spawner.spawn(login)),
      Effect.mapError((cause) => failure("start", "Could not start Claude sign-in.", cause)),
    );
    const codes = yield* Queue.unbounded<string>();
    yield* Stream.fromQueue(codes).pipe(
      Stream.map((value) => `${value.trim()}\n`),
      Stream.encodeText,
      Stream.run(child.stdin),
      Effect.ignore,
      Effect.forkScoped,
    );
    let linked = false;
    let codeSent = false;
    // The CLI also opens a browser on this machine. A link opened on another device ends on a
    // page with a code, which the CLI reads from stdin; it explains a rejected code on stderr.
    const askForCode = (label: string) =>
      context.setInteraction(
        { type: "credentials", id: "code", fields: [{ name: "code", label, secret: true }] },
        (response) =>
          response.type === "credentials" && response.values.code?.trim()
            ? Queue.offer(codes, response.values.code).pipe(
                Effect.andThen(
                  Effect.sync(() => {
                    codeSent = true;
                  }),
                ),
              )
            : Effect.void,
      );
    const output = yield* child.stdout.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) => {
        const url = linked ? undefined : claudeSignInUrl(line);
        if (url === undefined) return Effect.void;
        linked = true;
        return context.setInteraction(
          { type: "browser", id: "browser", url, requiresConsent: true },
          (response) =>
            response.type === "browser" && response.action === "accept"
              ? askForCode("Code from the Claude page, if it shows one")
              : Effect.void,
        );
      }),
      Effect.forkScoped,
    );
    yield* child.stderr.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) =>
        codeSent && line.trim() ? askForCode(line.trim().slice(0, 200)) : Effect.void,
      ),
      Effect.ignore,
      Effect.forkScoped,
    );
    const exitCode = yield* Fiber.join(output).pipe(
      Effect.andThen(child.exitCode),
      Effect.mapError((cause) => failure("start", "Claude sign-in stopped unexpectedly.", cause)),
    );
    if (Number(exitCode) !== 0)
      return yield* failure("start", "Claude could not finish signing in. Start sign-in again.");
    yield* context.verifying;
    yield* options.onChanged;
  });

  const logout = command(["auth", "logout"]).pipe(
    Effect.flatMap((logoutCommand) => spawnAndCollect(options.binaryPath, logoutCommand)),
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    Effect.scoped,
    Effect.mapError((cause) => failure("logout", "Claude could not sign out.", cause)),
    Effect.flatMap((result) =>
      result.code === 0
        ? Effect.void
        : Effect.fail(failure("logout", "Claude could not sign out.")),
    ),
    Effect.andThen(options.onChanged),
  );

  return yield* ProviderAuthFlow.make({
    instanceId: options.instanceId,
    // Accounts that share a config folder share one sign-in.
    credentialBinding: { owner: "provider", key: `claude:${options.configDir}` },
    methods: Effect.succeed(METHODS),
    authenticate,
    logout,
  });
});
