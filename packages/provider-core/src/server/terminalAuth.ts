import {
  ProviderSetupError,
  type ProviderAuthMethod,
  type ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import * as PtyAdapter from "@t3tools/shared/PtyAdapter";
import { resolveCommandPath, resolveSpawnCommand } from "@t3tools/shared/shell";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as NodeUtil from "node:util";

import * as ProviderAuthFlow from "./providerAuthFlow.ts";
import { spawnAndCollect } from "./snapshotProbe.ts";

const MAX_ERROR_MESSAGE_LENGTH = 500;
const MAX_LOGIN_OUTPUT_LINES = 5;

export const appendDetail = (detail: string, reason: string): string => {
  let message = reason.trim();
  if (message.length > MAX_ERROR_MESSAGE_LENGTH) {
    message = `${message.slice(0, MAX_ERROR_MESSAGE_LENGTH).trimEnd()}…`;
  }
  if (message.length === 0) return detail;
  const trimmed = detail.trimEnd();
  const prefix = trimmed.endsWith(".") ? `${trimmed} ` : `${trimmed}. `;
  return `${prefix}${message}`;
};

const lastPrintedLines = (output: string): string => {
  const lines = NodeUtil.stripVTControlCharacters(output)
    .split("\n")
    .map((line) => line.trimEnd())
    // A carriage return inside a line redraws it, so only the text after the last one is visible.
    .map((line) => line.slice(line.lastIndexOf("\r") + 1).trim())
    .filter((line) => line.length > 0)
    .slice(-MAX_LOGIN_OUTPUT_LINES)
    .join(" ");
  return lines.length > MAX_ERROR_MESSAGE_LENGTH
    ? `…${lines.slice(-MAX_ERROR_MESSAGE_LENGTH).trimStart()}`
    : lines;
};

/**
 * Runs a provider's own login command in a terminal the person sees and types into. The caller
 * reads `pty` when it builds the controller: sign-in runs in a fiber without that service.
 */
export const runSignInTerminal = Effect.fn("runSignInTerminal")(function* (
  options: {
    readonly instanceId: ProviderInstanceId;
    readonly pty: Option.Option<PtyAdapter.PtyAdapter["Service"]>;
    readonly command: string;
    readonly args: ReadonlyArray<string>;
    readonly cwd: string;
    readonly environment: NodeJS.ProcessEnv;
  },
  context: ProviderAuthFlow.ProviderAuthFlowContext,
) {
  const failure = (operation: string, detail: string, cause?: unknown) =>
    new ProviderSetupError({
      instanceId: options.instanceId,
      operation,
      detail,
      ...(cause === undefined ? {} : { cause }),
    });
  if (Option.isNone(options.pty))
    return yield* failure(
      "start",
      "Interactive provider login is unavailable on this environment.",
    );
  const exited = yield* Deferred.make<number>();
  const output = yield* Queue.sliding<string>(64);
  const process = yield* options.pty.value
    .spawn({
      shell: options.command,
      args: [...options.args],
      cwd: options.cwd,
      cols: 80,
      rows: 24,
      env: options.environment,
    })
    .pipe(
      Effect.mapError((cause) =>
        failure("start", "Could not open the provider sign-in terminal.", cause),
      ),
    );
  // Kept in the callback so output that arrives just before exit is not lost to the reader.
  let printed = "";
  const detachData = process.onData((data) => {
    printed = (printed + data).slice(-4_096);
    Queue.offerUnsafe(output, data.slice(-16_384));
  });
  const detachExit = process.onExit(({ exitCode }) => {
    Deferred.doneUnsafe(exited, Effect.succeed(exitCode));
  });
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      detachData();
      detachExit();
      try {
        process.kill();
      } catch {}
    }),
  );
  let transcript = "";
  let outputOffset = 0;
  const update = () =>
    context.setInteraction(
      { type: "terminal", id: "terminal", output: transcript, outputOffset },
      (response) =>
        response.type === "terminal"
          ? Effect.try({
              try: () => {
                if (response.size) process.resize(response.size.cols, response.size.rows);
                if (response.data)
                  process.write(PtyAdapter.ptyInput(response.data, response.binary));
              },
              catch: () =>
                failure("respond", "The provider sign-in terminal is no longer available."),
            })
          : Effect.void,
    );
  yield* update();
  yield* Queue.take(output).pipe(
    Effect.flatMap((data) => {
      outputOffset += data.length;
      transcript = (transcript + data).slice(-16_384);
      return update();
    }),
    Effect.forever,
    Effect.forkScoped,
  );
  if ((yield* Deferred.await(exited)) !== 0)
    return yield* failure(
      "start",
      appendDetail(
        "The provider login command did not finish successfully.",
        lastPrintedLines(printed),
      ),
    );
});

