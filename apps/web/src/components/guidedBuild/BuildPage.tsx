import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { type FormEvent, useId, useState } from "react";

import { isElectron } from "~/env";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useNewProject } from "~/hooks/useNewProject";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { type BuildKind, buildPrompt } from "./BuildPage.logic";

function BuildForm({
  environmentId,
  connected,
}: {
  readonly environmentId: EnvironmentId;
  readonly connected: boolean;
}) {
  const gt = useGT();
  const id = useId();
  const allowed = useAtomValue(projectEnvironment.createNew.permissionAtom(environmentId));
  const openThread = useNewThreadHandler();
  const [kind, setKind] = useState<BuildKind>("website");
  const [idea, setIdea] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const createProject = useNewProject(async (projectRef) => {
    await openThread(projectRef, { prompt: buildPrompt({ kind, idea }) });
  });

  const kinds: ReadonlyArray<{ readonly value: BuildKind; readonly label: string }> = [
    { value: "website", label: gt("Website") },
    { value: "app", label: gt("Web app") },
    { value: "3d", label: gt("3D experience") },
    { value: "other", label: gt("Something else") },
  ];
  const ready = connected && allowed && !busy && idea.trim().length > 0 && name.trim().length > 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    try {
      await createProject({ environmentId, name: name.trim(), publishTo: null });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="flex flex-col gap-5" onSubmit={(event) => void submit(event)}>
      <div className="flex flex-col gap-2">
        <span id={`${id}-kind`} className="text-sm font-medium">
          {gt("What is it?")}
        </span>
        <ToggleGroup
          aria-labelledby={`${id}-kind`}
          className="max-w-full flex-wrap"
          value={[kind]}
          onValueChange={(value) => {
            const next = kinds.find((entry) => entry.value === value[0]);
            if (next) setKind(next.value);
          }}
        >
          {kinds.map((entry) => (
            <ToggleGroupItem key={entry.value} value={entry.value}>
              {entry.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-idea`}>{gt("Describe your idea")}</Label>
        <Textarea
          id={`${id}-idea`}
          rows={5}
          value={idea}
          placeholder={gt("A 3D tour of my school that parents can walk through on their phone")}
          onChange={(event) => setIdea(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-name`}>{gt("Give it a name")}</Label>
        <Input
          id={`${id}-name`}
          value={name}
          placeholder={gt("School tour")}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={!ready}>
          {busy ? <Spinner /> : null}
          {gt("Continue")}
        </Button>
        <p className="min-w-0 flex-1 basis-56 text-sm text-muted-foreground">
          {!connected
            ? gt("Connecting to your computer…")
            : allowed
              ? gt("Next, add photos or files, choose an agent and send. Nothing goes online yet.")
              : gt("You do not have permission to create projects on this computer.")}
        </p>
      </div>
    </form>
  );
}

export function BuildPage() {
  const gt = useGT();
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  // A computer that drops out stays chosen, so a reconnect never clears what was typed.
  const available = environments.filter((entry) => entry.serverConfig?.newProjectsRoot);
  const target =
    available.find((entry) => entry.environmentId === primaryEnvironmentId) ?? available[0];

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt("Build breadcrumb")}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">{gt("Build something new")}</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8 motion-safe:animate-step-in">
            <div className="flex flex-col gap-2">
              <h2 className="text-2xl tracking-tight">{gt("What do you want to build?")}</h2>
              <p className="text-sm text-muted-foreground">
                {gt(
                  "You do not need to code. The agent asks a few questions, shows you three designs, builds the one you choose and checks its own work.",
                )}
              </p>
            </div>
            {target === undefined ? (
              <p className="text-sm text-muted-foreground">
                {environments.some((entry) => entry.serverConfig === null)
                  ? gt("Connecting to your computer…")
                  : gt("Connect a computer that can create projects to start building.")}
              </p>
            ) : (
              <BuildForm
                key={target.environmentId}
                environmentId={target.environmentId}
                connected={target.connection.phase === "connected"}
              />
            )}
          </div>
        </ScrollArea>
      </div>
    </SidebarInset>
  );
}
