import { describe, expect, it } from "vite-plus/test";
import type { DesktopPermissionWidgetState } from "@t3tools/contracts";
import { resolvePermissionWidgetAction } from "./permissionWidget.logic.ts";

const state: DesktopPermissionWidgetState = {
  enabled: true,
  heading: "Permission requests",
  openLabel: "Open",
  dismissLabel: "Hide",
  items: [
    {
      key: "thread-a:request-1",
      title: "Build",
      detail: "Run build?",
      actions: [
        { id: "accept", label: "Allow" },
        { id: "decline", label: "Deny" },
      ],
      busy: false,
      error: null,
    },
    {
      key: "thread-b:request-2",
      title: "Expired",
      detail: "Not resumable",
      actions: [],
      busy: false,
      error: null,
    },
  ],
};

describe("resolvePermissionWidgetAction", () => {
  it("accepts open actions for visible requests", () => {
    expect(
      resolvePermissionWidgetAction(state, { type: "open", key: "thread-a:request-1" }),
    ).toEqual({ type: "open", key: "thread-a:request-1" });
  });
  it("accepts only response options exposed by the current request", () => {
    expect(
      resolvePermissionWidgetAction(state, {
        type: "respond",
        key: "thread-a:request-1",
        actionId: "accept",
      }),
    ).toEqual({ type: "respond", key: "thread-a:request-1", actionId: "accept" });
    expect(
      resolvePermissionWidgetAction(state, {
        type: "respond",
        key: "thread-a:request-1",
        actionId: "admin_override",
      }),
    ).toBeNull();
  });
  it("rejects a second answer while the first is still being sent", () => {
    const sending: DesktopPermissionWidgetState = {
      ...state,
      items: state.items.map((item) => ({ ...item, busy: true })),
    };
    expect(
      resolvePermissionWidgetAction(sending, {
        type: "respond",
        key: "thread-a:request-1",
        actionId: "decline",
      }),
    ).toBeNull();
    expect(
      resolvePermissionWidgetAction(sending, { type: "open", key: "thread-a:request-1" }),
    ).toEqual({ type: "open", key: "thread-a:request-1" });
  });
  it("rejects stale, hidden, disabled, and malformed requests", () => {
    expect(resolvePermissionWidgetAction(state, { type: "open", key: "stale" })).toBeNull();
    expect(resolvePermissionWidgetAction(null, { type: "open", key: "thread-a:request-1" })).toBe(
      null,
    );
    expect(
      resolvePermissionWidgetAction(state, {
        type: "respond",
        key: "thread-b:request-2",
        actionId: "accept",
      }),
    ).toBeNull();
    expect(
      resolvePermissionWidgetAction(
        { ...state, enabled: false },
        {
          type: "open",
          key: "thread-a:request-1",
        },
      ),
    ).toBeNull();
    expect(resolvePermissionWidgetAction(state, null)).toBeNull();
    expect(resolvePermissionWidgetAction(state, { type: "exec", key: "thread-a:request-1" })).toBe(
      null,
    );
    expect(
      resolvePermissionWidgetAction(state, { type: "respond", key: "thread-a:request-1" }),
    ).toBeNull();
    expect(
      resolvePermissionWidgetAction(state, {
        type: "respond",
        key: "thread-a:request-1",
        actionId: { toString: () => "accept" },
      }),
    ).toBeNull();
  });
});
