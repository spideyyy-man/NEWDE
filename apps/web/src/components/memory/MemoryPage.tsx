import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AGENT_MEMORY_MAX_LENGTH,
  AgentMemoryError,
  type AgentMemoryFailure,
  EnvironmentId,
  ProjectId,
} from "@t3tools/contracts";
import { getRouteApi, useBlocker, useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { msg, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { requestConfirmDialog } from "~/confirmDialog";
import { isElectron } from "~/env";
import { useProjects } from "~/state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";

export interface MemorySearch {
  readonly env?: string;
  readonly project?: string;
}

const route = getRouteApi("/_chat/memory");
const DEVICE = "";

const FAILURES: Record<AgentMemoryFailure, string> = {
  changed: msg(
    "An agent changed these notes while you were editing. Copy your text, then discard your changes to see the new notes.",
  ),
  full: msg("These notes are full. Remove something you no longer need."),
  noteNotFound: msg("The notes could not be saved. Try again."),
  readFailed: msg("The notes could not be read."),
  writeFailed: msg("The notes could not be saved. Try again."),
};

const isAgentMemoryError = Schema.is(AgentMemoryError);

function MemoryNotes({
  environmentId,
  projectId,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const scope = projectId === undefined ? {} : { projectId };
  const query = useEnvironmentQuery(serverEnvironment.memory({ environmentId, input: scope }));
  const write = useAtomCommand(serverEnvironment.writeMemory, { reportFailure: false });
  const allowed = useAtomValue(serverEnvironment.writeMemory.permissionAtom(environmentId));
  // `base` is what the edit started from, so the server can tell when an agent wrote in between.
  const [draft, setDraft] = useState<{ readonly text: string; readonly base: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = draft !== null && draft.text !== draft.base;
  const shown = draft !== null && (dirty || query.isPending) ? draft : null;
  const text = shown?.text ?? query.data?.notes ?? "";
  const base = shown?.base ?? query.data?.notes ?? "";

  useBlocker({
    shouldBlockFn: async () =>
      dirty &&
      !(await (requestConfirmDialog(gt("Leave without saving? Your changes are lost."), {
        variant: "destructive",
      }) ?? Promise.resolve(false))),
    enableBeforeUnload: () => dirty,
  });

  const save = async () => {
    setSaving(true);
    setError(null);
    const result = await write({
      environmentId,
      input: { ...scope, notes: text, previousNotes: base },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      const failure = squashAtomCommandFailure(result);
      setError(
        isAgentMemoryError(failure)
          ? m(FAILURES[failure.reason])
          : (thrownErrorMessage(failure, m) ?? m(msg("An error occurred."))),
      );
      return;
    }
    setDraft({ text: result.value.notes, base: result.value.notes });
    query.refresh();
  };
  const discard = () => {
    setDraft(null);
    setError(null);
    query.refresh();
  };

  if (query.data === null) {
    return query.error === null ? (
      <Spinner />
    ) : (
      <p role="alert" className="text-sm text-destructive-foreground">
        {query.error}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Textarea
        aria-label={gt("Notes")}
        placeholder={gt("Nothing yet. Agents add notes here as they learn, and you can too.")}
        rows={12}
        maxLength={AGENT_MEMORY_MAX_LENGTH}
        value={text}
        disabled={!allowed || saving}
        onChange={(event) => setDraft({ text: event.currentTarget.value, base })}
      />
      {error === null ? null : (
        <p role="alert" className="text-sm text-destructive-foreground">
          {error}
        </p>
      )}
      {allowed ? null : (
        <p className="text-sm text-muted-foreground">
          {gt("This connection cannot change notes. Open the app on the computer itself.")}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <p className="flex-1 text-xs text-muted-foreground">
          {gt("Every agent can read this. Do not write passwords here.")}
        </p>
        {dirty ? (
          <Button variant="outline" disabled={saving} onClick={discard}>
            {gt("Discard changes")}
          </Button>
        ) : null}
        <Button disabled={!dirty || !allowed || saving} onClick={() => void save()}>
          {saving ? <Spinner /> : null}
          {gt("Save")}
        </Button>
      </div>
    </div>
  );
}

/** Shows and edits what agents remember, for one project or for the whole device. */
export function MemoryPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const search = route.useSearch();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const environmentId =
    search.env === undefined ? primaryEnvironmentId : EnvironmentId.make(search.env);
  const { environments } = useEnvironments();
  const environment = environments.find((candidate) => candidate.environmentId === environmentId);
  // Chats without a project each work in a folder of their own, so they have no shared notes.
  const projects = useProjects().filter(
    (project) =>
      project.environmentId === environmentId && project.isScratch !== true && !project.archivedAt,
  );
  const project = projects.find((candidate) => candidate.id === search.project);
  const deviceLabel = gt("This whole device");

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt("Memory breadcrumb")}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">{gt("Memory", { $context: "what agents remember" })}</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto w-full max-w-3xl px-6 pb-12 motion-safe:animate-step-in">
            {environmentId === null || environment === undefined ? (
              <p className="py-6 text-sm text-muted-foreground">
                {gt("Connect to a computer to see its memory.")}
              </p>
            ) : (
              <>
                <p className="py-4 text-sm text-muted-foreground">
                  {gt("What your agents on {environment} remember from one chat to the next.", {
                    environment: environment.label,
                  })}
                </p>
                <div className="flex flex-col gap-4">
                  <Select
                    value={project?.id ?? DEVICE}
                    onValueChange={(value) =>
                      void navigate({
                        to: "/memory",
                        search: {
                          ...(search.env === undefined ? {} : { env: search.env }),
                          ...(value ? { project: value } : {}),
                        },
                      })
                    }
                  >
                    <SelectTrigger aria-label={gt("Memory for")}>
                      <SelectValue>{project?.title ?? deviceLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup align="start" alignItemWithTrigger={false}>
                      <SelectItem value={DEVICE}>{deviceLabel}</SelectItem>
                      {projects.map((candidate) => (
                        <SelectItem key={candidate.id} value={candidate.id}>
                          {candidate.title}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                  <MemoryNotes
                    key={`${environmentId}:${project?.id ?? DEVICE}`}
                    environmentId={environmentId}
                    projectId={project?.id}
                  />
                </div>
              </>
            )}
          </div>
        </ScrollArea>
      </div>
    </SidebarInset>
  );
}
