import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/state/thread-checkpoints";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { CameraIcon, GlobeIcon } from "lucide-react";
import { useState } from "react";

import { useTimelineVisibleTurnItems } from "../../state/entities";
import { PUBLISH_PROMPT } from "../guidedBuild/BuildPage.logic";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { ChatMarkdownAssetImage } from "./ChatMarkdownMedia";
import type { ExpandedImagePreview } from "./ExpandedImagePreview";
import { collectProofMedia, lastChangedRunId } from "./ProofOfWork.logic";

const MEDIA_LIMIT = 8;

/** After work that changed files: the screenshots that show the result, or a way to ask for them. */
export function ProofOfWork({
  threadRef,
  turns,
  workspaceRoot,
  canPutOnline,
  onImageExpand,
  onAsk,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly turns: ReadonlyArray<ThreadCheckpointSummary>;
  readonly workspaceRoot: string | undefined;
  readonly canPutOnline: boolean;
  readonly onImageExpand: (preview: ExpandedImagePreview) => void;
  /** Sends the request to the agent; absent when the viewer may not write to the chat. */
  readonly onAsk: ((message: string) => Promise<void>) | undefined;
}) {
  const gt = useGT();
  const rows = useTimelineVisibleTurnItems(threadRef);
  const [asking, setAsking] = useState(false);
  const runId = lastChangedRunId(turns);
  if (runId === null) return null;
  const media = collectProofMedia(rows, runId, { threadId: threadRef.threadId, workspaceRoot });
  if (media.length === 0 && onAsk === undefined) return null;

  const send = async (message: string, failureTitle: string) => {
    if (onAsk === undefined) return;
    setAsking(true);
    try {
      await onAsk(message);
    } catch (error) {
      toastManager.add({
        type: "error",
        title: failureTitle,
        description: error instanceof Error ? error.message : gt("An error occurred."),
      });
    }
    setAsking(false);
  };
  const askForProof = () =>
    send(
      gt(
        "Show me proof that this works. Use the result the way a person would: if it is a page or an app, open it in the built-in browser and try the main thing it should do. Save screenshots and show them in your reply as images. If there is nothing to see on screen, run it and show me the output. Then tell me in plain words what works and what you could not check. Do not change any code.",
      ),
      gt("Could not ask for proof"),
    );

  return (
    <div className="chat-content-lane">
      <section
        aria-label={gt("Proof of work")}
        className="my-2 flex flex-col gap-3 rounded-lg border bg-card p-3 text-card-foreground motion-safe:animate-step-in"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <CameraIcon aria-hidden className="size-4 shrink-0 text-primary" />
          <div className="flex min-w-0 flex-1 basis-48 flex-col">
            <h3 className="text-sm font-medium">{gt("Proof of work")}</h3>
            <p className="text-xs text-muted-foreground">
              {media.length > 0
                ? gt("What the agent saw when it checked this work.")
                : gt("Have the agent try the result and show you screenshots.")}
            </p>
          </div>
          {onAsk ? (
            <Button
              size="sm"
              variant="outline"
              disabled={asking}
              onClick={() => void askForProof()}
            >
              {media.length > 0 ? gt("Check again") : gt("Show me it works")}
            </Button>
          ) : null}
          {onAsk && canPutOnline ? (
            <Button
              size="sm"
              disabled={asking}
              onClick={() => void send(PUBLISH_PROMPT, gt("Could not ask to put this online"))}
            >
              <GlobeIcon />
              {gt("Put it online")}
            </Button>
          ) : null}
        </div>
        {media.length > 0 ? (
          <div className="flex flex-wrap items-start gap-2" data-image-gallery>
            {media.slice(-MEDIA_LIMIT).map((entry) => (
              <ChatMarkdownAssetImage
                key={entry.key}
                environmentId={threadRef.environmentId}
                resource={entry.resource}
                kind={entry.kind}
                alt={entry.alt}
                srcFragment={entry.srcFragment}
                workspaceRoot={workspaceRoot}
                maxHeightRem={10}
                onImageExpand={onImageExpand}
              />
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
