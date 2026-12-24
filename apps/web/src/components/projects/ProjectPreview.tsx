import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthTerminalOperateScope, type DiscoveredLocalServer } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { MessageSquarePlusIcon, MonitorPlayIcon, PlayIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useDiscoveredPortsState } from "~/portDiscoveryState";
import { previewEnvironment } from "~/state/preview";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { useTerminalUiStateStore } from "~/terminalUiStateStore";
import { openDiscoveredPort } from "../preview/openDiscoveredPort";
import { useThreadTerminalActions } from "../terminal/useThreadTerminalActions";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { ProjectCover } from "./ProjectBlock";
import { findProjectServer, previewCommand } from "./ProjectsPage.logic";

/** The project's running web page, and a way to open it beside the chat that started it. */
export function useProjectPreview(
  project: EnvironmentProject,
  threads: ReadonlyArray<EnvironmentThreadShell>,
) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const { servers } = useDiscoveredPortsState(project.environmentId);
  const server = findProjectServer(servers, new Set(threads.map((thread) => thread.id)));
  const open = async (target: DiscoveredLocalServer) => {
    const threadId = target.terminal?.threadId ?? target.agent?.threadId;
    if (threadId === undefined) return;
    const threadRef = scopeThreadRef(project.environmentId, threadId);
    const result = await openDiscoveredPort({ threadRef, port: target, openPreview });
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      const description = thrownErrorMessage(squashAtomCommandFailure(result), m);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Unable to open preview"),
          ...(description ? { description } : {}),
        }),
      );
      return;
    }
    await navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: project.environmentId, threadId },
    });
  };
  return { server, open };
}

export function ProjectPreview({
  project,
  threads,
}: {
  readonly project: EnvironmentProject;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const gt = useGT();
  const { environmentId, workspaceRoot: cwd } = project;
  const openThread = useNewThreadHandler();
  const { server, open } = useProjectPreview(project, threads);
  // A chat in the project's own folder shows the project itself, not one agent's separate copy.
  const newest = threads.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const host = newest.find((thread) => thread.worktreePath === null) ?? null;
  const hostRef = host ? scopeThreadRef(environmentId, host.id) : null;
  const { launchTerminal, writeToTerminal } = useThreadTerminalActions(hostRef);
  const mayRun = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const packageJson = useEnvironmentQuery(
    projectEnvironment.readFile({
      environmentId,
      input: { cwd, relativePath: "package.json", allowMissing: true },
    }),
  ).data;
  const files = useEnvironmentQuery(
    projectEnvironment.listEntries({ environmentId, input: { cwd, directoryPath: "" } }),
  ).data;
  const command =
    packageJson && files
      ? previewCommand(
          packageJson.contents,
          files.entries.map((entry) => entry.path),
        )
      : null;
  const [starting, setStarting] = useState(false);
  const canStart = command !== null && hostRef !== null && mayRun;

  if (starting && server) setStarting(false);
  const openWhenUp = useRef(false);
  const openStarted = useEffectEvent((started: DiscoveredLocalServer) => void open(started));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens the preview panel once the server, started outside React, appears.
  useEffect(() => {
    if (!server || !openWhenUp.current) return;
    openWhenUp.current = false;
    openStarted(server);
  }, [server]);

  const start = async () => {
    if (command === null || hostRef === null) return;
    const launched = launchTerminal({
      place: (terminalId) => useTerminalUiStateStore.getState().newTerminal(hostRef, terminalId),
      location: { cwd, worktreePath: null },
    });
    if (launched === null) return;
    setStarting(true);
    openWhenUp.current = true;
    const opened = await launched.result;
    const written =
      opened._tag === "Failure" ? null : await writeToTerminal(launched.terminalId, `${command}\r`);
    if (written === null || written._tag === "Failure") {
      openWhenUp.current = false;
      setStarting(false);
    }
  };
  const ask = () =>
    openThread(scopeProjectRef(environmentId, project.id), {
      prompt: gt(
        "Start this project and open it in the built-in browser so that I can see it. Do not change any code. If it cannot start, tell me why in plain words.",
      ),
    });

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border bg-card text-card-foreground">
      <div className="aspect-video border-b">
        <ProjectCover project={project} />
      </div>
      <div className="flex flex-wrap items-center gap-2 p-3">
        {server ? (
          <Button size="sm" onClick={() => void open(server)}>
            <MonitorPlayIcon aria-hidden />
            {gt("Open preview")}
          </Button>
        ) : canStart ? (
          <Button size="sm" disabled={starting} onClick={() => void start()}>
            {starting ? <Spinner /> : <PlayIcon aria-hidden />}
            {gt("Start preview")}
          </Button>
        ) : (
          <Button size="sm" onClick={() => void ask()}>
            <MonitorPlayIcon aria-hidden />
            {gt("Ask an agent to show it")}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={() => void openThread(scopeProjectRef(environmentId, project.id))}
        >
          <MessageSquarePlusIcon aria-hidden />
          {gt("New chat")}
        </Button>
        <p role="status" className="min-w-0 flex-1 basis-40 text-xs text-muted-foreground">
          {server
            ? gt("Running on this project's own address, localhost:{port}.", { port: server.port })
            : starting && host
              ? gt("Starting. If nothing opens, look at the terminal in “{chat}”.", {
                  chat: host.title,
                })
              : canStart
                ? gt("Runs {command} in this project.", { command })
                : gt("Opens a chat with the request already written.")}
        </p>
      </div>
    </div>
  );
}
