import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProviderInstanceId, type ProviderAuthState } from "@t3tools/contracts";
import * as PtyAdapter from "@t3tools/shared/PtyAdapter";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import { makeTerminalAuth } from "./terminalAuth.ts";

const instanceId = ProviderInstanceId.make("terminal-auth-test");

const makeHarness = (input: {
  readonly exitCode: number;
  readonly output?: string;
  readonly logout?: ReadonlyArray<ReadonlyArray<string>>;
}) =>
  Effect.gen(function* () {
    const spawned: PtyAdapter.PtySpawnInput[] = [];
    let changes = 0;
    const controller = yield* makeTerminalAuth({
      instanceId,
      binaryPath: process.execPath,
      cwd: process.cwd(),
      environment: process.env,
      credentialKey: "test",
      methods: [
        { id: "first", name: "First", args: ["login"] },
        { id: "second", name: "Second", args: ["login", "second"] },
      ],
      logout: input.logout ?? [],
      onChanged: Effect.sync(() => {
        changes++;
      }),
    }).pipe(
      Effect.provideService(PtyAdapter.PtyAdapter, {
        spawn: (spawn) =>
          Effect.sync(() => {
            spawned.push(spawn);
            return {
              pid: 1,
              write: () => {},
              resize: () => {},
              kill: () => {},
              onData: (callback) => {
                if (input.output) callback(input.output);
                return () => {};
              },
              onExit: (callback) => {
                callback({ exitCode: input.exitCode, signal: null });
                return () => {};
              },
            };
          }),
      }),
    );
    const phase = (phase: ProviderAuthState["phase"]) =>
      controller.subscribe("owner").pipe(
        Stream.filter((state) => state.phase === phase),
        Stream.runHead,
        Effect.map(Option.getOrThrow),
      );
    return { controller, phase, spawned, changes: () => changes };
  });

const layer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);

it.effect("runs the chosen login command and rechecks the provider once it succeeds", () =>
  Effect.gen(function* () {
    const { controller, phase, spawned, changes } = yield* makeHarness({ exitCode: 0 });
    yield* controller.start("owner", Effect.void, "second");
    yield* phase("succeeded");
    assert.deepEqual(
      spawned.map((spawn) => spawn.args),
      [["login", "second"]],
    );
    assert.strictEqual(changes(), 1);
  }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.effect("starts the first method by default and reports what a failed login printed", () =>
  Effect.gen(function* () {
    const { controller, phase, spawned, changes } = yield* makeHarness({
      exitCode: 1,
      output: "\u001b[31mNo active subscription\u001b[0m\r\n",
    });
    yield* controller.start("owner");
    const failed = yield* phase("failed");
    assert.deepEqual(spawned[0]?.args, ["login"]);
    assert.include(failed.message, "No active subscription");
    assert.strictEqual(changes(), 0);
  }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.effect("signs out when any saved login was removed, and fails when none was", () =>
  Effect.gen(function* () {
    const removed = ["-e", "process.exit(0)"];
    const missing = ["-e", "process.exit(1)"];
    const some = yield* makeHarness({ exitCode: 0, logout: [missing, removed] });
    assert.strictEqual((yield* some.controller.logout(Effect.void)).phase, "idle");
    assert.strictEqual(some.changes(), 1);

    const none = yield* makeHarness({ exitCode: 0, logout: [missing] });
    assert.strictEqual(
      (yield* none.controller.logout(Effect.void).pipe(Effect.result))._tag,
      "Failure",
    );
    assert.strictEqual(none.changes(), 0);
  }).pipe(Effect.scoped, Effect.provide(layer)),
);
