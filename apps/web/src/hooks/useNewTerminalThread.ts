import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthTerminalOperateScope,
  DEFAULT_MODEL,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  DEFAULT_SERVER_SETTINGS,
  defaultInstanceIdForDriver,
  ProviderDriverKind,
  type ScopedProjectRef,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { nextTerminalId } from "@t3tools/shared/terminalLabels";
import { useNavigate } from "@tanstack/react-router";
import { msg } from "gt-react";

import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { m } from "../i18n/messages";
import { focusTerminalOnNavigation } from "../lib/terminalFocus";
import { newThreadId } from "../lib/utils";
import { resolveProjectDefaultProviderModelSelection } from "../providerInstances";
import { useRightPanelStore } from "../rightPanelStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readProjects, waitForThreadShell } from "../state/entities";
import { environmentServerConfigsAtom } from "../state/server";
import { readEnvironmentScope } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { buildThreadRouteParams } from "../threadRoutes";

function reportFailure(description: string) {
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title: m(msg("Could not open a terminal")),
      description,
    }),
  );
}

/**
 * Starts a terminal as its own sidebar item: a thread whose main view is a terminal.
 * The panel's viewport starts the shell when it attaches.
 */
export function useNewTerminalThread() {
  const navigate = useNavigate();
  const createThread = useAtomCommand(threadEnvironment.create, { reportFailure: false });

  return async ({ environmentId, projectId }: ScopedProjectRef): Promise<void> => {
    if (!readEnvironmentScope(environmentId, AuthTerminalOperateScope)) {
      reportFailure(m(msg("This connection cannot control terminals.")));
      return;
    }
    const config = appAtomRegistry.get(environmentServerConfigsAtom).get(environmentId);
    const serverSettings = config?.settings ?? DEFAULT_SERVER_SETTINGS;
    const { settings } = resolveProjectSettings(
      serverSettings,
      projectId,
      readProjects().find(
        (project) => project.environmentId === environmentId && project.id === projectId,
      ),
    );
    const threadRef = scopeThreadRef(environmentId, newThreadId());
    const created = await createThread({
      environmentId,
      input: {
        threadId: threadRef.threadId,
        projectId,
        // oxlint-disable-next-line t3code/no-untranslated-copy -- stored on the server as the thread title, shared by every viewer
        title: "Terminal",
        // A thread always names a model; a terminal must open with no agent connected too.
        modelSelection: settings.defaultModelSelection ??
          resolveProjectDefaultProviderModelSelection(
            config?.providers ?? [],
            serverSettings,
            projectId,
          ) ?? {
            instanceId: defaultInstanceIdForDriver(ProviderDriverKind.make("codex")),
            model: DEFAULT_MODEL,
          },
        runtimeMode: settings.defaultRuntimeMode,
        interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
        branch: null,
        worktreePath: null,
      },
    });
    if (created._tag === "Failure") {
      if (isAtomCommandInterrupted(created)) return;
      reportFailure(
        thrownErrorMessage(squashAtomCommandFailure(created), m) ?? m(msg("An error occurred.")),
      );
      return;
    }
    await waitForThreadShell(threadRef);
    const terminalId = nextTerminalId([]);
    const panel = useRightPanelStore.getState();
    panel.openTerminal(threadRef, terminalId);
    panel.setMaximized(threadRef, true);
    focusTerminalOnNavigation(threadRef, terminalId);
    await navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(threadRef) });
  };
}
