import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  type EnvironmentId,
  type FoundSkill,
  type ServerProvider,
  SkillInstallError,
  type SkillInstallFailure,
  type SkillInstallOutcome,
  type SkillListResult,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { msg, useGT, useMessages } from "gt-react";
import { SearchIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";

import { isElectron } from "~/env";
import { useScratchProject } from "~/hooks/useScratchProject";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  agentNames,
  agentsWithoutFolder,
  collectSharedSkills,
  connectedFolders,
  filterSharedSkills,
  skillRequestPrompt,
} from "./SkillsPage.logic";

const NO_PROVIDERS: readonly ServerProvider[] = [];
const NO_SKILLS: SkillListResult = { folders: [], installed: [] };
// Agents with big plugin collections list hundreds of skills; searching reaches the rest.
const VISIBLE_SKILLS = 100;

const FAILURES: Record<SkillInstallFailure, string> = {
  invalidRepository: msg("Enter a GitHub repository, such as owner/name or a github.com link."),
  downloadFailed: msg(
    "The repository could not be downloaded. Check the name and your internet connection, then try again.",
  ),
  noSkillsFound: msg("No skills were found there. A skill is a folder with a SKILL.md file."),
  noAgents: msg("Connect an agent first, then add skills."),
  removeFailed: msg("The skill could not be removed from every agent. Close them and try again."),
  readFailed: msg("The agents' skills could not be read."),
};

const isSkillInstallError = Schema.is(SkillInstallError);

/** The message to show for a failed skill command, or null when it was only cancelled. */
function useSkillFailure() {
  const m = useMessages();
  return (
    result: Extract<AtomCommandResult<unknown, unknown>, { readonly _tag: "Failure" }>,
  ): string | null => {
    if (isAtomCommandInterrupted(result)) return null;
    const error = squashAtomCommandFailure(result);
    if (isSkillInstallError(error)) return m(FAILURES[error.reason]);
    return thrownErrorMessage(error, m) ?? m(msg("An error occurred."));
  };
}

