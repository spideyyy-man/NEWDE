import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProjectId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import { ServerConfig } from "../../../config.ts";
import * as AgentMemory from "../../../memory/AgentMemory.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as MemoryHandlers from "./handlers.ts";
import { MemoryToolkit } from "./tools.ts";

const threadId = ThreadId.make("thread:memory");

it.effect("saves to the calling chat's project or the device, and reads both back", () => {
  const layerDependencies = Layer.mergeAll(
    Layer.succeed(McpInvocationContext.McpInvocationContext, {
      environmentId: EnvironmentId.make("environment:memory"),
      requestNamespace: "provider:memory",
      thread: {
        threadId,
        providerSessionId: "provider:memory",
        providerInstanceId: ProviderInstanceId.make("codex"),
      },
      client: undefined,
      capabilities: new Set(["orchestration" as const]),
      issuedAt: 0,
    }),
    // Chats that ask before each change can still remember things.
    Layer.mock(ThreadManagement.ThreadManagementService)({
      getThreadShell: () =>
        Effect.succeed(liveThreadShell(threadId, { runtimeMode: "approval-required" })),
    }),
    AgentMemory.layer.pipe(
      Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-memory-tools-" })),
      Layer.provide(NodeServices.layer),
    ),
  );
  return Effect.gen(function* () {
    const toolkit = yield* MemoryToolkit;
    const memory = yield* AgentMemory.AgentMemory;
    const last = <A, E, R>(stream: Stream.Stream<{ readonly result: A }, E, R>) =>
      Stream.runCollect(stream).pipe(Effect.map((parts) => parts.at(-1)?.result));
    const save = (params: Parameters<typeof toolkit.handle<"t3_memory_save">>[1]) =>
      toolkit.handle("t3_memory_save", params).pipe(Stream.unwrap, last);

    expect(yield* save({ note: "Uses pnpm", scope: "project" })).toEqual({ saved: true });
    expect(yield* save({ note: "Short replies", scope: "device" })).toEqual({ saved: true });
    expect(yield* toolkit.handle("t3_memory_read", {}).pipe(Stream.unwrap, last)).toEqual({
      project: "- Uses pnpm\n",
      device: "- Short replies\n",
    });
    expect(yield* memory.read({ projectId: ProjectId.make("project:mcp-test") })).toEqual({
      notes: "- Uses pnpm\n",
    });
    expect(yield* save({ note: "New", scope: "project", replaces: "Gone" })).toMatchObject({
      code: "invalid_request",
    });
  }).pipe(
    Effect.provide(
      McpToolAccess.HandlersLayer.layer(MemoryHandlers.layer).pipe(
        Layer.provideMerge(layerDependencies),
      ),
    ),
  );
});
