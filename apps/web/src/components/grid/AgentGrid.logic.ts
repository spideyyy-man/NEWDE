import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import {
  effectiveSnoozed,
  type ThreadSnoozeShell,
} from "@t3tools/client-runtime/state/thread-settled";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";

/** The thread fields the grid reads. */
export type GridThread = ThreadSnoozeShell &
  Pick<EnvironmentThreadShell, "archivedAt" | "deletedAt" | "settledAt" | "runtime" | "updatedAt">;

export type TileAttention = "approval" | "input" | null;

export function tileAttention(thread: GridThread): TileAttention {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") return "approval";
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") return "input";
  return null;
}

const rank = (thread: GridThread) =>
  tileAttention(thread) !== null ? 0 : threadRuntimeIsActive(thread.runtime) ? 1 : 2;

/** Threads the grid shows: unsettled work plus anything running or waiting on you, those first. */
export function selectGridThreads<T extends GridThread>(threads: readonly T[], now: string): T[] {
  return threads
    .filter(
      (thread) =>
        thread.archivedAt === null &&
        thread.deletedAt === null &&
        (rank(thread) < 2 || (thread.settledAt === null && !effectiveSnoozed(thread, { now }))),
    )
    .sort(
      (left, right) => rank(left) - rank(right) || right.updatedAt.localeCompare(left.updatedAt),
    );
}

type TurnItemRow = OrchestrationV2ThreadProjection["visibleTurnItems"][number];

export type TileLineKind =
  | "user"
  | "assistant"
  | "command"
  | "file"
  | "search"
  | "request"
  | "error";

export interface TileLine {
  readonly key: string;
  readonly kind: TileLineKind;
  readonly text: string;
}

const textLines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

function linesOf(row: TurnItemRow, room: number): ReadonlyArray<Omit<TileLine, "key">> {
  const { item } = row;
  switch (item.type) {
    case "assistant_message":
      return textLines(item.text)
        .slice(-room)
        .map((text) => ({ kind: "assistant", text }));
    case "user_message":
      return textLines(item.text)
        .slice(0, 1)
        .map((text) => ({ kind: "user", text }));
    case "command_execution":
      return textLines(item.input)
        .slice(0, 1)
        .map((text) => ({ kind: "command", text }));
    case "file_change": {
      const counts = [
        item.additions === undefined ? null : `+${item.additions}`,
        item.deletions === undefined ? null : `-${item.deletions}`,
      ].filter((count) => count !== null);
      return [{ kind: "file", text: [item.fileName, ...counts].join(" ") }];
    }
    case "file_search":
      return item.pattern ? [{ kind: "search", text: item.pattern }] : [];
    case "web_search":
      return item.patterns?.length ? [{ kind: "search", text: item.patterns.join(", ") }] : [];
    case "approval_request":
      return [{ kind: "request", text: item.prompt ?? item.title ?? item.requestKind }];
    case "user_input_request":
      return item.questions.slice(0, 1).map((question) => ({
        kind: "request",
        text: question.question,
      }));
    case "error":
      return [{ kind: "error", text: item.failure.message }];
    default:
      return [];
  }
}

/** The latest activity of a thread, oldest first, at most `max` lines: a terminal-like tail. */
export function tileLines(rows: ReadonlyArray<TurnItemRow>, max: number): ReadonlyArray<TileLine> {
  const lines: TileLine[] = [];
  for (let index = rows.length - 1; index >= 0 && lines.length < max; index--) {
    const row = rows[index]!;
    const own = linesOf(row, max - lines.length);
    for (let line = own.length - 1; line >= 0 && lines.length < max; line--) {
      lines.push({ key: `${row.item.id}:${line}`, ...own[line]! });
    }
  }
  return lines.reverse();
}
