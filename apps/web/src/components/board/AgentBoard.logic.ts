import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { isListedThreadLineage } from "@t3tools/contracts";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";

import { type GridThread, tileAttention } from "../grid/AgentGrid.logic";

export type BoardThread = GridThread &
  Pick<
    EnvironmentThreadShell,
    "lineage" | "latestRun" | "interactionMode" | "hasActionableProposedPlan"
  > &
  Partial<Pick<EnvironmentThreadShell, "pendingBackgroundTasks" | "pendingGuestMessageCount">>;

export type BoardColumn = "needsYou" | "working" | "review" | "done";

/** Where a thread sits on the board; null keeps it off, such as a snoozed or never-run thread. */
export function boardColumn(thread: BoardThread, now: string): BoardColumn | null {
  if (
    thread.archivedAt !== null ||
    thread.deletedAt !== null ||
    !isListedThreadLineage(thread.lineage)
  )
    return null;
  if (tileAttention(thread) !== null || (thread.pendingGuestMessageCount ?? 0) > 0)
    return "needsYou";
  if (threadRuntimeIsActive(thread.runtime)) return "working";
  if (thread.settledAt !== null) return "done";
  if (effectiveSnoozed(thread, { now }) || thread.latestRun === null) return null;
  if (thread.latestRun.status === "failed") return "needsYou";
  if (backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks ?? [])) return "working";
  if (thread.interactionMode === "plan" && thread.hasActionableProposedPlan) return "needsYou";
  return "review";
}

/** When a card last moved. `updatedAt` also changes for every thread when the server restarts. */
export function boardTime({
  settledAt,
  latestRun,
  updatedAt,
}: Pick<BoardThread, "settledAt" | "latestRun" | "updatedAt">): string {
  return (
    settledAt ??
    latestRun?.completedAt ??
    latestRun?.startedAt ??
    latestRun?.requestedAt ??
    updatedAt
  );
}

/** Each column's threads, newest first. */
export function groupBoardThreads<T extends BoardThread>(
  threads: readonly T[],
  now: string,
): Readonly<Record<BoardColumn, readonly T[]>> {
  const columns: Record<BoardColumn, T[]> = { needsYou: [], working: [], review: [], done: [] };
  for (const thread of threads) {
    const column = boardColumn(thread, now);
    if (column !== null) columns[column].push(thread);
  }
  for (const column of Object.values(columns))
    column.sort((left, right) => boardTime(right).localeCompare(boardTime(left)));
  return columns;
}
