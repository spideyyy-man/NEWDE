import { useAtomValue } from "@effect/atom-react";
import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { useEffect, useState } from "react";

import { isElectron } from "~/env";
import { cn } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import {
  environmentThreadDetails,
  environmentThreadShells,
  threadApprovalsAtom,
} from "../../state/threads";
import { formatRelativeTimeLabel } from "../../timestampFormat";
import { ChildApproval } from "../chat/ChildThreadApprovals";
import { resolveThreadStatusPill } from "../Sidebar.logic";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { selectGridThreads, type TileAttention, tileAttention, tileLines } from "./AgentGrid.logic";

const TILE_LINES = 9;

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** The thread was opened from the agent grid, so Escape returns there. */
    fromAgentGrid?: boolean;
  }
}

const LINE_CLASS = {
  user: "text-foreground",
  assistant: "text-muted-foreground",
  command: "text-sky-700 dark:text-sky-300",
  file: "text-emerald-700 dark:text-emerald-300",
  search: "text-muted-foreground",
  request: "text-amber-700 dark:text-amber-300",
  error: "text-destructive",
} as const;

const LINE_PREFIX = {
  user: "›",
  assistant: " ",
  command: "$",
  file: "±",
  search: "⌕",
  request: "?",
  error: "!",
} as const;

function TileTail({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const rows = useAtomValue(
    environmentThreadDetails.visibleTurnItemsAtom({
      environmentId: thread.environmentId,
      threadId: thread.id,
    }),
  );
  const lines = tileLines(rows, TILE_LINES);
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-end overflow-hidden">
      {lines.map((line) => (
        <p key={line.key} className={cn("flex min-w-0 gap-2", LINE_CLASS[line.kind])}>
          <span aria-hidden className="w-2 shrink-0 text-muted-foreground">
            {LINE_PREFIX[line.kind]}
          </span>
          <span className="min-w-0 truncate">{line.text}</span>
        </p>
      ))}
    </div>
  );
}

function GridTile({
  thread,
  attention,
  projectTitle,
  now,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly attention: TileAttention;
  readonly projectTitle: string | null;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const pill = resolveThreadStatusPill({ thread });
  const live = attention !== null || threadRuntimeIsActive(thread.runtime);
  const meta = [projectTitle, thread.modelSelection.model, thread.branch].filter(
    (part) => part !== null && part.length > 0,
  );
  return (
    <Link
      to="/$environmentId/$threadId"
      params={{ environmentId: thread.environmentId, threadId: thread.id }}
      state={{ fromAgentGrid: true }}
      data-attention={attention ?? undefined}
      className={cn(
        "flex h-64 min-w-0 flex-col overflow-hidden rounded-lg border bg-card text-card-foreground outline-none transition-colors hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        attention === "approval" && "border-warning ring-2 ring-warning/70",
        attention === "input" && "border-info ring-2 ring-info/70",
      )}
    >
      <div className="flex min-w-0 flex-col gap-0.5 border-b px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          {pill ? (
            <span
              className={cn("inline-flex shrink-0 items-center gap-1.5 text-xs", pill.colorClass)}
            >
              <span aria-hidden className={cn("size-1.5 rounded-full", pill.dotClass)} />
              {m(pill.label)}
            </span>
          ) : null}
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{thread.title}</span>
        </div>
        {meta.length > 0 ? (
          <span className="truncate text-xs text-muted-foreground">{meta.join(" · ")}</span>
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col bg-muted/40 px-3 py-2 font-mono text-xs leading-5">
        {live ? (
          <TileTail thread={thread} />
        ) : (
          <p className="mt-auto text-muted-foreground">
            {gt("Idle · last active {time}", {
              time: formatRelativeTimeLabel(thread.updatedAt, now, m),
            })}
          </p>
        )}
      </div>
    </Link>
  );
}

export function AgentGridPage() {
  const gt = useGT();
  const [now, setNow] = useState(() => Date.now());

  // Keep the grid clock current for relative timestamps and snooze-aware filtering.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- interval keeps displayed wall-clock time current while this page is mounted.
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, []);
  const shells = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const approvals = useAtomValue(threadApprovalsAtom);
  const projects = useProjects();
  const threads = selectGridThreads(shells, new Date(now).toISOString());
  const projectTitle = (thread: EnvironmentThreadShell) =>
    projects.find(
      (project) =>
        project.environmentId === thread.environmentId && project.id === thread.projectId,
    )?.title ?? null;
  const waiting = threads.filter((thread) => tileAttention(thread) !== null).length;
  const running = threads.filter((thread) => threadRuntimeIsActive(thread.runtime)).length;

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt("Agent grid breadcrumb")}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">{gt("Agent grid")}</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <div className="min-w-0 flex-1" />
          <span role="status" aria-atomic="true" className="shrink-0 text-xs text-muted-foreground">
            {gt("{running} running · {waiting} waiting on you", { running, waiting })}
          </span>
        </WorkspacePageHeader>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <ScrollArea className="min-h-0 flex-1">
            {threads.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">
                {gt("No active threads. Start a few agents and they appear here side by side.")}
              </p>
            ) : (
              <ul className="stagger-in grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-3 p-3">
                {threads.map((thread) => (
                  <li key={`${thread.environmentId}:${thread.id}`} className="min-w-0">
                    <GridTile
                      thread={thread}
                      attention={tileAttention(thread)}
                      projectTitle={projectTitle(thread)}
                      now={now}
                    />
                  </li>
                ))}
              </ul>
            )}
          </ScrollArea>
          {approvals.length > 0 ? (
            <aside
              aria-label={gt("Permission requests")}
              className="flex max-h-[45%] min-h-0 shrink-0 flex-col border-b max-md:order-first md:max-h-none md:w-80 md:border-s md:border-b-0"
            >
              <h2 className="px-3 pt-3 pb-2 text-sm font-medium">
                {gt("Permission requests ({count})", { count: approvals.length })}
              </h2>
              <div className="flex min-h-0 flex-col gap-2 overflow-y-auto px-3 pb-3">
                {approvals.map((entry) => (
                  <ChildApproval
                    key={`${entry.thread.environmentId}:${entry.thread.threadId}:${entry.approval.requestId}`}
                    entry={entry}
                  />
                ))}
              </div>
            </aside>
          ) : null}
        </div>
      </div>
    </SidebarInset>
  );
}
