import { EnvironmentId, ProviderInstanceId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  blocksKeeping,
  comparedThreads,
  comparisonTagOf,
  newComparisonTag,
} from "./ComparePage.logic";

const here = EnvironmentId.make("here");
const at = "2026-12-13T10:00:00.000Z";

describe("comparison", () => {
  it("finds the chats started together, in this environment only, oldest first", () => {
    const tag = newComparisonTag();
    const thread = (id: string, overrides = {}) => ({
      id,
      environmentId: here,
      archivedAt: null,
      deletedAt: null,
      createdAt: at,
      source: { tags: ["mine", tag] },
      ...overrides,
    });
    const found = comparedThreads(
      [
        thread("second", { createdAt: "2026-12-13T10:00:01.000Z" }),
        thread("first"),
        thread("archived", { archivedAt: at }),
        thread("elsewhere", { environmentId: EnvironmentId.make("other") }),
        thread("another", { source: { tags: [newComparisonTag()] } }),
        thread("untagged", { source: {} }),
      ],
      here,
      tag,
    );
    expect(found.map((entry) => entry.id)).toEqual(["first", "second"]);
    expect(comparisonTagOf(found[0]!)).toBe(tag);
    expect(comparisonTagOf({ source: { tags: ["mine"] } })).toBeNull();
  });

  it("waits for chats the server would refuse to settle", () => {
    const thread = {
      settledAt: null,
      runtime: null,
      hasPendingApprovals: false,
      hasPendingUserInput: false,
    };
    const running = {
      status: "running" as const,
      activeRunId: null,
      providerInstanceId: ProviderInstanceId.make("codex"),
      providerName: null,
      lastError: null,
      updatedAt: at,
    };
    expect(blocksKeeping(thread)).toBe(false);
    expect(blocksKeeping({ ...thread, runtime: running })).toBe(true);
    expect(blocksKeeping({ ...thread, hasPendingUserInput: true })).toBe(true);
    expect(blocksKeeping({ ...thread, hasPendingUserInput: true, settledAt: at })).toBe(false);
  });
});
