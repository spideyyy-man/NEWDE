import { describe, expect, it } from "vite-plus/test";

import { helperLeadKey, helpersByLead, type HelperThread } from "./HelperBots.logic";

const thread = (id: string, extra: Partial<Record<keyof HelperThread, unknown>> = {}) =>
  ({
    environmentId: "env",
    id,
    archivedAt: null,
    deletedAt: null,
    runtime: null,
    lineage: { relationshipToParent: null, parentThreadId: null },
    delegatedFrom: null,
    ...extra,
  }) as HelperThread;

describe("helpersByLead", () => {
  it("groups working sub-agents and delegated agents under their lead", () => {
    const lead = thread("lead");
    const lineage = { relationshipToParent: "subagent", parentThreadId: "lead" };
    const sub = thread("sub", { lineage, runtime: { status: "running" } });
    const finished = thread("finished", { lineage });
    const delegated = thread("delegated", {
      delegatedFrom: { environmentId: "env", threadId: "lead" },
      runtime: { status: "running" },
    });
    const gone = thread("gone", {
      delegatedFrom: { environmentId: "env", threadId: "lead" },
      runtime: { status: "running" },
      deletedAt: "2026-01-01T00:00:00.000Z",
    });

    const helpers = helpersByLead([lead, sub, finished, delegated, gone]);

    expect(helpers.get(helperLeadKey(lead))?.map((entry) => entry.id)).toEqual([
      "sub",
      "delegated",
    ]);
    expect(helpers.size).toBe(1);
  });
});
