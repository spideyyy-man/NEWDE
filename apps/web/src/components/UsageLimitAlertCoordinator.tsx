import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts";
import { collectLimitAccounts } from "@t3tools/shared/usageLimits";
import type { AnyRouter } from "@tanstack/react-router";
import type { AtomRegistry } from "effect/reactivity";
import { msg } from "gt-react";
import { CircleAlertIcon } from "lucide-react";

import { getClientSettings } from "../hooks/useSettings";
import { m } from "../i18n/messages";
import { environmentPresentations } from "../state/presentation";
import {
  hasDesktopNotifications,
  hasNotificationSound,
  playNotificationSound,
} from "../threadNotifications";
import { crossedUsageLimitAlerts, type UsageLimitAlert } from "./UsageLimitAlertCoordinator.logic";
import { toastManager } from "./ui/toast";

/** Alerts through the thread notification channels when an account's reported limit crosses the user's threshold. */
export function startUsageLimitAlerts(
  registry: AtomRegistry.AtomRegistry,
  router: AnyRouter,
): () => void {
  let readings: ReadonlyMap<string, number> = new Map();
  const openUsage = () => void router.navigate({ to: "/usage" });

  const present = ({ level, account, window: usageWindow }: UsageLimitAlert) => {
    const { notificationMode: mode, inAppNotificationsEnabled } = getClientSettings();
    const title =
      level === "exhausted" ? m(msg("Usage limit reached")) : m(msg("Usage limit almost used"));
    const description = m(
      msg("{account}: {window} at {percent}%", {
        account: account.displayName ?? account.email ?? PROVIDER_DISPLAY_NAMES[account.driver],
        window: usageWindow.label,
        percent: Math.round(usageWindow.usedPercent),
      }),
    );
    if (hasNotificationSound(mode)) {
      void playNotificationSound("input", () =>
        hasNotificationSound(getClientSettings().notificationMode),
      );
    }
    const focused = document.visibilityState === "visible" && document.hasFocus();
    if (inAppNotificationsEnabled && focused) {
      const toastId = toastManager.add({
        type: level === "exhausted" ? "error" : "warning",
        title,
        description,
        data: {
          hideCopyButton: true,
          leadingIcon: <CircleAlertIcon aria-hidden className="size-4 text-warning-foreground" />,
        },
        actionProps: {
          children: m(msg("Open usage")),
          onClick: () => {
            toastManager.close(toastId);
            openUsage();
          },
        },
      });
      return;
    }
    if (
      !hasDesktopNotifications(mode) ||
      focused ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    )
      return;
    try {
      const notification = new Notification(title, { body: description, silent: true });
      notification.addEventListener("click", () => {
        notification.close();
        window.focus();
        void window.desktopBridge?.revealWindow().catch(() => undefined);
        openUsage();
      });
    } catch {
      // Some browsers expose Notification but reject desktop presentation.
    }
  };

  return registry.subscribe(
    environmentPresentations.presentationsWithProvidersAtom,
    (presentations) => {
      const threshold = getClientSettings().usageLimitAlertPercent;
      const next = crossedUsageLimitAlerts(
        readings,
        collectLimitAccounts(presentations),
        threshold ?? Number.POSITIVE_INFINITY,
      );
      readings = next.readings;
      if (threshold !== null) for (const alert of next.alerts) present(alert);
    },
    { immediate: true },
  );
}
