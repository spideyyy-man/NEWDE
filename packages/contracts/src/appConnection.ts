import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ProviderDriverKind } from "./providerInstance.ts";

/** The key an agent keeps the app under, so it must be safe in every agent's config format. */
export const AppName = TrimmedNonEmptyString.check(
  Schema.isMaxLength(64),
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
);
export type AppName = typeof AppName.Type;

/** Agents send the user's sign-in to this address, so only this computer may skip encryption. */
export function isAppAddress(text: string): boolean {
  if (!URL.canParse(text)) return false;
  const { protocol, hostname, username, password } = new URL(text);
  if (username !== "" || password !== "") return false;
  return (
    protocol === "https:" ||
    (protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(hostname))
  );
}

export const AppAddInput = Schema.Struct({
  name: AppName,
  url: TrimmedNonEmptyString.check(
    Schema.isMaxLength(2_000),
    Schema.makeFilter(
      (text) => isAppAddress(text) || "Enter a web address that starts with https://",
    ),
  ),
});
export type AppAddInput = typeof AppAddInput.Type;

/** What happened in each agent. */
export const AppAddResult = Schema.Struct({
  added: Schema.Array(ProviderDriverKind),
  /** The agent already had an app with this name, which was left as it was. */
  kept: Schema.Array(ProviderDriverKind),
  failed: Schema.Array(ProviderDriverKind),
});
export type AppAddResult = typeof AppAddResult.Type;

export const ConnectedApp = Schema.Struct({
  name: AppName,
  /** Without the query, which can hold a key. */
  address: Schema.String,
  drivers: Schema.Array(ProviderDriverKind),
});
export type ConnectedApp = typeof ConnectedApp.Type;

export const AppListResult = Schema.Struct({
  /** The installed agents that apps can be added to. */
  agents: Schema.Array(ProviderDriverKind),
  apps: Schema.Array(ConnectedApp),
});
export type AppListResult = typeof AppListResult.Type;

export const AppRemoveInput = Schema.Struct({ name: AppName, address: Schema.String });
export type AppRemoveInput = typeof AppRemoveInput.Type;

const AppConnectionFailure = Schema.Literals(["noAgents", "removeFailed", "readFailed"]);
export type AppConnectionFailure = typeof AppConnectionFailure.Type;

const FAILURE_MESSAGES: Record<AppConnectionFailure, string> = {
  noAgents: "No installed agent can take apps yet.",
  removeFailed: "The app could not be removed from every agent.",
  readFailed: "The agents' apps could not be read.",
};

export class AppConnectionError extends Schema.TaggedError<AppConnectionError>()(
  "AppConnectionError",
  { reason: AppConnectionFailure, cause: Schema.optional(Schema.Defect()) },
) {
  override get message(): string {
    return FAILURE_MESSAGES[this.reason];
  }
}
