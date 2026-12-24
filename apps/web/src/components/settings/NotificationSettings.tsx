import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type { UsageLimitAlertPercent } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import {
  hasDesktopNotifications,
  hasNotificationSound,
  NOTIFICATION_MODE_LABELS,
  unlockNotificationAudio,
} from "../../threadNotifications";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

export function NotificationSettings() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const mode = useScopedSettings((settings) => settings.notificationMode);
  const updateSettings = useUpdateScopedSettings();
  const [permissionMessage, setPermissionMessage] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);

  return (
    <SettingsRow
      {...searchableSetting("thread-notifications")}
      hint={gt(
        "System alerts when a thread finishes, fails, or needs input or approval. Applies to this device while Ah777 Code is open.",
      )}
      description={permissionMessage}
      control={
        <Select
          value={mode}
          disabled={requesting}
          onValueChange={async (value) => {
            if (
              value !== "off" &&
              value !== "notifications" &&
              value !== "sound" &&
              value !== "notifications-and-sound"
            )
              return;
            setPermissionMessage(null);
            if (hasNotificationSound(value)) unlockNotificationAudio();
            if (hasDesktopNotifications(value)) {
              if (typeof Notification === "undefined" || !window.isSecureContext) {
                setPermissionMessage(
                  gt(
                    "Notifications need a supported browser over HTTPS, or the desktop app. Sound only is still available.",
                  ),
                );
                return;
              }
              setRequesting(true);
              const permission = await settlePromise(() => Notification.requestPermission());
              setRequesting(false);
              if (permission._tag === "Failure") {
                setPermissionMessage(
                  gt(
                    "Notifications are unavailable in this browser. Sound only is still available.",
                  ),
                );
                return;
              }
              if (permission.value !== "granted") {
                setPermissionMessage(
                  gt(
                    "Allow notifications in your browser or system settings, then choose this option again. Sound only is still available.",
                  ),
                );
                return;
              }
            }
            updateSettings({ notificationMode: value });
          }}
        >
          <SelectTrigger
            size="sm"
            className="w-full sm:w-56"
            aria-label={gt("Thread notifications")}
          >
            <SelectValue>{m(NOTIFICATION_MODE_LABELS[mode])}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {Object.entries(NOTIFICATION_MODE_LABELS).map(([value, label]) => (
              <SelectItem key={value} hideIndicator value={value}>
                {m(label)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}

const USAGE_LIMIT_ALERT_CHOICES: ReadonlyArray<UsageLimitAlertPercent> = [null, 50, 75, 90];
const alertValue = (percent: UsageLimitAlertPercent) =>
  percent === null ? "off" : String(percent);

export function UsageLimitAlertSettings() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const percent = useScopedSettings((settings) => settings.usageLimitAlertPercent);
  const updateSettings = useUpdateScopedSettings();
  const label = (choice: UsageLimitAlertPercent) =>
    choice === null ? gt("Off") : gt("At {percent}%", { percent: choice });

  return (
    <SettingsRow
      {...searchableSetting("usage-limit-alerts")}
      hint={gt(
        "Alert when an account's reported usage limit reaches this level, and again when it runs out. Uses the notification settings above.",
      )}
      control={
        <Select
          value={alertValue(percent)}
          onValueChange={(value) => {
            const next = USAGE_LIMIT_ALERT_CHOICES.find((choice) => alertValue(choice) === value);
            if (next !== undefined) updateSettings({ usageLimitAlertPercent: next });
          }}
        >
          <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={gt("Usage limit alerts")}>
            <SelectValue>{label(percent)}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {USAGE_LIMIT_ALERT_CHOICES.map((choice) => (
              <SelectItem key={alertValue(choice)} hideIndicator value={alertValue(choice)}>
                {label(choice)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
