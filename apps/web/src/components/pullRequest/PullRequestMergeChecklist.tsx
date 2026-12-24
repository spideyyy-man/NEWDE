import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentId,
  PullRequestMergeChecklistResult,
  PullRequestRef,
} from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import { pullRequestEnvironment } from "~/state/pullRequests";
import { useAtomCommand } from "~/state/use-atom-command";
import { Checkbox } from "../ui/checkbox";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { PullRequestSection } from "./PullRequestSummaryTab";

/** What a person must confirm before the app merges; the server refuses the merge until then. */
export function PullRequestMergeChecklist({
  environmentId,
  reference,
  items,
  canTick,
}: {
  readonly environmentId: EnvironmentId;
  readonly reference: PullRequestRef;
  readonly items: PullRequestMergeChecklistResult["items"];
  readonly canTick: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const tick = useAtomCommand(pullRequestEnvironment.tickMergeChecklist, { reportFailure: false });
  const [saving, setSaving] = useState<string | null>(null);
  if (items.length === 0) return null;
  const change = async (text: string, ticked: boolean) => {
    setSaving(text);
    const result = await tick({ environmentId, input: { ...reference, text, ticked } });
    setSaving(null);
    if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt("Could not save the checklist"),
        description:
          thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt("An error occurred."),
      }),
    );
  };
  return (
    <PullRequestSection
      title={gt("Checklist before merging ({done} of {count})", {
        done: items.filter((item) => item.ticked).length,
        count: items.length,
      })}
      name="merge-checklist"
    >
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.text}>
            <label className="flex min-w-0 cursor-pointer items-start gap-2 text-sm">
              <Checkbox
                checked={item.ticked}
                disabled={!canTick || saving !== null}
                onCheckedChange={(checked) => void change(item.text, checked)}
              />
              <span className="min-w-0 wrap-anywhere">{item.text}</span>
            </label>
          </li>
        ))}
      </ul>
    </PullRequestSection>
  );
}
