import { type AgentMemoryError, OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as AgentMemory from "../../../memory/AgentMemory.ts";
import { assertNotLinked } from "../../linkOrigin.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { loadCaller, resolveProjectId } from "../../threadAccess.ts";
import { MemoryToolkit } from "./tools.ts";

const asFailure = (error: AgentMemoryError) =>
  new OrchestratorMcpFailure({
    code:
      error.reason === "full" || error.reason === "noteNotFound"
        ? "invalid_request"
        : "orchestration_error",
    message: error.message,
  });

export const layer = McpToolAccess.toLayer(MemoryToolkit, {
  t3_memory_read: McpToolAccess.readsAsCaller(() =>
    Effect.gen(function* () {
      const memory = yield* AgentMemory.AgentMemory;
      const caller = yield* loadCaller();
      yield* assertNotLinked(caller, "read this environment's memory");
      const projectId = yield* resolveProjectId(caller, undefined);
      const [project, device] = yield* Effect.all([memory.read({ projectId }), memory.read({})], {
        concurrency: 2,
      }).pipe(Effect.mapError(asFailure));
      return { project: project.notes, device: device.notes };
    }),
  ),
  t3_memory_save: McpToolAccess.actsAsCaller(({ note, scope, replaces }) =>
    Effect.gen(function* () {
      const memory = yield* AgentMemory.AgentMemory;
      const caller = yield* loadCaller();
      yield* assertNotLinked(caller, "change this environment's memory");
      const projectId = yield* resolveProjectId(caller, undefined);
      yield* memory
        .save({ ...(scope === "device" ? {} : { projectId }), note, replaces })
        .pipe(Effect.mapError(asFailure));
      return { saved: true };
    }),
  ),
});
