import type { ChildThreadApproval } from "@t3tools/client-runtime/state/thread-requests";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  type DesktopPermissionWidgetState,
} from "@t3tools/contracts";
import type { AnyRouter } from "@tanstack/react-router";
import type { AtomRegistry } from "effect/reactivity";
import { msg } from "gt-react";

import { getClientSettings, subscribeClientSettings } from "../hooks/useSettings";
import { m } from "../i18n/messages";
import { readEnvironmentScopeDenied } from "../state/session";
import { threadApprovalsAtom, threadEnvironment } from "../state/threads";
import { DEFAULT_APPROVAL_OPTIONS } from "./chat/ComposerPendingApprovalActions";

const approvalKey = ({ thread, approval }: ChildThreadApproval) =>
  JSON.stringify([thread.environmentId, thread.threadId, approval.requestId]);

/** An answer on its way, or why the last one failed. */
type WidgetResponse = "sending" | { readonly error: string };

const canRespond = (entry: ChildThreadApproval) =>
  !readEnvironmentScopeDenied(entry.thread.environmentId, AuthOrchestrationOperateScope);

function permissionWidgetState(
  enabled: boolean,
  approvals: ReadonlyArray<ChildThreadApproval>,
  responses: ReadonlyMap<string, WidgetResponse>,
): DesktopPermissionWidgetState {
  return {
    enabled,
    heading: m(msg("Permission requests ({count})", { count: approvals.length })),
    openLabel: m(msg("Open thread")),
    dismissLabel: m(msg("Hide until a new request arrives")),
    items: approvals.map((entry) => {
      const key = approvalKey(entry);
      const response = responses.get(key);
      return {
        key,
        title: entry.title,
        detail: entry.approval.detail || entry.approval.requestKind,
        actions:
          entry.approval.responseCapability !== "live" || !canRespond(entry)
            ? []
            : entry.approval.options
              ? entry.approval.options.map((option) => ({
                  id: option.decision,
                  label: option.label,
                }))
              : DEFAULT_APPROVAL_OPTIONS.map((option) => ({
                  id: option.decision,
                  label: m(option.label),
                })),
        busy: response === "sending",
        error: typeof response === "object" ? response.error : null,
      };
    }),
  };
}

/** Mirrors pending approvals into the desktop's always-on-top widget while the setting is on. */
export function startPermissionWidget(
  registry: AtomRegistry.AtomRegistry,
  router: AnyRouter,
): () => void {
  const bridge = window.desktopBridge;
  const setState = bridge?.setPermissionWidgetState;
  if (!bridge || !setState) return () => undefined;

  let approvals: ReadonlyArray<ChildThreadApproval> = [];
  let unsubscribeApprovals: (() => void) | null = null;
  const responses = new Map<string, WidgetResponse>();
  const push = (enabled: boolean) =>
    void setState(permissionWidgetState(enabled, approvals, responses)).catch((error: unknown) =>
      console.warn("Could not update the permission widget", error),
    );

  const sync = () => {
    const enabled = getClientSettings().permissionWidgetEnabled;
    if (enabled && !unsubscribeApprovals) {
      // Reading approvals opens detail subscriptions, so stay unsubscribed while the widget is off.
      unsubscribeApprovals = registry.subscribe(
        threadApprovalsAtom,
        (next) => {
          approvals = next;
          const keys = new Set(next.map(approvalKey));
          // A sent answer stays "sending" until its request leaves, so it cannot be answered twice.
          for (const key of responses.keys()) if (!keys.has(key)) responses.delete(key);
          push(true);
        },
        { immediate: true },
      );
    } else if (!enabled && unsubscribeApprovals) {
      unsubscribeApprovals();
      unsubscribeApprovals = null;
      approvals = [];
      responses.clear();
      push(false);
    }
  };

  const unsubscribeSettings = subscribeClientSettings(sync);
  const unsubscribeActions = bridge.onPermissionWidgetAction?.((action) => {
    const entry = approvals.find((candidate) => approvalKey(candidate) === action.key);
    if (!entry) return;
    if (action.type === "open") {
      void router.navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: entry.thread.environmentId, threadId: entry.thread.threadId },
      });
      return;
    }
    const option = (entry.approval.options ?? DEFAULT_APPROVAL_OPTIONS).find(
      (candidate) => candidate.decision === action.actionId,
    );
    if (!option || responses.get(action.key) === "sending" || !canRespond(entry)) return;
    responses.set(action.key, "sending");
    push(true);
    void runAtomCommand(
      registry,
      threadEnvironment.respondToApproval,
      {
        environmentId: entry.thread.environmentId,
        input: {
          threadId: entry.thread.threadId,
          requestId: entry.approval.requestId,
          decision: option.decision,
        },
      },
      { reportFailure: false },
    ).then((result) => {
      if (result._tag === "Success") return;
      if (isAtomCommandInterrupted(result)) {
        responses.delete(action.key);
      } else {
        const failure = squashAtomCommandFailure(result);
        responses.set(action.key, {
          error:
            failure instanceof Error
              ? failure.message
              : m(msg("Failed to submit approval decision.")),
        });
      }
      if (unsubscribeApprovals) push(true);
    });
  });
  sync();

  return () => {
    unsubscribeSettings();
    unsubscribeActions?.();
    unsubscribeApprovals?.();
  };
}
