import { useAtomValue } from "@effect/atom-react";
import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { HammerIcon, NotebookPenIcon, WaypointsIcon } from "lucide-react";
import type { ReactNode } from "react";

import { isElectron } from "~/env";
import { useProjects, useServerConfigs } from "~/state/entities";
import { useEnvironmentProviders } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { environmentThreadShells } from "~/state/threads";
import { tileAttention } from "../grid/AgentGrid.logic";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { ProjectBlock } from "./ProjectBlock";
import { ProjectMap } from "./ProjectMap";
import { ProjectPreview, useProjectPreview } from "./ProjectPreview";
import { TeamForm } from "./TeamForm";

export interface ProjectsSearch {
  readonly env?: string;
  readonly project?: string;
}

const route = getRouteApi("/_chat/projects");

function ProjectEntry({
  project,
  threads,
}: {
  readonly project: EnvironmentProject;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const { server, open } = useProjectPreview(project, threads);
  const working = threads.filter((thread) => threadRuntimeIsActive(thread.runtime)).length;
  const waiting = threads.filter((thread) => tileAttention(thread) !== null).length;
  const search = { env: project.environmentId, project: project.id };
  const status =
    waiting > 0
      ? gt("{count, plural, one {{count} chat needs} other {{count} chats need}} you", {
          count: waiting,
        })
      : working > 0
        ? gt("{count, plural, one {{count} agent} other {{count} agents}} working", {
            count: working,
          })
        : server
          ? gt("Preview is running")
          : gt("{count, plural, one {{count} chat} other {{count} chats}}", {
              count: threads.length,
            });
  return (
    <li className="flex min-w-0 flex-col gap-4 motion-safe:animate-step-in">
      <ProjectBlock
        project={project}
        working={working > 0}
        needsYou={waiting > 0}
        label={gt("Preview {project}", { project: project.title })}
        onOpen={() => void (server ? open(server) : navigate({ to: "/projects", search }))}
      />
      <div className="flex min-w-0 items-center gap-2 px-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-sm font-medium">{project.title}</h2>
          <p className="truncate text-xs text-muted-foreground">{status}</p>
        </div>
        <Button
          size="sm"
          variant="outline"
          aria-label={gt("Map of {project}", { project: project.title })}
          render={<Link to="/projects" search={search} />}
        >
          <WaypointsIcon aria-hidden />
          {gt("Map", { $context: "picture of a project's agents and how they are connected" })}
        </Button>
      </div>
    </li>
  );
}

function ProjectMemory({ project }: { readonly project: EnvironmentProject }) {
  const gt = useGT();
  const query = useEnvironmentQuery(
    serverEnvironment.memory({
      environmentId: project.environmentId,
      input: { projectId: project.id },
    }),
  );
  return (
    <div className="flex flex-1 flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground">
      <p className="line-clamp-8 flex-1 text-sm whitespace-pre-line text-muted-foreground wrap-anywhere">
        {query.error ??
          (query.data?.notes.trim() ||
            gt("Nothing yet. Agents add notes here as they learn, and you can too."))}
      </p>
      <Button
        size="sm"
        variant="outline"
        className="self-start"
        render={<Link to="/memory" search={{ env: project.environmentId, project: project.id }} />}
      >
        <NotebookPenIcon aria-hidden />
        {gt("Open memory")}
      </Button>
    </div>
  );
}

function Section({
  id,
  title,
  hint,
  className,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly hint: string;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={className}>
      <h2 id={id} className="text-sm font-medium">
        {title}
      </h2>
      <p className="mb-3 text-xs text-muted-foreground">{hint}</p>
      {children}
    </section>
  );
}

function ProjectView({
  project,
  threads,
}: {
  readonly project: EnvironmentProject;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const gt = useGT();
  const providers = useEnvironmentProviders().get(project.environmentId) ?? [];
  const settings = useServerConfigs().get(project.environmentId)?.settings;
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-6 motion-safe:animate-step-in">
      <div className="grid items-stretch gap-6 lg:grid-cols-[3fr_2fr]">
        <Section
          id="project-preview"
          title={gt("Preview")}
          hint={gt("What you are building, as it is now.")}
        >
          <ProjectPreview project={project} threads={threads} />
        </Section>
        <Section
          id="project-memory"
          title={gt("Memory", { $context: "what agents remember" })}
          hint={gt("Only agents in this project read these notes.")}
          className="flex flex-col"
        >
          <ProjectMemory project={project} />
        </Section>
      </div>
      <Section
        id="project-map"
        title={gt("Agents in this project")}
        hint={gt("Each chat, and the agents it leads. Select one to open it.")}
      >
        <ProjectMap project={project} threads={threads} providers={providers} />
      </Section>
      {settings ? (
        <Section
          id="project-team"
          title={gt("Start a team")}
          hint={gt("One agent leads, splits up the work and talks with the others.")}
          className="max-w-2xl"
        >
          <TeamForm project={project} providers={providers} settings={settings} />
        </Section>
      ) : null}
    </div>
  );
}

/** Every project as a block to look around in, or one project with its preview, agents and memory. */
export function ProjectsPage() {
  const gt = useGT();
  const search = route.useSearch();
  const shells = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const projects = useProjects().filter(
    (project) => project.isScratch !== true && !project.archivedAt,
  );
  const threadsOf = (project: EnvironmentProject) =>
    shells.filter(
      (thread) =>
        thread.environmentId === project.environmentId &&
        thread.projectId === project.id &&
        thread.archivedAt === null &&
        thread.deletedAt === null,
    );
  const selected = projects.find(
    (project) => project.environmentId === search.env && project.id === search.project,
  );

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt("Projects breadcrumb")}>
            {selected ? (
              <>
                <WorkspaceBreadcrumbItem>
                  <Link to="/projects" search={{}} className="hover:text-foreground">
                    {gt("Projects")}
                  </Link>
                </WorkspaceBreadcrumbItem>
                <WorkspaceBreadcrumbSeparator />
                <WorkspaceBreadcrumbItem current>
                  <h1 className="truncate">{selected.title}</h1>
                </WorkspaceBreadcrumbItem>
              </>
            ) : (
              <WorkspaceBreadcrumbItem current>
                <h1 className="truncate">{gt("Projects")}</h1>
              </WorkspaceBreadcrumbItem>
            )}
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        <ScrollArea className="min-h-0 flex-1">
          {selected ? (
            <ProjectView
              key={`${selected.environmentId}:${selected.id}`}
              project={selected}
              threads={threadsOf(selected)}
            />
          ) : (
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-6">
              {search.project === undefined ? null : (
                <p role="status" className="text-sm text-muted-foreground">
                  {gt("That project is not here any more, or its computer is not connected.")}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">
                  {projects.length === 0
                    ? gt("Nothing here yet. Build something, and it appears as a block.")
                    : gt("Select a block to see its preview, or Map to see who works on it.")}
                </p>
                <Button size="sm" render={<Link to="/build" />}>
                  <HammerIcon aria-hidden />
                  {gt("Build something new")}
                </Button>
              </div>
              <ul className="grid gap-x-8 gap-y-10 [grid-template-columns:repeat(auto-fill,minmax(min(100%,17rem),1fr))]">
                {projects.map((project) => (
                  <ProjectEntry
                    key={`${project.environmentId}:${project.id}`}
                    project={project}
                    threads={threadsOf(project)}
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
