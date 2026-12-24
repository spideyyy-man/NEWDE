import { type MediaSourceResource, resolveMediaSource } from "@t3tools/client-runtime/media-source";
import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/state/thread-checkpoints";
import { turnHasChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { resolveViewedImageAsset } from "@t3tools/client-runtime/work-log/presentation";
import type { OrchestrationV2ProjectedTurnItem, RunId, ThreadId } from "@t3tools/contracts";
import { chatMarkdownImageSources } from "@t3tools/shared/markdownPipeline";

export interface ProofMedia {
  readonly key: string;
  readonly kind: "image" | "video";
  readonly alt: string;
  readonly srcFragment: string;
  readonly resource: MediaSourceResource;
}

type ProofRow = Pick<OrchestrationV2ProjectedTurnItem, "item">;

/** The last run that changed files, which is the work the proof is about. */
export function lastChangedRunId(
  turns: ReadonlyArray<Pick<ThreadCheckpointSummary, "runId" | "files" | "repositories">>,
): RunId | null {
  return turns.findLast((turn) => turnHasChanges(turn))?.runId ?? null;
}

/** Screenshots and recordings the agent showed since that run began, oldest first. */
export function collectProofMedia(
  rows: ReadonlyArray<ProofRow>,
  changedRunId: RunId,
  input: { readonly threadId: ThreadId; readonly workspaceRoot: string | undefined },
): ReadonlyArray<ProofMedia> {
  // Paging can leave the run's start unloaded; everything loaded is then newer than it.
  const start = Math.max(
    0,
    rows.findIndex((row) => row.item.runId === changedRunId),
  );
  const media = new Map<string, ProofMedia>();
  for (const { item } of rows.slice(start)) {
    if (item.type === "assistant_message") {
      if (!item.text.includes("![") && !item.text.includes("<img")) continue;
      for (const source of chatMarkdownImageSources(item.text)) {
        const resolved = resolveMediaSource(source, { ...input, imageEmbed: true });
        if (resolved?.access !== "environment") continue;
        media.set(resolved.resource.path, {
          key: resolved.resource.path,
          kind: resolved.kind,
          alt: resolved.name,
          srcFragment: resolved.srcFragment,
          resource: resolved.resource,
        });
      }
    } else if (item.type === "dynamic_tool" && item.viewedImagePath) {
      const viewed = resolveViewedImageAsset(item.viewedImagePath, input);
      if (viewed?.resource._tag !== "media-file") continue;
      media.set(viewed.resource.path, {
        key: viewed.resource.path,
        kind: "image",
        alt: viewed.alt,
        srcFragment: viewed.srcFragment,
        resource: viewed.resource,
      });
    }
  }
  return [...media.values()];
}
