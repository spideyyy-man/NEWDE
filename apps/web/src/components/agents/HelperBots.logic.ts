import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";

export type HelperThread = Pick<
  EnvironmentThreadShell,
  "environmentId" | "id" | "archivedAt" | "deletedAt" | "runtime" | "lineage" | "delegatedFrom"
>;

export const helperLeadKey = (thread: Pick<HelperThread, "environmentId" | "id">) =>
  `${thread.environmentId}:${thread.id}`;

/**
 * Working sub-agents and delegated agents, under the chat that started them. Finished ones are left
 * out because the server stops sending idle sub-agents.
 */
export function helpersByLead<T extends HelperThread>(
  threads: readonly T[],
): ReadonlyMap<string, readonly T[]> {
  const byLead = new Map<string, T[]>();
  for (const thread of threads) {
    if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
    if (!threadRuntimeIsActive(thread.runtime)) continue;
    const lead =
      thread.lineage.relationshipToParent === "subagent" && thread.lineage.parentThreadId !== null
        ? { environmentId: thread.environmentId, id: thread.lineage.parentThreadId }
        : thread.delegatedFrom
          ? {
              environmentId: thread.delegatedFrom.environmentId,
              id: thread.delegatedFrom.threadId,
            }
          : null;
    if (lead === null) continue;
    const key = helperLeadKey(lead);
    const helpers = byLead.get(key);
    if (helpers) helpers.push(thread);
    else byLead.set(key, [thread]);
  }
  return byLead;
}
