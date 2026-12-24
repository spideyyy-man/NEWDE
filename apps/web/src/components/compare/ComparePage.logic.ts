import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import { ThreadTag } from "@t3tools/contracts";

import { randomUUID } from "../../lib/utils";

const PREFIX = "compare:";

/** Marks the chats started together from one prompt, so they can be found again on any device. */
export const newComparisonTag = (): ThreadTag => ThreadTag.make(`${PREFIX}${randomUUID()}`);

type TaggedThread = Pick<
  EnvironmentThreadShell,
  "environmentId" | "archivedAt" | "deletedAt" | "createdAt"
> & { readonly source: Pick<EnvironmentThreadShell["source"], "tags"> };

export const comparisonTagOf = (thread: Pick<TaggedThread, "source">): string | null =>
  thread.source.tags?.find((tag) => tag.startsWith(PREFIX)) ?? null;

export function comparedThreads<T extends TaggedThread>(
  threads: readonly T[],
  environmentId: string,
  comparison: string,
): readonly T[] {
  return threads
    .filter(
      (thread) =>
        thread.environmentId === environmentId &&
        thread.archivedAt === null &&
        thread.deletedAt === null &&
        thread.source.tags?.includes(comparison) === true,
    )
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
}

/** The server refuses to settle a chat that is running or waiting for an answer. */
export const blocksKeeping = (
  thread: Pick<
    EnvironmentThreadShell,
    "settledAt" | "runtime" | "hasPendingApprovals" | "hasPendingUserInput"
  >,
): boolean =>
  thread.settledAt === null &&
  (threadRuntimeIsActive(thread.runtime) ||
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput);