export function Section({
  title,
  description,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div>
        <h2 id={id} className="text-sm font-medium">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

function AddFromGitHub({
  environmentId,
  onChanged,
}: {
  readonly environmentId: EnvironmentId;
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const failureText = useSkillFailure();
  const find = useAtomCommand(serverEnvironment.findSkills, { reportFailure: false });
  const install = useAtomCommand(serverEnvironment.installSkills, { reportFailure: false });
  const allowed = useAtomValue(serverEnvironment.installSkills.permissionAtom(environmentId));
  const [repository, setRepository] = useState("");
  const [busy, setBusy] = useState<"find" | "install" | null>(null);
  const [found, setFound] = useState<readonly FoundSkill[] | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [outcomes, setOutcomes] = useState<readonly SkillInstallOutcome[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const changeRepository = (value: string) => {
    setRepository(value);
    setFound(null);
    setOutcomes(null);
    setError(null);
  };
  const submitFind = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("find");
    setFound(null);
    setOutcomes(null);
    setError(null);
    const result = await find({ environmentId, input: { repository } });
    setBusy(null);
    if (result._tag === "Failure") return setError(failureText(result));
    const { skills } = result.value;
    setFound(skills);
    setChosen(new Set(skills.length === 1 ? skills.map((skill) => skill.name) : []));
  };
  const addChosen = async () => {
    const [first, ...rest] = chosen;
    if (first === undefined) return;
    setBusy("install");
    setError(null);
    const result = await install({ environmentId, input: { repository, names: [first, ...rest] } });
    setBusy(null);
    // Some copies may be in place even when the reply is lost.
    onChanged();
    if (result._tag === "Failure") return setError(failureText(result));
    setFound(null);
    setOutcomes(result.value.outcomes);
  };
  const toggle = (name: string, checked: boolean) => {
    const next = new Set(chosen);
    if (checked) next.add(name);
    else next.delete(name);
    setChosen(next);
  };

  return (
    <Section
      title={gt("Add from GitHub")}
      description={gt(
        "Skills you add are copied into every connected agent. An agent's own skills are never replaced.",
      )}
    >
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => void submitFind(event)}
      >
        <Input
          aria-label={gt("GitHub repository")}
          placeholder={gt("owner/name or a github.com link")}
          value={repository}
          disabled={!allowed || busy !== null}
          aria-invalid={error !== null && found === null}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => changeRepository(event.currentTarget.value)}
        />
        <Button
          type="submit"
          variant={found === null ? "default" : "outline"}
          disabled={!allowed || busy !== null || repository.trim() === ""}
        >
          {busy === "find" ? <Spinner /> : null}
          {gt("Find skills")}
        </Button>
      </form>
      {allowed ? null : (
        <p className="text-sm text-muted-foreground">
          {gt("This connection cannot add skills. Open the app on the computer itself.")}
        </p>
      )}
      {error === null ? null : (
        <p role="alert" className="text-sm text-destructive-foreground wrap-anywhere">
          {error}
        </p>
      )}
      {found === null ? null : (
        <div className="flex flex-col gap-3">
          <div className="rounded-lg border">
            {found.length > 1 ? (
              <label className="flex cursor-pointer items-center gap-3 border-b px-4 py-2.5 text-sm font-medium">
                <Checkbox
                  checked={chosen.size === found.length}
                  indeterminate={chosen.size > 0 && chosen.size < found.length}
                  disabled={busy !== null}
                  onCheckedChange={(checked) =>
                    setChosen(new Set(checked ? found.map((skill) => skill.name) : []))
                  }
                />
                {gt("Choose all ({count})", { count: found.length })}
              </label>
            ) : null}
            <ul className="max-h-96 divide-y overflow-y-auto">
              {found.map((skill) => (
                <li key={skill.name}>
                  <label className="flex cursor-pointer items-start gap-3 px-4 py-2.5">
                    <span className="flex h-5 items-center">
                      <Checkbox
                        checked={chosen.has(skill.name)}
                        disabled={busy !== null}
                        onCheckedChange={(checked) => toggle(skill.name, checked)}
                      />
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="text-sm wrap-anywhere">{skill.name}</span>
                      {skill.description === undefined ? null : (
                        <span className="line-clamp-2 text-xs text-muted-foreground">
                          {skill.description}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <p className="flex-1 text-xs text-muted-foreground">
              {gt("Your agents follow a skill's instructions, so only add skills you trust.")}
            </p>
            <Button disabled={chosen.size === 0 || busy !== null} onClick={() => void addChosen()}>
              {busy === "install" ? <Spinner /> : null}
              {gt(
                "{count, plural, =0 {Add skills} one {Add {count} skill} other {Add {count} skills}}",
                {
                  count: chosen.size,
                },
              )}
            </Button>
          </div>
        </div>
      )}
      {outcomes === null ? null : (
        <ul role="status" className="divide-y rounded-lg border">
          {outcomes.map((outcome) => (
            <li
              key={outcome.name}
              className="flex flex-col px-4 py-2.5 text-xs text-muted-foreground"
            >
              <span className="text-sm text-foreground wrap-anywhere">{outcome.name}</span>
              {outcome.added.length > 0 ? (
                <span>{gt("Added to {agents}.", { agents: agentNames(outcome.added) })}</span>
              ) : null}
              {outcome.kept.length > 0 ? (
                <span>
                  {gt("Left alone in {agents}, which already had a skill with this name.", {
                    agents: agentNames(outcome.kept),
                  })}
                </span>
              ) : null}
              {outcome.failed.length > 0 ? (
                <span className="text-destructive-foreground">
                  {gt("Could not be copied to {agents}.", { agents: agentNames(outcome.failed) })}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function AskAnAgent({
  environmentId,
  folders,
}: {
  readonly environmentId: EnvironmentId;
  readonly folders: readonly string[];
}) {
  const gt = useGT();
  const { scratchWorkspaceRootFor, startScratchThread } = useScratchProject();
  const [request, setRequest] = useState("");
  const [starting, setStarting] = useState(false);
  const canStart = folders.length > 0 && scratchWorkspaceRootFor(environmentId) !== null;

  const start = async () => {
    setStarting(true);
    await startScratchThread(environmentId, {
      prompt: skillRequestPrompt(request.trim(), folders),
    });
    setStarting(false);
  };

  return (
    <Section
      title={gt("Ask an agent")}
      description={gt(
        "Say what you want your agents to be able to do, or paste a link. This opens a chat where you pick the agent and send the message.",
      )}
    >
      <div className="flex flex-col gap-2">
        <Textarea
          aria-label={gt("Skill to ask for")}
          placeholder={gt("A skill that fills in PDF forms")}
          rows={2}
          value={request}
          disabled={!canStart || starting}
          onChange={(event) => setRequest(event.currentTarget.value)}
        />
        <div className="flex justify-end">
          <Button
            variant="outline"
            disabled={!canStart || starting || request.trim() === ""}
            onClick={() => void start()}
          >
            {starting ? <Spinner /> : null}
            {gt("Open chat")}
          </Button>
        </div>
      </div>
    </Section>
  );
}

function AddedSkills({
  environmentId,
  installed,
  onChanged,
}: {
  readonly environmentId: EnvironmentId;
  readonly installed: SkillListResult["installed"];
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const failureText = useSkillFailure();
  const remove = useAtomCommand(serverEnvironment.removeSkill, { reportFailure: false });
  const allowed = useAtomValue(serverEnvironment.removeSkill.permissionAtom(environmentId));
  const [confirming, setConfirming] = useState<string | null>(null);
  // Kept while the dialog closes, so its title does not change under the animation.
  const [target, setTarget] = useState("");
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmRemove = async () => {
    setRemoving(true);
    setError(null);
    const result = await remove({ environmentId, input: { name: target } });
    setRemoving(false);
    setConfirming(null);
    onChanged();
    if (result._tag === "Failure") setError(failureText(result));
  };

  return (
    <Section
      title={gt("Added here")}
      description={gt("Removing one takes it away from every agent it was copied to.")}
    >
      {error === null ? null : (
        <p role="alert" className="text-sm text-destructive-foreground">
          {error}
        </p>
      )}
      <ul className="divide-y rounded-lg border">
        {installed.map((skill) => (
          <li key={skill.name} className="flex items-center gap-3 px-4 py-2.5">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm wrap-anywhere">{skill.name}</span>
              <span className="truncate text-xs text-muted-foreground">
                {gt("{agents}, from {repository}", {
                  agents: agentNames(skill.drivers),
                  repository: skill.repository.replace("https://github.com/", ""),
                })}
              </span>
            </div>
            <Button
              variant="ghost-destructive"
              size="sm"
              aria-label={gt("Remove {skill}", { skill: skill.name })}
              disabled={!allowed || removing}
              onClick={() => {
                setTarget(skill.name);
                setConfirming(skill.name);
              }}
            >
              {gt("Remove")}
            </Button>
          </li>
        ))}
      </ul>
      <AlertDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open && !removing) setConfirming(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>{gt("Remove {skill}?", { skill: target })}</AlertDialogTitle>
            <AlertDialogDescription>
              {gt(
                "Its folder is deleted from every agent it was copied to, with any changes made there. You can add it again later.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" disabled={removing} />}>
              {gt("Cancel")}
            </AlertDialogClose>
            <Button variant="destructive" disabled={removing} onClick={() => void confirmRemove()}>
              {removing ? <Spinner /> : null}
              {gt("Remove")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </Section>
  );
}

function AllSkills({ providers }: { readonly providers: readonly ServerProvider[] }) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const skills = collectSharedSkills(providers);
  const matches = filterSharedSkills(skills, query);
  const visible = matches.slice(0, VISIBLE_SKILLS);

  return (
    <Section
      title={gt("Everything your agents can use")}
      description={gt(
        "Skills from all connected agents, including the ones their plugins bring. Skills that belong to one project are not listed.",
      )}
    >
      {skills.length === 0 ? (
        <p className="text-sm text-muted-foreground">{gt("No skills yet.")}</p>
      ) : (
        <>
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              aria-label={gt("Search skills")}
              placeholder={gt("Search by skill or agent")}
              value={query}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </InputGroup>
          <p role="status" className="text-xs text-muted-foreground">
            {matches.length > visible.length
              ? gt("Showing {shown} of {total} skills. Search to find the rest.", {
                  shown: visible.length,
                  total: matches.length,
                })
              : gt(
                  "{count, plural, =0 {No skills match.} one {{count} skill} other {{count} skills}}",
                  {
                    count: matches.length,
                  },
                )}
          </p>
          {visible.length > 0 ? (
            <ul className="divide-y rounded-lg border">
              {visible.map((skill) => (
                <li key={skill.name} className="flex flex-col gap-0.5 px-4 py-2.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm wrap-anywhere">{skill.name}</span>
                    {skill.plugin === null ? null : (
                      <Badge variant="secondary" size="sm">
                        {gt("Plugin")}
                      </Badge>
                    )}
                  </div>
                  {skill.description === null ? null : (
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                      {skill.description}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">{agentNames(skill.drivers)}</p>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </Section>
  );
}

function EnvironmentSkills({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const providers =
    useAtomValue(serverEnvironment.configValueAtom(environmentId))?.providers ?? NO_PROVIDERS;
  const query = useEnvironmentQuery(serverEnvironment.skills({ environmentId, input: {} }));
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const { folders, installed } = query.data ?? NO_SKILLS;
  const uncovered = query.data === null ? [] : agentsWithoutFolder(providers, folders);
  const onChanged = () => {
    query.refresh();
    void refreshProviders({ environmentId, input: {} });
  };

  return (
    <div className="flex flex-col gap-10 pt-2">
      {query.error === null ? null : (
        <p role="alert" className="text-sm text-destructive-foreground">
          {query.error}
        </p>
      )}
      <div className="flex flex-col gap-3">
        <AddFromGitHub environmentId={environmentId} onChanged={onChanged} />
        {uncovered.length > 0 ? (
          <p className="text-xs text-muted-foreground">
            {gt("Skills cannot be copied to {agents}.", {
              agents: uncovered.join(", "),
            })}
          </p>
        ) : null}
      </div>
      <AskAnAgent environmentId={environmentId} folders={connectedFolders(providers, folders)} />
      {installed.length > 0 ? (
        <AddedSkills environmentId={environmentId} installed={installed} onChanged={onChanged} />
      ) : null}
      <AllSkills providers={providers} />
    </div>
  );
}

/** Adds skills to every agent at once, and shows what each one can already use. */
export function SkillsPage() {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  const { environments } = useEnvironments();
  const label =
    environments.find((environment) => environment.environmentId === environmentId)?.label ??
    gt("this computer");

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt("Skills breadcrumb")}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">{gt("Skills")}</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto w-full max-w-3xl px-6 pb-12 motion-safe:animate-step-in">
            {environmentId === null ? (
              <p className="py-6 text-sm text-muted-foreground">
                {gt("Connect to a computer to add skills.")}
              </p>
            ) : (
              <>
                <p className="py-4 text-sm text-muted-foreground">
                  {gt("A skill teaches your agents on {environment} how to do one kind of job.", {
                    environment: label,
                  })}
                </p>
                <EnvironmentSkills key={environmentId} environmentId={environmentId} />
              </>
            )}
          </div>
        </ScrollArea>
      </div>
    </SidebarInset>
  );
}
