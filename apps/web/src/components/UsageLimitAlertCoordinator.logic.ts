import type { ServerProviderUsageWindow } from "@t3tools/contracts";
import type { LimitAccount } from "@t3tools/shared/usageLimits";

export interface UsageLimitAlert {
  readonly level: "threshold" | "exhausted";
  readonly account: LimitAccount;
  readonly window: ServerProviderUsageWindow;
}

/**
 * Compares each account window's reported use with its previous reading. Only a crossing alerts:
 * a first reading never does, so startup and reconnects stay quiet, and a reset re-arms the window.
 */
export function crossedUsageLimitAlerts(
  previous: ReadonlyMap<string, number>,
  accounts: readonly LimitAccount[],
  thresholdPercent: number,
): { readonly readings: ReadonlyMap<string, number>; readonly alerts: readonly UsageLimitAlert[] } {
  // Accounts missing from this report keep their last reading, so an outage cannot re-arm them.
  const readings = new Map(previous);
  const alerts: UsageLimitAlert[] = [];
  for (const account of accounts) {
    for (const window of account.limits.windows) {
      const key = `${account.key}:${window.kind}:${window.id}`;
      const before = previous.get(key);
      readings.set(key, window.usedPercent);
      if (before === undefined) continue;
      if (before < 100 && window.usedPercent >= 100) {
        alerts.push({ level: "exhausted", account, window });
      } else if (before < thresholdPercent && window.usedPercent >= thresholdPercent) {
        alerts.push({ level: "threshold", account, window });
      }
    }
  }
  return { readings, alerts };
}
