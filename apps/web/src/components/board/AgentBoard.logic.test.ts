import { ProviderInstanceId, RunId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { boardColumn, type BoardThread, groupBoardThreads } from "./AgentBoard.logic";

const now = "2026-12-13T12:00:00.000Z";
const earlier = "2026-12-13T08:00:00.000Z";

const run = (status: "completed" | "failed" | "interrupted") => ({
  runId: RunId.make("run"),
  status,
  requestedAt: earlier,
  startedAt: earlier,
  completedAt: earlier,
  assistantMessageId: null,
});

const runtime = (status: "running" | "idle") => ({
  status,
  activeRunId: null,
  providerInstanceId: ProviderInstanceId.make("codex"),
  providerName: null,
  lastError: null,
  updatedAt: now,
});

const lineage = {
  parentThreadId: null,
  relationshipToParent: null,
  rootThreadId: ThreadId.make("root"),
};

const thread = (overrides: Partial<BoardThread> = {}): BoardThread => ({
  hasPendingApprovals: false,
  hasPendingUserInput: false,
  archivedAt: null,
  deletedAt: null,
  settledAt: null,
  runtime: null,
  latestRun: run("completed"),
  interactionMode: "default",
  hasActionableProposedPlan: false,
  lineage,
  updatedAt: "2026-12-13T10:00:00.000Z",
  ...overrides,
});

describe("boardColumn", () => {
  it.each<[string, Partial<BoardThread>, ReturnType<typeof boardColumn>]>([
    ["finished", {}, "review"],
    ["stopped by the user", { latestRun: run("interrupted") }, "review"],
    ["running", { runtime: runtime("running") }, "working"],
    ["running after settling", { runtime: runtime("running"), settledAt: earlier }, "working"],
    [
      "asking while running",
      { runtime: runtime("running"), hasPendingUserInput: true },
      "needsYou",
    ],
    ["subagent asking", { pendingSubagentRequest: "approval" }, "needsYou"],
    ["guest message", { pendingGuestMessageCount: 1 }, "needsYou"],
    ["failed", { latestRun: run("failed") }, "needsYou"],
    ["retrying a failure", { latestRun: run("failed"), runtime: runtime("running") }, "working"],
    ["failed, then settled", { latestRun: run("failed"), settledAt: earlier }, "done"],
    ["plan ready", { interactionMode: "plan", hasActionableProposedPlan: true }, "needsYou"],
    ["settled", { settledAt: earlier }, "done"],
    ["never run", { latestRun: null }, null],
    ["snoozed", { snoozedUntil: "2026-12-14T08:00:00.000Z" }, null],
    ["archived", { archivedAt: earlier, runtime: runtime("running") }, null],
    [
      "subagent",
      { lineage: { ...lineage, relationshipToParent: "subagent" }, runtime: runtime("running") },
      null,
    ],
  ])("%s", (_name, overrides, column) => {
    expect(boardColumn(thread(overrides), now)).toBe(column);
  });

  it("sorts done by when it was finished, not by later updates", () => {
    const old = thread({ settledAt: earlier, updatedAt: now });
    const recent = thread({ settledAt: "2026-12-13T09:00:00.000Z", updatedAt: earlier });
    expect(groupBoardThreads([old, recent], now).done).toEqual([recent, old]);
  });

  it("sorts review by when the agent finished, not by a restart that touched the thread", () => {
    const old = thread({ updatedAt: now });
    const recent = thread({
      latestRun: { ...run("completed"), completedAt: "2026-12-13T09:00:00.000Z" },
      updatedAt: earlier,
    });
    expect(groupBoardThreads([old, recent], now).review).toEqual([recent, old]);
  });
});
