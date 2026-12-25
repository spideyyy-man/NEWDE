import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  type AppAddResult,
  AppConnectionError,
  type AppConnectionFailure,
  type AppListResult,
  type AppName,
  type ConnectedApp,
  type EnvironmentId,
  isAppAddress,
  PROVIDER_DISPLAY_NAMES,
  type ServerProvider,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { msg, useGT, useMessages } from "gt-react";
import { GlobeIcon } from "lucide-react";
import { type FormEvent, useState } from "react";

import { isElectron } from "~/env";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { helperHue } from "../agents/HelperBots";
import { Section } from "../skills/SkillsPage";
import { agentNames } from "../skills/SkillsPage.logic";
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
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { agentsMissing, appLabel, appNameFrom, POPULAR_APPS } from "./AppsPage.logic";

const NO_PROVIDERS: readonly ServerProvider[] = [];

const FAILURES: Record<AppConnectionFailure, string> = {
  noAgents: msg("Connect an agent first, then add apps."),
  removeFailed: msg("The app could not be removed from every agent. Close them and try again."),
  readFailed: msg("The agents' apps could not be read."),
};

const isAppConnectionError = Schema.is(AppConnectionError);

/** The message to show for a failed app command, or null when it was only cancelled. */
function useAppFailure() {
  const m = useMessages();
  return (
    result: Extract<AtomCommandResult<unknown, unknown>, { readonly _tag: "Failure" }>,
  ): string | null => {
    if (isAtomCommandInterrupted(result)) return null;
    const error = squashAtomCommandFailure(result);
    if (isAppConnectionError(error)) return m(FAILURES[error.reason]);
    return thrownErrorMessage(error, m) ?? m(msg("An error occurred."));
  };
}

function AddOutcome({ result }: { readonly result: AppAddResult }) {
  const gt = useGT();
  return (
    <div role="status" className="flex flex-col text-xs">
      {result.added.length > 0 ? (
        <span className="text-muted-foreground">
          {gt("Added to {agents}. Start a new chat and ask for something in the app to sign in.", {
            agents: agentNames(result.added),
          })}
        </span>
      ) : null}
      {result.kept.length > 0 ? (
        <span className="text-muted-foreground">
          {gt("Left alone in {agents}, which already had an app with this name.", {
            agents: agentNames(result.kept),
          })}
        </span>
      ) : null}
      {result.failed.length > 0 ? (
        <span className="text-destructive-foreground">
          {gt("Could not be added to {agents}. Its settings were not changed.", {
            agents: agentNames(result.failed),
          })}
        </span>
      ) : null}
    </div>
  );
}

