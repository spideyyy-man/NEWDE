import type { DiscoveredLocalServer } from "@t3tools/contracts";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  findProjectServer,
  layoutProjectMap,
  type MapThread,
  previewCommand,
  teamPrompt,
} from "./ProjectsPage.logic";

const environmentId = EnvironmentId.make("env");

function thread(id: string, parent: string | null = null, updatedAt = "2026-01-01"): MapThread {
  return {
    environmentId,
    id: ThreadId.make(id),
    archivedAt: null,
    deletedAt: null,
    runtime: null,
    updatedAt,
    delegatedFrom: null,
    worktreePath: null,
    lineage: {
      relationshipToParent: parent === null ? null : "subagent",
      parentThreadId: parent === null ? null : ThreadId.make(parent),
    },
  } as unknown as MapThread;
}

describe("project map", () => {
  it("puts agents with the chat that leads them, however deep they are", () => {
    const { hubs, hidden } = layoutProjectMap([
      thread("lead"),
      thread("helper", "lead"),
      thread("deep", "helper"),
      thread("alone"),
    ]);
    expect(
      hubs.map((hub) => [hub.thread.id, hub.helpers.map((node) => node.thread.id)]).toSorted(),
    ).toEqual([
      ["alone", []],
      ["lead", ["helper", "deep"]],
    ]);
    expect(hidden).toBe(0);
  });

  it("keeps an agent whose lead is gone, and survives a circular link", () => {
    expect(layoutProjectMap([thread("orphan", "missing")]).hubs).toHaveLength(1);
    expect(layoutProjectMap([thread("a", "b"), thread("b", "a")]).hidden).toBe(0);
  });

  it("stays on the map and counts what does not fit", () => {
    const threads = [
      ...Array.from({ length: 9 }, (_, index) => thread(`lead-${index}`)),
      ...Array.from({ length: 12 }, (_, index) => thread(`h-${index}`, "lead-0", "2026-02-01")),
    ];
    const { hubs, hidden } = layoutProjectMap(threads);
    const nodes = hubs.flatMap((hub) => [hub, ...hub.helpers]);
    expect(nodes.length + hidden).toBe(threads.length);
    expect(hubs[0]?.thread.id).toBe("lead-0");
    for (const node of nodes) {
      expect(Math.min(node.x, node.y)).toBeGreaterThanOrEqual(7);
      expect(Math.max(node.x, node.y)).toBeLessThanOrEqual(93);
    }
    const places = new Set(nodes.map((node) => `${node.x}:${node.y}`));
    expect(places.size).toBe(nodes.length);
  });
});

describe("project preview", () => {
  const server = (port: number, owner: object) =>
    ({ port, terminal: null, ...owner }) as unknown as DiscoveredLocalServer;

  it("only takes a server that the project's own chats started", () => {
    const own = new Set([ThreadId.make("mine")]);
    const other = server(3000, { terminal: { threadId: ThreadId.make("other") } });
    expect(findProjectServer([other, server(3001, {})], own)).toBeNull();
    const agents = server(3002, { agent: { threadId: ThreadId.make("mine") } });
    expect(findProjectServer([other, agents], own)?.port).toBe(3002);
  });

  it("starts the project with its own script and package manager", () => {
    const json = JSON.stringify({ scripts: { start: "x", dev: "vite" } });
    expect(previewCommand(json, ["package-lock.json"])).toBe("npm run dev");
    expect(previewCommand(json, ["pnpm-lock.yaml"])).toBe("pnpm run dev");
    expect(previewCommand(JSON.stringify({ scripts: { test: "x" } }), [])).toBeNull();
    expect(previewCommand("not json", [])).toBeNull();
  });
});

describe("team brief", () => {
  it("names every account by the id that delegation needs", () => {
    const prompt = teamPrompt({
      goal: "  A shop \n",
      lead: { instanceId: ProviderInstanceId.make("claudeAgent"), name: "Claude Max" },
      helpers: [{ instanceId: ProviderInstanceId.make("codex"), name: "Codex" }],
    });
    expect(prompt).toContain("\n\nA shop\n\nYou run on Claude Max.");
    expect(prompt).toContain(
      "- Claude Max: providerInstanceId `claudeAgent`\n- Codex: providerInstanceId `codex`",
    );
  });
});
