import { AppName, type ConnectedApp, type ProviderDriverKind } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { msg } from "gt-react";

export interface PopularApp {
  readonly name: AppName;
  readonly brand: string;
  readonly description: string;
  readonly url: string;
}

/** Only apps an agent can sign in to by itself. Slack, GitHub and Asana need a registered client. */
export const POPULAR_APPS: readonly PopularApp[] = [
  {
    name: "figma",
    brand: "Figma",
    description: msg("Turn designs into code. Figma only lets in agents it has approved."),
    url: "https://mcp.figma.com/mcp",
  },
  {
    name: "atlassian",
    brand: "Atlassian",
    description: msg("Jira issues and Confluence pages"),
    url: "https://mcp.atlassian.com/v1/mcp",
  },
  {
    name: "canva",
    brand: "Canva",
    description: msg("Find, make and export designs"),
    url: "https://mcp.canva.com/mcp",
  },
  {
    name: "linear",
    brand: "Linear",
    description: msg("Issues and projects"),
    url: "https://mcp.linear.app/mcp",
  },
  {
    name: "notion",
    brand: "Notion",
    description: msg("Search, read and write pages"),
    url: "https://mcp.notion.com/mcp",
  },
  {
    name: "sentry",
    brand: "Sentry",
    description: msg("Errors in your running apps"),
    url: "https://mcp.sentry.dev/mcp",
  },
  {
    name: "stripe",
    brand: "Stripe",
    description: msg("Payments, customers and invoices"),
    url: "https://mcp.stripe.com/",
  },
  {
    name: "supabase",
    brand: "Supabase",
    description: msg("Databases and projects"),
    url: "https://mcp.supabase.com/mcp",
  },
  {
    name: "vercel",
    brand: "Vercel",
    description: msg("Websites and deployments"),
    url: "https://mcp.vercel.com/",
  },
];

const isAppName = Schema.is(AppName);

/** The name agents store an app under, or null when nothing usable is left of what was typed. */
export function appNameFrom(text: string): AppName | null {
  const name = text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|-+$/g, "");
  return isAppName(name) ? name : null;
}

export function appLabel(app: Pick<ConnectedApp, "name" | "address">): string {
  const known = POPULAR_APPS.find(({ name, url }) => name === app.name && url === app.address);
  return known?.brand ?? app.name;
}

/** The connected agents that do not have the app yet. */
export function agentsMissing(
  app: Pick<PopularApp, "name" | "url">,
  agents: readonly ProviderDriverKind[],
  connected: readonly ConnectedApp[],
): readonly ProviderDriverKind[] {
  const having = connected.find(({ name, address }) => name === app.name && address === app.url);
  return agents.filter((agent) => having?.drivers.includes(agent) !== true);
}