/** The first letter stands in for a logo, so no brand artwork ships with the app. */
function AppTile({ name }: { readonly name: string }) {
  return (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-lg text-sm font-semibold text-white"
      style={{ background: `hsl(${helperHue(name)} 48% 42%)` }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** What every agent has from the start, so people do not go looking for a browser to install. */
function BuiltIn() {
  const gt = useGT();
  return (
    <Section title={gt("Built in")} description={gt("Every agent has this already.")}>
      <div className="lift flex items-center gap-3 rounded-lg border bg-card px-4 py-3 text-card-foreground">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
          <GlobeIcon aria-hidden className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-2 text-sm">
            {gt("Browser (Playwright)")}
            <Badge size="sm" variant="success">
              {gt("Ready", { $context: "a built-in tool that needs no setup" })}
            </Badge>
          </span>
          <span className="text-xs text-muted-foreground">
            {gt(
              "Agents open pages, click, type and take screenshots to check their work. Just ask one to look at a page.",
            )}
          </span>
        </div>
        <Button
          size="sm"
          variant="outline"
          aria-label={gt("Browser settings")}
          render={<Link to="/settings/browser" />}
        >
          {gt("Settings")}
        </Button>
      </div>
    </Section>
  );
}

function AddApps({
  environmentId,
  data,
  onChanged,
}: {
  readonly environmentId: EnvironmentId;
  readonly data: AppListResult;
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const failureText = useAppFailure();
  const add = useAtomCommand(serverEnvironment.addApp, { reportFailure: false });
  const allowed = useAtomValue(serverEnvironment.addApp.permissionAtom(environmentId));
  const [adding, setAdding] = useState<AppName | null>(null);
  // Shown next to what was pressed: a popular app's row, or the form for another app.
  const [feedback, setFeedback] = useState<{
    readonly at: AppName | null;
    readonly content: AppAddResult | string;
  } | null>(null);
  const [customName, setCustomName] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const name = appNameFrom(customName);
  const url = customUrl.trim();
  const disabled = !allowed || adding !== null || data.agents.length === 0;

  const addApp = async (app: { name: AppName; url: string }, at: AppName | null) => {
    setAdding(app.name);
    setFeedback(null);
    const result = await add({ environmentId, input: { name: app.name, url: app.url } });
    setAdding(null);
    // Some agents may have the app even when the reply is lost.
    onChanged();
    const content = result._tag === "Failure" ? failureText(result) : result.value;
    if (content !== null) setFeedback({ at, content });
    return result._tag === "Success";
  };
  const submitCustom = async (event: FormEvent) => {
    event.preventDefault();
    const refuse = (content: string) => setFeedback({ at: null, content });
    if (name === null) return refuse(gt("Use English letters or numbers in the name."));
    if (!isAppAddress(url)) return refuse(gt("Enter a link that starts with https://"));
    if (await addApp({ name, url }, null)) {
      setCustomName("");
      setCustomUrl("");
    }
  };
  const feedbackAt = (at: AppName | null) =>
    feedback === null || feedback.at !== at ? null : typeof feedback.content === "string" ? (
      <p role="alert" className="text-xs text-destructive-foreground wrap-anywhere">
        {feedback.content}
      </p>
    ) : (
      <AddOutcome result={feedback.content} />
    );

  return (
    <>
      {allowed ? null : (
        <p className="text-sm text-muted-foreground">
          {gt("This connection cannot add apps. Open the app on the computer itself.")}
        </p>
      )}
      {data.agents.length > 0 ? null : (
        <p className="text-sm text-muted-foreground">{m(FAILURES.noAgents)}</p>
      )}
      <Section
        title={gt("Popular apps")}
        description={gt("Adding one gives it to every connected agent.")}
      >
        <ul className="stagger-in grid gap-2 sm:grid-cols-2">
          {POPULAR_APPS.map((app) => {
            const missing = agentsMissing(app, data.agents, data.apps);
            const added = data.agents.length > 0 && missing.length === 0;
            return (
              <li
                key={app.name}
                className="lift flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5 text-card-foreground"
              >
                <AppTile name={app.brand} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm">{app.brand}</span>
                  <span className="text-xs text-muted-foreground">{m(app.description)}</span>
                  {feedbackAt(app.name)}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={
                    added
                      ? gt("{app} is added", { app: app.brand })
                      : gt("Add {app}", { app: app.brand })
                  }
                  disabled={disabled || added}
                  onClick={() => void addApp(app, app.name)}
                >
                  {adding === app.name ? <Spinner /> : null}
                  {added
                    ? gt("Added", { $context: "an app the agents already have" })
                    : gt("Add", { $context: "verb, gives an app to the agents" })}
                </Button>
              </li>
            );
          })}
        </ul>
      </Section>
      <Section
        title={gt("Another app")}
        description={gt(
          "Look for “MCP” in the app's help pages to find its link. Only add apps you trust, because agents share what they read with them.",
        )}
      >
        <form
          noValidate
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => void submitCustom(event)}
        >
          <div className="sm:w-48 sm:shrink-0">
            <Input
              aria-label={gt("App name")}
              placeholder={gt("Name")}
              value={customName}
              disabled={disabled}
              autoComplete="off"
              onChange={(event) => setCustomName(event.currentTarget.value)}
            />
          </div>
          <Input
            type="url"
            aria-label={gt("App link")}
            placeholder="https://example.com/mcp"
            value={customUrl}
            disabled={disabled}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setCustomUrl(event.currentTarget.value)}
          />
          <Button type="submit" disabled={disabled || customName.trim() === "" || url === ""}>
            {gt("Add app")}
          </Button>
        </form>
        {feedbackAt(null)}
      </Section>
    </>
  );
}

function YourApps({
  environmentId,
  apps,
  onChanged,
}: {
  readonly environmentId: EnvironmentId;
  readonly apps: readonly ConnectedApp[];
  readonly onChanged: () => void;
}) {
  const gt = useGT();
  const failureText = useAppFailure();
  const remove = useAtomCommand(serverEnvironment.removeApp, { reportFailure: false });
  const allowed = useAtomValue(serverEnvironment.removeApp.permissionAtom(environmentId));
  const [open, setOpen] = useState(false);
  // Kept while the dialog closes, so its text does not change under the animation.
  const [target, setTarget] = useState<ConnectedApp | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmRemove = async () => {
    if (target === null) return;
    setRemoving(true);
    setError(null);
    const { name, address } = target;
    const result = await remove({ environmentId, input: { name, address } });
    setRemoving(false);
    setOpen(false);
    onChanged();
    if (result._tag === "Failure") setError(failureText(result));
  };

  if (apps.length === 0 && error === null) return null;
  return (
    <Section title={gt("Your apps")} description={gt("Apps your agents can use now.")}>
      {error === null ? null : (
        <p role="alert" className="text-sm text-destructive-foreground">
          {error}
        </p>
      )}
      {apps.length === 0 ? null : (
        <ul className="divide-y rounded-lg border">
          {apps.map((app) => (
            <li key={`${app.name} ${app.address}`} className="flex items-center gap-3 px-4 py-2.5">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm wrap-anywhere">{appLabel(app)}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {agentNames(app.drivers)}
                </span>
              </div>
              <Button
                variant="ghost-destructive"
                size="sm"
                aria-label={gt("Remove {app}", { app: appLabel(app) })}
                disabled={!allowed || removing}
                onClick={() => {
                  setTarget(app);
                  setOpen(true);
                }}
              >
                {gt("Remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!next && !removing) setOpen(false);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {gt("Remove {app}?", { app: target === null ? "" : appLabel(target) })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {gt("{agents} will no longer be able to use it. You can add it again later.", {
                agents: agentNames(target?.drivers ?? []),
              })}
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

function EnvironmentApps({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const providers =
    useAtomValue(serverEnvironment.configValueAtom(environmentId))?.providers ?? NO_PROVIDERS;
  const query = useEnvironmentQuery(serverEnvironment.apps({ environmentId, input: {} }));
  const { data } = query;
  const others = providers
    .filter(
      (provider) =>
        provider.enabled && provider.installed && data?.agents.includes(provider.driver) === false,
    )
    .map(
      (provider) =>
        provider.displayName ?? PROVIDER_DISPLAY_NAMES[provider.driver] ?? provider.driver,
    );

  return (
    <div className="flex flex-col gap-10 pt-2">
      {query.error === null ? null : (
        <p role="alert" className="text-sm text-destructive-foreground">
          {query.error}
        </p>
      )}
      {data === null ? null : (
        <>
          <BuiltIn />
          <AddApps environmentId={environmentId} data={data} onChanged={query.refresh} />
          <YourApps environmentId={environmentId} apps={data.apps} onChanged={query.refresh} />
          {others.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              {gt("Apps cannot be added to {agents} from here.", { agents: others.join(", ") })}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Gives apps such as Figma or Notion to every agent at once. */
export function AppsPage() {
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
          <WorkspaceBreadcrumb ariaLabel={gt("Apps breadcrumb")}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                {gt("Apps", { $context: "services such as Figma that agents can use" })}
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto w-full max-w-3xl px-6 pb-12 motion-safe:animate-step-in">
            {environmentId === null ? (
              <p className="py-6 text-sm text-muted-foreground">
                {gt("Connect to a computer to add apps.")}
              </p>
            ) : (
              <>
                <p className="py-4 text-sm text-muted-foreground">
                  {gt(
                    "Let your agents on {environment} work in the apps you use. Each agent signs in on its own the first time.",
                    { environment: label },
                  )}
                </p>
                <EnvironmentApps key={environmentId} environmentId={environmentId} />
              </>
            )}
          </div>
        </ScrollArea>
      </div>
    </SidebarInset>
  );
}
