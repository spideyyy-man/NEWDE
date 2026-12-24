import { ProviderDriverKind, type ServerProviderUsageWindow } from "@t3tools/contracts";
import type { LimitAccount } from "@t3tools/shared/usageLimits";
import { describe, expect, it } from "vite-plus/test";

import { crossedUsageLimitAlerts } from "./UsageLimitAlertCoordinator.logic";

const account = (usedPercent: number): LimitAccount => ({
  key: "env:codex",
  driver: ProviderDriverKind.make("codex"),
  displayName: "Work",
  email: undefined,
  plan: undefined,
  accentColor: undefined,
  environments: [],
  sourceLabel: null,
  redeem: null,
  limits: {
    checkedAt: "2026-12-12T00:00:00.000Z",
    windows: [{ id: "primary", kind: "session", label: "5h", usedPercent }],
  },
});

const levels = (previous: number | undefined, next: number) =>
  crossedUsageLimitAlerts(
    previous === undefined ? new Map() : new Map([["env:codex:session:primary", previous]]),
    [account(next)],
    90,
  ).alerts.map((alert) => alert.level);

describe("crossedUsageLimitAlerts", () => {
  it.each([
    { previous: undefined, next: 95, expected: [] },
    { previous: 80, next: 89, expected: [] },
    { previous: 80, next: 90, expected: ["threshold"] },
    { previous: 92, next: 95, expected: [] },
    { previous: 95, next: 100, expected: ["exhausted"] },
    { previous: 50, next: 100, expected: ["exhausted"] },
    { previous: 100, next: 100, expected: [] },
    { previous: 100, next: 10, expected: [] },
    { previous: 10, next: 91, expected: ["threshold"] },
  ])("$previous% → $next% alerts $expected", ({ previous, next, expected }) => {
    expect(levels(previous, next)).toEqual(expected);
  });

  it("keeps a missing account's reading so its return does not re-alert", () => {
    const first = crossedUsageLimitAlerts(new Map(), [account(95)], 90);
    const gone = crossedUsageLimitAlerts(first.readings, [], 90);
    const back = crossedUsageLimitAlerts(gone.readings, [account(96)], 90);
    expect(back.alerts).toEqual([]);
    const window: ServerProviderUsageWindow | undefined = account(100).limits.windows[0];
    expect(crossedUsageLimitAlerts(back.readings, [account(100)], 90).alerts).toEqual([
      { level: "exhausted", account: account(100), window },
    ]);
  });
});
