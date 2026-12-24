import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { Link, useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { CheckIcon, SquareIcon } from "lucide-react";
import { useState } from "react";

import { isElectron } from "~/env";
import { useThreadActions } from "../../hooks/useThreadActions";
import { cn } from "../../lib/utils";
import { useThreadVisibleTurnItems } from "../../state/entities";
import { useEnvironmentProviders } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { vcsEnvironment } from "../../state/vcs";
import { DiffStatLabel } from "../chat/DiffStatLabel";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import ChatMarkdown from "../ChatMarkdown";
import { resolveChangesTotals } from "../GitActionsControl.logic";
import { resolveThreadStatusPill } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { blocksKeeping, comparedThreads } from "./ComparePage.logic";

export interface CompareSearch {
  readonly env: string;
  readonly comparison: string;
}

function useCommandFailureToast() {
  const m = useMessages();
  return (result: AtomCommandResult<unknown, unknown>, title: string) => {
    if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    const description = thrownErrorMessage(squashAtomCommandFailure(result), m);
    toastManager.add(
      stackedThreadToast({ type: "error", title, ...(description ? { description } : {}) }),
    );
  };
}

function Attempt({
  thread,
  keepBlocked,
  keeping,
  onKeep,
}: {
  readonly thread: EnvironmentThreadShell;
  /** Another attempt still runs or waits, so it cannot be put away yet. */
  readonly keepBlocked: boolean;
  readonly keeping: boolean;
  readonly onKeep: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const reportFailure = useCommandFailureToast();
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const interrupt = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });
  const providers = useEnvironmentProviders().get(thread.environmentId);
  const provider = providers?.find((entry) => entry.instanceId === thread.providerInstanceId);
  const rows = useThreadVisibleTurnItems(threadRef);
  // Until the attempt has its own copy there is nothing of its own to count.
  const changes = resolveChangesTotals(
    useEnvironmentQuery(
      thread.worktreePath === null
        ? null
        : vcsEnvironment.status({
            environmentId: thread.environmentId,
            input: { cwd: thread.worktreePath, includeRemote: false },
          }),
    ).data,
  );
  const running = threadRuntimeIsActive(thread.runtime);
  const pill = resolveThreadStatusPill({ thread });
  let answer: string | null = null;
  for (const { item } of rows) if (item.type === "assistant_message") answer = item.text;
  return (
    <li className="flex min-w-0 flex-col rounded-xl border bg-card text-card-foreground motion-safe:animate-step-in">
      <div className="flex min-w-0 items-center gap-2 border-b px-3 py-2">
        {provider ? (
          <ProviderInstanceIcon
            driverKind={provider.driver}
            displayName={provider.displayName ?? provider.driver}
            accentColor={provider.accentColor}
            className="size-5 shrink-0"
          />
        ) : null}
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">
          {thread.modelSelection.model}
        </h2>
        {thread.settledAt !== null && !running ? (
          <span className="text-xs text-muted-foreground">{gt("Put away")}</span>
        ) : pill ? (
          <span className={cn("text-xs", pill.colorClass)}>{m(pill.label)}</span>
        ) : null}
        {changes && changes.insertions + changes.deletions > 0 ? (
          <DiffStatLabel
            additions={changes.insertions}
            deletions={changes.deletions}
            layout="inline"
            className="text-xs"
          />
        ) : null}
      </div>
      <div className="max-h-[60vh] min-h-32 overflow-y-auto px-3 py-2 text-sm">
        {answer ? (
          <ChatMarkdown
            text={answer}
            cwd={thread.worktreePath ?? undefined}
            threadRef={threadRef}
            environmentId={thread.environmentId}
            isStreaming={running}
          />
        ) : (
          <p className="text-muted-foreground">
            {running ? gt("Working on it…") : gt("No answer yet.")}
          </p>
        )}
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-2 border-t px-3 py-2">
        <Button
          size="sm"
          disabled={keepBlocked || keeping || blocksKeeping(thread) || thread.settledAt !== null}
          onClick={onKeep}
        >
          <CheckIcon aria-hidden />
          {gt("Keep this one")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          render={
            <Link
              to="/$environmentId/$threadId"
              params={{ environmentId: thread.environmentId, threadId: thread.id }}
            />
          }
        >
          {gt("Open chat")}
        </Button>
        {running ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void interrupt({
                environmentId: thread.environmentId,
                input: { threadId: thread.id },
              }).then((result) => reportFailure(result, gt("Could not stop this chat")))
            }
          >
            <SquareIcon aria-hidden />
            {gt("Stop")}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

export function ComparePage({ env, comparison }: CompareSearch) {
  const gt = useGT();
  const navigate = useNavigate();
  const reportFailure = useCommandFailureToast();
  const { settleThread } = useThreadActions();
  const [keeping, setKeeping] = useState(false);
  const threads = comparedThreads(
    useAtomValue(environmentThreadShells.quietThreadShellsAtom),
    env,
    comparison,
  );
  const open = threads.filter((thread) => thread.settledAt === null);
  const waiting = open.some(blocksKeeping);

  const keep = async (kept: EnvironmentThreadShell) => {
    setKeeping(true);
    const results = await Promise.all(
      open
        .filter((thread) => thread.id !== kept.id)
        .map((thread) => settleThread(scopeThreadRef(thread.environmentId, thread.id))),
    );
    setKeeping(false);
    const failed = results.find((result) => result._tag === "Failure");
    if (failed) {
      reportFailure(failed, gt("Could not put every other chat away"));
      return;
    }
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: kept.environmentId, threadId: kept.id },
    });
  };

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt("Compare breadcrumb")}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">{gt("Compare results")}</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        <ScrollArea className="min-h-0 flex-1">
          {threads.length === 0 ? (
            <div className="flex flex-col items-start gap-3 p-6">
              <p className="max-w-prose text-sm text-muted-foreground">
                {gt(
                  "There is nothing to compare here. Ask several agents the same thing from a new chat, then compare their results from the agent board.",
                )}
              </p>
              <Button size="sm" variant="outline" render={<Link to="/board" />}>
                {gt("Open agent board")}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 p-3">
              <p role="status" className="px-1 text-sm text-muted-foreground">
                {waiting
                  ? gt("You can keep one when every agent has finished or been stopped.")
                  : gt("Keep the best one. The others move to Done and can be reopened.")}
              </p>
              <ul className="grid items-stretch gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr))]">
                {threads.map((thread) => (
                  <Attempt
                    key={thread.id}
                    thread={thread}
                    keepBlocked={waiting}
                    keeping={keeping}
                    onKeep={() => void keep(thread)}
                  />
                ))}
              </ul>
            </div>
          )}
        </ScrollArea>
      </div>
    </SidebarInset>
  );
}
