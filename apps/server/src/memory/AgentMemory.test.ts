import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { AGENT_MEMORY_MAX_LENGTH, ProjectId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import { ServerConfig } from "../config.ts";
import * as AgentMemory from "./AgentMemory.ts";

const layer = AgentMemory.layer.pipe(
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-agent-memory-" })),
  Layer.provideMerge(NodeServices.layer),
);
const projectId = ProjectId.make("project:one/../two");

it.effect("keeps each project's notes apart from the device's, inside the memory folder", () =>
  Effect.gen(function* () {
    const memory = yield* AgentMemory.AgentMemory;
    const { stateDir } = yield* ServerConfig;
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    expect(yield* memory.read({ projectId })).toEqual({ notes: "" });
    yield* memory.save({ projectId, note: "Uses pnpm" });
    yield* memory.save({ note: "Prefers short replies" });

    expect(yield* memory.read({ projectId })).toEqual({ notes: "- Uses pnpm\n" });
    expect(yield* memory.read({ projectId: ProjectId.make("PROJECT:one/../two") })).toEqual({
      notes: "",
    });
    expect(yield* memory.read({})).toEqual({ notes: "- Prefers short replies\n" });
    expect(yield* fs.readDirectory(path.join(stateDir, "memory", "projects"))).toHaveLength(1);
  }).pipe(Effect.provide(layer)),
);

it.effect("adds a note once, and replaces the one it names", () =>
  Effect.gen(function* () {
    const memory = yield* AgentMemory.AgentMemory;
    yield* memory.write({ notes: "# Mine\n\nWritten by hand", previousNotes: "" });
    yield* memory.save({ note: "Port 3000" });
    yield* memory.save({ note: "- Port 3000" });
    expect((yield* memory.read({})).notes).toBe("# Mine\n\nWritten by hand\n- Port 3000\n");

    yield* memory.save({ note: "Port 4000", replaces: "Port 3000" });
    expect((yield* memory.read({})).notes).toBe("# Mine\n\nWritten by hand\n- Port 4000\n");

    const missing = yield* Effect.flip(memory.save({ note: "Port 5000", replaces: "Port 3000" }));
    expect(missing.reason).toBe("noteNotFound");
  }).pipe(Effect.provide(layer)),
);

it.effect("keeps every note when several agents save at once", () =>
  Effect.gen(function* () {
    const memory = yield* AgentMemory.AgentMemory;
    const notes = Array.from({ length: 8 }, (_, index) => `Fact ${index}`);
    yield* Effect.forEach(notes, (note) => memory.save({ note }), { concurrency: "unbounded" });
    const saved = (yield* memory.read({})).notes;
    for (const note of notes) expect(saved).toContain(`- ${note}\n`);
  }).pipe(Effect.provide(layer)),
);

it.effect("refuses an edit of older notes, and notes past the limit", () =>
  Effect.gen(function* () {
    const memory = yield* AgentMemory.AgentMemory;
    yield* memory.save({ note: "From an agent" });
    const stale = yield* Effect.flip(memory.write({ notes: "Mine", previousNotes: "" }));
    expect(stale.reason).toBe("changed");
    expect((yield* memory.read({})).notes).toBe("- From an agent\n");

    yield* memory.write({
      notes: "x".repeat(AGENT_MEMORY_MAX_LENGTH),
      previousNotes: "- From an agent\n",
    });
    const full = yield* Effect.flip(memory.save({ note: "One more" }));
    expect(full.reason).toBe("full");
  }).pipe(Effect.provide(layer)),
);

it.effect("hands a chat its saved notes, but not to one a limited link started", () =>
  Effect.gen(function* () {
    const memory = yield* AgentMemory.AgentMemory;
    expect(yield* AgentMemory.forProvider(memory, { projectId })).toEqual([]);

    yield* memory.save({ projectId, note: "Staging runs on port 8443" });
    yield* memory.write({ notes: "é".repeat(2_000), previousNotes: "" });
    const entries = yield* AgentMemory.forProvider(memory, { projectId });
    expect(entries.map((entry) => entry.key)).toEqual(["t3_memory_project", "t3_memory_device"]);
    expect(entries[0]?.text).toContain("- Staging runs on port 8443");
    expect(entries[1]?.text).toContain("t3_memory_read");

    const linkOrigin = { sessionId: "session-1", label: "Laptop" };
    expect(yield* AgentMemory.forProvider(memory, { projectId, linkOrigin })).toEqual([]);
  }).pipe(Effect.provide(layer)),
);
