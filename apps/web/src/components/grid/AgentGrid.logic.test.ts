import { ProviderInstanceId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { type GridThread, selectGridThreads, tileAttention, tileLines } from "./AgentGrid.logic";

const now = "2026-12-13T12:00:00.000Z";

const thread = (id: string, overrides: Partial<GridThread> = {}) => ({
  id,
  hasPendingApprovals: false,
  hasPendingUserInput: false,
  archivedAt: null,
  deletedAt: null,
  settledAt: null,
  runtime: null,
  updatedAt: "2026-12-13T10:00:00.000Z",
  ...overrides,
});

const running = {
  status: "running" as const,
  activeRunId: null,
  providerInstanceId: ProviderInstanceId.make("codex"),
  providerName: null,
  lastError: null,
  updatedAt: now,
};

describe("selectGridThreads", () => {
  it("shows unsettled threads, waiting ones first, then running, then newest", () => {
    const shown = selectGridThreads(
      [
        thread("old-idle", { updatedAt: "2026-12-13T09:00:00.000Z" }),
        thread("new-idle", { updatedAt: "2026-12-13T11:00:00.000Z" }),
        thread("working", { runtime: running }),
        thread("asking", { hasPendingApprovals: true }),
        thread("settled", { settledAt: "2026-12-13T08:00:00.000Z" }),
        thread("settled-asking", {
          settledAt: "2026-12-13T08:00:00.000Z",
          hasPendingUserInput: true,
        }),
        thread("archived", { archivedAt: "2026-12-13T08:00:00.000Z", runtime: running }),
        thread("snoozed", { snoozedUntil: "2026-12-14T08:00:00.000Z" }),
      ],
      now,
    );
    expect(shown.map((entry) => entry.id)).toEqual([
      "asking",
      "settled-asking",
      "working",
      "new-idle",
      "old-idle",
    ]);
  });

  it("names what a thread waits on", () => {
    expect(tileAttention(thread("a", { hasPendingApprovals: true }))).toBe("approval");
    expect(tileAttention(thread("b", { pendingSubagentRequest: "user_input" }))).toBe("input");
    expect(tileAttention(thread("c"))).toBeNull();
  });
});

type Row = Parameters<typeof tileLines>[0][number];
const row = (id: string, item: Record<string, unknown>) => ({ item: { id, ...item } }) as Row;

describe("tileLines", () => {
  it("tails the latest activity, oldest first, within the line budget", () => {
    const rows = [
      row("u", { type: "user_message", text: "fix the tests" }),
      row("c", { type: "command_execution", input: "npm test\n--watch" }),
      row("f", { type: "file_change", fileName: "src/a.ts", additions: 3, deletions: 1 }),
      row("r", { type: "reasoning", text: "thinking" }),
      row("a", { type: "assistant_message", text: "Done.\n\nAll green.\nShipped." }),
    ];
    expect(tileLines(rows, 4).map((line) => [line.kind, line.text])).toEqual([
      ["file", "src/a.ts +3 -1"],
      ["assistant", "Done."],
      ["assistant", "All green."],
      ["assistant", "Shipped."],
    ]);
    expect(tileLines(rows, 10).map((line) => line.text)).toEqual([
      "fix the tests",
      "npm test",
      "src/a.ts +3 -1",
      "Done.",
      "All green.",
      "Shipped.",
    ]);
    expect(tileLines([], 5)).toEqual([]);
  });
});

describe("snooze expiry", () => {
  it("returns a snoozed thread to the grid after its deadline", () => {
    const snoozed = thread("snoozed", { snoozedUntil: "2026-12-13T12:30:00.000Z" });
    expect(selectGridThreads([snoozed], now)).toEqual([]);
    expect(
      selectGridThreads([snoozed], "2026-12-13T12:31:00.000Z").map((entry) => entry.id),
    ).toEqual(["snoozed"]);
  });
});
