import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { Box as BoxIcon, CheckIcon, RotateCcwIcon, SquareKanbanIcon } from "lucide-react";
import * as Schema from "effect/Schema";
import { useEffect, useRef, useState } from "react";

import { isElectron } from "~/env";
import { useThreadActions } from "../../hooks/useThreadActions";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useGlide } from "../../lib/glide";
import { cn } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import { environmentThreadShells } from "../../state/threads";
import { formatRelativeTimeLabel } from "../../timestampFormat";
import { resolveThreadStatusPill } from "../Sidebar.logic";
import { comparisonTagOf } from "../compare/ComparePage.logic";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { HelperBots } from "../agents/HelperBots";
import { helperLeadKey, helpersByLead } from "../agents/HelperBots.logic";
import { type BoardColumn, boardTime, groupBoardThreads } from "./AgentBoard.logic";
import { AgentStage } from "./AgentStage";

/** Done only grows, so the board shows the latest of it; the sidebar lists the rest. */
const DONE_LIMIT = 20;

const BoardView = Schema.Literals(["board", "room"]);

const COLUMN_MARK: Record<BoardColumn, string> = {
  needsYou: "bg-warning",
  working: "bg-info",
  review: "bg-primary",
  done: "bg-success",
};

function BoardCard({
  thread,
  column,
  projectTitle,
  helpers,
  now,
}: {
  readonly helpers: ReadonlyArray<EnvironmentThreadShell>;
  readonly thread: EnvironmentThreadShell;
  readonly column: BoardColumn;
  readonly projectTitle: string | null;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const { settleThread, unsettleThread } = useThreadActions();
  const [pending, setPending] = useState(false);
  const pill = resolveThreadStatusPill({ thread });
  const comparison = comparisonTagOf(thread);
  const failed = thread.latestRun?.status === "failed" && column === "needsYou";
  const meta = [projectTitle, thread.modelSelection.model, thread.branch].filter(
    (part) => part !== null && part.length > 0,
  );
  const move = async () => {
    setPending(true);
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    const result = await (column === "done" ? unsettleThread(ref) : settleThread(ref));
    setPending(false);
    if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt("Could not move this chat"),
        description: thrownErrorMessage(error, m) ?? gt("An error occurred."),
      }),
    );
  };
  return (
    <li
      data-glide={helperLeadKey(thread)}
      className="lift flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-3 text-card-foreground hover:border-foreground/30"
    >
      <Link
        to="/$environmentId/$threadId"
        params={{ environmentId: thread.environmentId, threadId: thread.id }}
        className="flex min-w-0 flex-col gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="line-clamp-2 text-sm font-medium wrap-anywhere">{thread.title}</span>
        {meta.length > 0 ? (
          <span className="truncate text-xs text-muted-foreground">{meta.join(" · ")}</span>
        ) : null}
        {thread.delegatedFrom ? (
          <span className="truncate text-xs text-muted-foreground">
            {gt("Helping {lead}", { lead: thread.delegatedFrom.title })}
          </span>
        ) : null}
        {failed && thread.runtime?.lastError ? (
          <span className="line-clamp-2 text-xs text-destructive-foreground wrap-anywhere">
            {thread.runtime.lastError}
          </span>
        ) : null}
      </Link>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {pill ? (
          <span className={cn("shrink-0 text-xs", pill.colorClass)}>{m(pill.label)}</span>
        ) : null}
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {formatRelativeTimeLabel(boardTime(thread), now, m)}
        </span>
        {comparison !== null && column !== "done" ? (
          <Button
            size="xs"
            variant="ghost"
            render={<Link to="/compare" search={{ env: thread.environmentId, comparison }} />}
          >
            {gt("Compare")}
          </Button>
        ) : null}
        {column === "review" ? (
          <Button size="xs" variant="outline" disabled={pending} onClick={() => void move()}>
            <CheckIcon aria-hidden />
            {gt("Mark done")}
          </Button>
        ) : null}
        {column === "done" ? (
          <Button size="xs" variant="ghost" disabled={pending} onClick={() => void move()}>
            <RotateCcwIcon aria-hidden />
            {gt("Reopen", { $context: "move a finished chat back to be reviewed" })}
          </Button>
        ) : null}
      </div>
      <HelperBots helpers={helpers} />
    </li>
  );
}

