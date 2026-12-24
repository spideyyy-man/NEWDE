import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { ServerConfig } from "../config.ts";

export interface MergeChecklistKey {
  readonly provider: string;
  readonly host: string;
  readonly repository: string;
  readonly number: number;
}

export class MergeChecklistTicksError extends Schema.TaggedError<MergeChecklistTicksError>()(
  "MergeChecklistTicksError",
  { cause: Schema.Defect() },
) {}

/** Which checklist items are ticked on each change request, by the item's text. */
export class MergeChecklistTicks extends Context.Service<
  MergeChecklistTicks,
  {
    readonly read: (
      key: MergeChecklistKey,
    ) => Effect.Effect<ReadonlyArray<string>, MergeChecklistTicksError>;
    readonly set: (
      key: MergeChecklistKey,
      text: string,
      ticked: boolean,
    ) => Effect.Effect<void, MergeChecklistTicksError>;
  }
>()("t3/pullRequest/MergeChecklistTicks") {}

const Ticks = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Array(Schema.String)));
const decodeTicks = Schema.decodeEffect(Ticks);
const encodeTicks = Schema.encodeEffect(Ticks);

const keyOf = ({ provider, host, repository, number }: MergeChecklistKey) =>
  JSON.stringify([provider, host.toLowerCase(), repository.toLowerCase(), number]);

// A file, not a table: a fork's own migration number would hide a later upstream one.
export const make = Effect.gen(function* () {
  const { stateDir } = yield* ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const lock = yield* Semaphore.make(1);
  const file = path.join(stateDir, "merge-checklist-ticks.json");

  // An unreadable file is an error, so it can never count as "nothing to tick".
  const load = fs.readFileString(file).pipe(
    Effect.catchIf(
      (error) => error.reason._tag === "NotFound",
      () => Effect.succeed("{}"),
    ),
    Effect.flatMap(decodeTicks),
    Effect.mapError((cause) => new MergeChecklistTicksError({ cause })),
  );

  const read = Effect.fn("MergeChecklistTicks.read")(function* (key: MergeChecklistKey) {
    return (yield* load)[keyOf(key)] ?? [];
  });

  const set = Effect.fn("MergeChecklistTicks.set")(
    function* (key: MergeChecklistKey, text: string, ticked: boolean) {
      const { [keyOf(key)]: current = [], ...others } = yield* load;
      const rest = current.filter((entry) => entry !== text);
      const next = ticked ? [...rest, text] : rest;
      const contents = yield* encodeTicks(
        next.length === 0 ? others : { ...others, [keyOf(key)]: next },
      ).pipe(Effect.mapError((cause) => new MergeChecklistTicksError({ cause })));
      yield* writeFileStringAtomically({ filePath: file, contents }).pipe(
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
        Effect.mapError((cause) => new MergeChecklistTicksError({ cause })),
      );
    },
    (effect) => lock.withPermits(1)(effect),
  );

  return MergeChecklistTicks.of({ read, set });
});

export const layer = Layer.effect(MergeChecklistTicks, make);
