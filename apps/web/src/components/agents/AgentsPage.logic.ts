import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import {
  type EnvironmentId,
  PROVIDER_DISPLAY_NAMES,
  type ServerProvider,
  type ServerProviderUsageWindow,
  type ThreadId,
} from "@t3tools/contracts";
import type { LimitPresentations } from "@t3tools/shared/usageLimits";

/** The thread fields these views read. */
export type AgentThread = Pick<
  EnvironmentThreadShell,
  | "environmentId"
  | "id"
  | "providerInstanceId"
  | "archivedAt"
  | "deletedAt"
  | "runtime"
  | "updatedAt"
  | "lineage"
  | "delegatedFrom"
>;

export interface AgentAccount<T extends AgentThread = EnvironmentThreadShell> {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly provider: ServerProvider;
  readonly name: string;
  readonly liveThreads: readonly T[];
  readonly lastActiveAt: string | null;
  /** The reported window closest to running out; null when the account reports no limits. */
  readonly busiestWindow: ServerProviderUsageWindow | null;
}

export interface DelegationGroup<T extends AgentThread = EnvironmentThreadShell> {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly parentThreadId: ThreadId;
  /** The parent's title when the parent is not loaded here, such as one in a linked environment. */
  readonly parentTitle: string | null;
  readonly parent: T | null;
  readonly children: readonly T[];
  readonly active: boolean;
  readonly updatedAt: string;
}

const accountKey = (environmentId: EnvironmentId, instanceId: string) =>
  `${environmentId}:${instanceId}`;

const latest = (values: Iterable<string>) => {
  let result: string | null = null;
  for (const value of values) if (result === null || value > result) result = value;
  return result;
};

export function collectAgentAccounts<T extends AgentThread>(
  presentations: LimitPresentations,
  threads: readonly T[],
): readonly AgentAccount<T>[] {
  const threadsByAccount = new Map<string, T[]>();
  for (const thread of threads) {
    if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
    const key = accountKey(thread.environmentId, thread.providerInstanceId);
    const own = threadsByAccount.get(key);
    if (own) own.push(thread);
    else threadsByAccount.set(key, [thread]);
  }
  const accounts: AgentAccount<T>[] = [];
  for (const [environmentId, presentation] of presentations) {
    for (const provider of presentation.serverConfig?.providers ?? []) {
      const key = accountKey(environmentId, provider.instanceId);
      const own = threadsByAccount.get(key) ?? [];
      const windows = provider.usageLimits?.unavailable
        ? []
        : (provider.usageLimits?.windows ?? []);
      accounts.push({
        key,
        environmentId,
        environmentLabel: presentation.entry.target.label,
        provider,
        name: provider.displayName ?? PROVIDER_DISPLAY_NAMES[provider.driver] ?? provider.driver,
        liveThreads: own.filter((thread) => threadRuntimeIsActive(thread.runtime)),
        lastActiveAt: latest(own.map((thread) => thread.updatedAt)),
        busiestWindow: windows.reduce<ServerProviderUsageWindow | null>(
          (top, window) => (top === null || window.usedPercent > top.usedPercent ? window : top),
          null,
        ),
      });
    }
  }
  return accounts.sort(
    (left, right) =>
      Number(right.provider.enabled) - Number(left.provider.enabled) ||
      right.liveThreads.length - left.liveThreads.length ||
      left.name.localeCompare(right.name),
  );
}

/** Subagent threads grouped under the thread that delegated them; running groups first. */
export function collectDelegations<T extends AgentThread>(
  threads: readonly T[],
  limit: number,
): readonly DelegationGroup<T>[] {
  const byKey = new Map(
    threads.map((thread) => [accountKey(thread.environmentId, thread.id), thread]),
  );
  const groups = new Map<
    string,
    {
      environmentId: EnvironmentId;
      parentThreadId: ThreadId;
      parentTitle: string | null;
      children: T[];
    }
  >();
  for (const thread of threads) {
    if (thread.deletedAt !== null) continue;
    const parent =
      thread.lineage.relationshipToParent === "subagent" && thread.lineage.parentThreadId !== null
        ? {
            environmentId: thread.environmentId,
            threadId: thread.lineage.parentThreadId,
            title: null,
          }
        : thread.delegatedFrom;
    if (!parent) continue;
    const key = accountKey(parent.environmentId, parent.threadId);
    const group = groups.get(key) ?? {
      environmentId: parent.environmentId,
      parentThreadId: parent.threadId,
      parentTitle: parent.title,
      children: [],
    };
    group.children.push(thread);
    groups.set(key, group);
  }
  return [...groups]
    .map(([key, group]) => ({
      key,
      ...group,
      parent: byKey.get(key) ?? null,
      active: group.children.some((child) => threadRuntimeIsActive(child.runtime)),
      updatedAt: latest(group.children.map((child) => child.updatedAt)) ?? "",
    }))
    .sort(
      (left, right) =>
        Number(right.active) - Number(left.active) || right.updatedAt.localeCompare(left.updatedAt),
    )
    .slice(0, limit);
}
