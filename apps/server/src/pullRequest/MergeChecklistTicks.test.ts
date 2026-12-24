import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import { ServerConfig } from "../config.ts";
import * as MergeChecklistTicks from "./MergeChecklistTicks.ts";

const layer = ServerConfig.layerTest(process.cwd(), { prefix: "t3-merge-ticks-" }).pipe(
  Layer.provideMerge(NodeServices.layer),
);
const key = { provider: "github", host: "github.com", repository: "acme/web", number: 1 };

it.effect("keeps ticks through a restart, and every tick made at once", () =>
  Effect.gen(function* () {
    const before = yield* MergeChecklistTicks.make;
    const texts = ["a", "b", "c", "d"];
    yield* Effect.forEach(texts, (text) => before.set(key, text, true), {
      concurrency: "unbounded",
    });
    const after = yield* MergeChecklistTicks.make;
    expect([...(yield* after.read(key))].sort()).toEqual(texts);
    expect(yield* after.read({ ...key, number: 2 })).toEqual([]);
  }).pipe(Effect.provide(layer)),
);

it.effect("fails instead of reporting no ticks when the file is damaged", () =>
  Effect.gen(function* () {
    const { stateDir } = yield* ServerConfig;
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const ticks = yield* MergeChecklistTicks.make;
    yield* ticks.set(key, "a", true);
    yield* fs.writeFileString(path.join(stateDir, "merge-checklist-ticks.json"), "{oops");
    expect((yield* Effect.flip(ticks.read(key)))._tag).toBe("MergeChecklistTicksError");
    expect((yield* Effect.flip(ticks.set(key, "b", true)))._tag).toBe("MergeChecklistTicksError");
  }).pipe(Effect.provide(layer)),
);