export interface TerminalAuthMethod {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly args: ReadonlyArray<string>;
}

/** Marks a provider whose driver signs in through `makeTerminalAuth`. */
export const withInAppSignIn = (provider: ServerProvider): ServerProvider => ({
  ...provider,
  setup: { canInstall: false, ...provider.setup, canAuthenticate: true },
});

/** In-app sign-in for a CLI that owns its login: the first method is the default. */
export const makeTerminalAuth = Effect.fn("makeTerminalAuth")(function* (options: {
  readonly instanceId: ProviderInstanceId;
  readonly binaryPath: string;
  readonly cwd: string;
  readonly environment: NodeJS.ProcessEnv;
  /** Instances with the same key share one saved login. */
  readonly credentialKey: string;
  readonly methods: ReadonlyArray<TerminalAuthMethod>;
  /** One command per saved login; empty when the CLI only signs out interactively. */
  readonly logout: ReadonlyArray<ReadonlyArray<string>>;
  readonly onChanged: Effect.Effect<unknown>;
}) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const pty = yield* Effect.serviceOption(PtyAdapter.PtyAdapter);
  const failure = (operation: string, detail: string, cause?: unknown) =>
    new ProviderSetupError({
      instanceId: options.instanceId,
      operation,
      detail,
      ...(cause === undefined ? {} : { cause }),
    });

  const signOut = Effect.fn("TerminalAuth.signOut")(function* (args: ReadonlyArray<string>) {
    const resolved = yield* resolveSpawnCommand(options.binaryPath, args, {
      env: options.environment,
    });
    const result = yield* spawnAndCollect(
      options.binaryPath,
      ChildProcess.make(resolved.command, resolved.args, {
        cwd: options.cwd,
        env: options.environment,
        shell: resolved.shell,
      }),
    );
    return result.code === 0;
  });

  const logout = Effect.forEach(options.logout, (args) => signOut(args)).pipe(
    Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    Effect.scoped,
    Effect.timeout("60 seconds"),
    Effect.mapError((cause) => failure("logout", "Could not sign out.", cause)),
    // A CLI with several logins reports an error for the ones that were never signed in.
    Effect.filterOrFail(
      (results) => results.includes(true),
      () => failure("logout", "Could not sign out."),
    ),
    Effect.andThen(options.onChanged),
    Effect.asVoid,
  );

  return yield* ProviderAuthFlow.make({
    instanceId: options.instanceId,
    credentialBinding: { owner: "provider", key: options.credentialKey },
    methods: Effect.succeed(
      options.methods.map(({ id, name, description }): ProviderAuthMethod => ({
        id,
        name,
        description: description ?? null,
        type: "terminal",
      })),
    ),
    // A person may need to create an account or find a code on another device first.
    timeoutMs: 900_000,
    authenticate: Effect.fn("TerminalAuth.authenticate")(function* (methodId, context) {
      const method = options.methods.find((candidate) => candidate.id === methodId);
      if (!method) return yield* failure("start", "This sign-in method is not available.");
      const command = yield* resolveCommandPath(options.binaryPath, {
        env: options.environment,
      }).pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
      );
      if (command === null)
        return yield* failure(
          "start",
          `\`${options.binaryPath}\` is not installed on this computer.`,
        );
      yield* runSignInTerminal(
        {
          instanceId: options.instanceId,
          pty,
          command,
          args: method.args,
          cwd: options.cwd,
          environment: options.environment,
        },
        context,
      );
      yield* context.verifying;
      yield* options.onChanged;
    }),
    logout,
  });
});