export function AgentBoardPage() {
  const gt = useGT();
  const [now, setNow] = useState(() => Date.now());
  const [view, setView] = useLocalStorage("agent-board-view", "board", BoardView);
  const board = useRef<HTMLDivElement>(null);
  useGlide(board);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- interval keeps relative times and snooze filtering current while this page is mounted.
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, []);
  const shells = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const projects = useProjects();
  const columns = groupBoardThreads(shells, new Date(now).toISOString());
  const helpers = helpersByLead(shells);
  const projectTitle = (thread: EnvironmentThreadShell) =>
    projects.find(
      (project) =>
        project.environmentId === thread.environmentId && project.id === thread.projectId,
    )?.title ?? null;
  const presentation: ReadonlyArray<{
    readonly column: BoardColumn;
    readonly title: string;
    readonly empty: string;
  }> = [
    {
      column: "needsYou",
      title: gt("Needs you"),
      empty: gt("Nothing is waiting for you."),
    },
    {
      column: "working",
      title: gt("Working", { $context: "board column of agents that are running" }),
      empty: gt("No agent is working right now."),
    },
    {
      column: "review",
      title: gt("Ready to review"),
      empty: gt("Finished work appears here."),
    },
    {
      column: "done",
      title: gt("Done", { $context: "board column of finished chats" }),
      empty: gt("Chats you mark as done appear here."),
    },
  ];

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt("Agent board breadcrumb")}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">{gt("Agent board")}</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <ToggleGroup
            aria-label={gt("How to show the agents")}
            className="ms-auto shrink-0"
            value={[view]}
            onValueChange={([next]) => {
              if (next === "board" || next === "room") setView(next);
            }}
          >
            <Toggle value="board">
              <SquareKanbanIcon aria-hidden />
              {gt("Board", { $context: "shows agents as cards in columns" })}
            </Toggle>
            <Toggle value="room">
              <BoxIcon aria-hidden />
              {gt("3D", { $context: "shows agents as robots in a 3D room" })}
            </Toggle>
          </ToggleGroup>
        </WorkspacePageHeader>
        {view === "room" ? (
          <AgentStage
            columns={columns}
            zones={presentation}
            helpersOf={(thread) => helpers.get(helperLeadKey(thread)) ?? []}
          />
        ) : (
          <ScrollArea className="min-h-0 flex-1">
            <div ref={board} className="grid items-start gap-3 p-3 md:grid-cols-2 xl:grid-cols-4">
              {presentation.map(({ column, title, empty }) => {
                const threads = columns[column];
                const shown = column === "done" ? threads.slice(0, DONE_LIMIT) : threads;
                return (
                  <section
                    key={column}
                    aria-labelledby={`board-${column}`}
                    className="flex min-w-0 flex-col gap-2 rounded-xl bg-muted/40 p-2"
                  >
                    <h2
                      id={`board-${column}`}
                      className="flex items-center gap-2 px-1 py-1 text-sm font-medium"
                    >
                      <span
                        aria-hidden
                        className={cn("size-2 rounded-full", COLUMN_MARK[column])}
                      />
                      {title}
                      <span className="text-xs font-normal text-muted-foreground tabular-nums">
                        {threads.length}
                      </span>
                    </h2>
                    {shown.length === 0 ? (
                      <p className="px-1 pb-2 text-xs text-muted-foreground">{empty}</p>
                    ) : (
                      <ul className="stagger-in flex min-w-0 flex-col gap-2">
                        {shown.map((thread) => (
                          <BoardCard
                            key={`${thread.environmentId}:${thread.id}`}
                            thread={thread}
                            column={column}
                            helpers={helpers.get(helperLeadKey(thread)) ?? []}
                            projectTitle={projectTitle(thread)}
                            now={now}
                          />
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          </ScrollArea>
        )}
      </div>
    </SidebarInset>
  );
}
