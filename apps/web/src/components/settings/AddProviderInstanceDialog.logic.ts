import type { ProviderInstanceEnvironment } from "@t3tools/contracts";
import { msg } from "gt-react";

export type WizardNavigation =
  | { readonly kind: "navigate"; readonly step: number }
  | { readonly kind: "blocked"; readonly step: number; readonly error: string };

const IDENTITY_STEP = 1;
const ACP_REGISTRY_IDENTITY_STEP = 1;

const PROVIDER_STEP = msg("Provider", { $context: "wizard step" });
const IDENTITY_STEP_LABEL = msg("Identity", { $context: "wizard step" });

export const ADD_PROVIDER_WIZARD_STEPS = [
  PROVIDER_STEP,
  IDENTITY_STEP_LABEL,
  msg("Config", { $context: "wizard step" }),
] as const;
export const ACP_REGISTRY_WIZARD_STEPS = [
  PROVIDER_STEP,
  IDENTITY_STEP_LABEL,
  msg("Sign in", { $context: "wizard step" }),
] as const;
export const LOCAL_ACP_WIZARD_STEPS = [PROVIDER_STEP, IDENTITY_STEP_LABEL] as const;

export interface ProviderIdentityDraft {
  readonly label: string;
  readonly accentColor: string;
  readonly instanceIdOverride: string | null;
}

const EMPTY_PROVIDER_IDENTITY_DRAFT: ProviderIdentityDraft = {
  label: "",
  accentColor: "",
  instanceIdOverride: null,
};

export function getProviderIdentityDraft(
  drafts: Readonly<Record<string, ProviderIdentityDraft>>,
  driver: string,
): ProviderIdentityDraft {
  return drafts[driver] ?? EMPTY_PROVIDER_IDENTITY_DRAFT;
}

export function updateProviderIdentityDraft(
  drafts: Readonly<Record<string, ProviderIdentityDraft>>,
  driver: string,
  update: Partial<ProviderIdentityDraft>,
): Record<string, ProviderIdentityDraft> {
  return {
    ...drafts,
    [driver]: { ...getProviderIdentityDraft(drafts, driver), ...update },
  };
}

/** Agents whose new account goes straight to sign-in. Codex and Antigravity have their own setup. */
const SIGN_IN_STEP_DRIVERS: ReadonlySet<string> = new Set([
  "claudeAgent",
  "cursor",
  "fx",
  "grok",
  "kiro",
  "muse",
  "opencode",
  "pi",
]);

export const opensSignInStep = (driver: string) => SIGN_IN_STEP_DRIVERS.has(driver);

/** The variable that moves a CLI's saved sign-in; the others keep one sign-in per computer. */
const ACCOUNT_HOME_VARIABLES: Readonly<Record<string, string>> = {
  fx: "FX_HOME",
  grok: "GROK_HOME",
  pi: "PI_CODING_AGENT_DIR",
};

/**
 * Gives an extra account its own folder, or it would share the first account's sign-in. The first
 * account keeps the CLI's usual folder, where the person may already be signed in.
 */
export function separateAccountHome(
  driver: string,
  instanceId: string,
  config: Readonly<Record<string, unknown>>,
  instances: Readonly<Record<string, { readonly driver: string }>>,
): {
  readonly config: Readonly<Record<string, unknown>>;
  readonly environment: ProviderInstanceEnvironment;
} {
  if (driver === "claudeAgent") {
    const hasHome = typeof config.homePath === "string" && config.homePath.trim().length > 0;
    return {
      config: hasHome ? config : { ...config, homePath: `~/.claude-accounts/${instanceId}` },
      environment: [],
    };
  }
  const isExtra = Object.values(instances).some((instance) => instance.driver === driver);
  const variable = isExtra ? ACCOUNT_HOME_VARIABLES[driver] : undefined;
  return {
    config,
    environment: variable
      ? [{ name: variable, value: `~/.${driver}-accounts/${instanceId}`, sensitive: false }]
      : [],
  };
}

export function isConfiguredAcpRegistryAgent(
  instances: Readonly<Record<string, { readonly driver: string; readonly config?: unknown }>>,
  agentId: string,
): boolean {
  return Object.values(instances).some((instance) => {
    if (
      instance.driver !== "acpRegistry" ||
      !instance.config ||
      typeof instance.config !== "object"
    ) {
      return false;
    }
    const config = instance.config as Record<string, unknown>;
    return config.source !== "local" && config.agentId === agentId;
  });
}

export function resolveWizardNavigation(
  currentStep: number,
  requestedStep: number,
  stepCount: number,
  validation: {
    readonly instanceIdError: string | null;
    readonly identityStep?: number;
    readonly prerequisite?: {
      readonly step: number;
      readonly error: string | null;
    };
  },
): WizardNavigation {
  const lastStep = Math.max(0, stepCount - 1);
  const targetStep = Math.max(0, Math.min(lastStep, requestedStep));
  const identityStep = validation.identityStep ?? IDENTITY_STEP;
  const prerequisite = validation.prerequisite;

  if (prerequisite?.error && currentStep <= prerequisite.step && targetStep > prerequisite.step) {
    return {
      kind: "blocked",
      step: Math.min(prerequisite.step, lastStep),
      error: prerequisite.error,
    };
  }

  const movesForwardPastIdentity = currentStep <= identityStep && targetStep > identityStep;

  if (movesForwardPastIdentity && validation.instanceIdError !== null) {
    return {
      kind: "blocked",
      step: Math.min(identityStep, lastStep),
      error: validation.instanceIdError,
    };
  }

  return { kind: "navigate", step: targetStep };
}

export function resolveAcpRegistryWizardNavigation(
  currentStep: number,
  requestedStep: number,
  validation: {
    readonly instanceIdError: string | null;
    readonly selectionError: string | null;
  },
): WizardNavigation {
  return resolveWizardNavigation(currentStep, requestedStep, ACP_REGISTRY_WIZARD_STEPS.length, {
    instanceIdError: validation.instanceIdError,
    identityStep: ACP_REGISTRY_IDENTITY_STEP,
    prerequisite: { step: 0, error: validation.selectionError },
  });
}
