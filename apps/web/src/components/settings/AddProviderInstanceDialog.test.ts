import { describe, expect, it } from "vite-plus/test";

import {
  getProviderIdentityDraft,
  resolveAcpRegistryWizardNavigation,
  resolveWizardNavigation,
  separateAccountHome,
  updateProviderIdentityDraft,
} from "./AddProviderInstanceDialog.logic";

describe("resolveWizardNavigation", () => {
  const invalidId = { instanceIdError: "Instance ID is required." };

  // regression: #2813 the wizard advanced past an invalid instance id
  it("blocks Next from Identity to Config while the instance id is invalid", () => {
    expect(resolveWizardNavigation(1, 2, 3, invalidId)).toEqual({
      kind: "blocked",
      step: 1,
      error: "Instance ID is required.",
    });
  });

  it("stops a direct Driver-to-Config skip at Identity and surfaces its error", () => {
    expect(resolveWizardNavigation(0, 2, 3, invalidId)).toEqual({
      kind: "blocked",
      step: 1,
      error: "Instance ID is required.",
    });
  });
});

describe("separateAccountHome", () => {
  it("gives another Claude account its own folder and keeps one the person typed", () => {
    expect(separateAccountHome("claudeAgent", "claude_2", {}, {}).config).toEqual({
      homePath: "~/.claude-accounts/claude_2",
    });
    expect(
      separateAccountHome("claudeAgent", "claude_2", { homePath: "~/work-claude" }, {}).config,
    ).toEqual({ homePath: "~/work-claude" });
  });

  it("moves only an extra account, so the first keeps a sign-in made in a terminal", () => {
    expect(separateAccountHome("grok", "grok", {}, { fx: { driver: "fx" } }).environment).toEqual(
      [],
    );
    expect(
      separateAccountHome("grok", "grok_2", {}, { grok: { driver: "grok" } }).environment,
    ).toEqual([{ name: "GROK_HOME", value: "~/.grok-accounts/grok_2", sensitive: false }]);
    expect(separateAccountHome("kiro", "kiro_2", {}, { kiro: { driver: "kiro" } })).toEqual({
      config: {},
      environment: [],
    });
  });
});

describe("ACP Registry wizard", () => {
  it("requires a prepared result or valid manual configuration before Identity", () => {
    expect(
      resolveAcpRegistryWizardNavigation(0, 1, {
        instanceIdError: null,
        selectionError: "Select an ACP or configure one manually.",
      }),
    ).toEqual({
      kind: "blocked",
      step: 0,
      error: "Select an ACP or configure one manually.",
    });

    expect(
      resolveAcpRegistryWizardNavigation(0, 1, {
        instanceIdError: null,
        selectionError: null,
      }),
    ).toEqual({ kind: "navigate", step: 1 });
  });

  it("keeps registry-prefilled identity separate from other drivers", () => {
    const registryDrafts = updateProviderIdentityDraft({}, "acpRegistry", {
      label: "Gemini CLI",
      instanceIdOverride: "acpRegistry_gemini_cli",
    });

    expect(getProviderIdentityDraft(registryDrafts, "codex")).toEqual({
      label: "",
      accentColor: "",
      instanceIdOverride: null,
    });

    const drafts = updateProviderIdentityDraft(registryDrafts, "codex", {
      label: "Work",
      instanceIdOverride: "codex_work",
    });
    expect(getProviderIdentityDraft(drafts, "acpRegistry")).toMatchObject({
      label: "Gemini CLI",
      instanceIdOverride: "acpRegistry_gemini_cli",
    });
  });
});
