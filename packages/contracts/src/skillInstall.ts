import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ProviderDriverKind } from "./providerInstance.ts";

/** Also the skill's folder name in each agent, so it must stay one plain path segment. */
export const SkillName = TrimmedNonEmptyString.check(
  Schema.isMaxLength(100),
  Schema.isPattern(/^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/),
);
export type SkillName = typeof SkillName.Type;

/** `owner/repo`, or a github.com link to a repository or to a folder in one. */
const SkillRepository = TrimmedNonEmptyString.check(Schema.isMaxLength(500));

export const SkillFindInput = Schema.Struct({ repository: SkillRepository });
export type SkillFindInput = typeof SkillFindInput.Type;

export const FoundSkill = Schema.Struct({
  name: SkillName,
  description: Schema.optionalKey(Schema.String),
});
export type FoundSkill = typeof FoundSkill.Type;

export const SkillFindResult = Schema.Struct({ skills: Schema.Array(FoundSkill) });
export type SkillFindResult = typeof SkillFindResult.Type;

export const SkillInstallInput = Schema.Struct({
  repository: SkillRepository,
  names: Schema.NonEmptyArray(SkillName).check(Schema.isMaxLength(500)),
});
export type SkillInstallInput = typeof SkillInstallInput.Type;

/** What happened to one skill in each agent. */
export const SkillInstallOutcome = Schema.Struct({
  name: SkillName,
  added: Schema.Array(ProviderDriverKind),
  /** The agent already had a skill with this name, which was left as it was. */
  kept: Schema.Array(ProviderDriverKind),
  failed: Schema.Array(ProviderDriverKind),
});
export type SkillInstallOutcome = typeof SkillInstallOutcome.Type;

export const SkillInstallResult = Schema.Struct({ outcomes: Schema.Array(SkillInstallOutcome) });
export type SkillInstallResult = typeof SkillInstallResult.Type;

export const SkillListResult = Schema.Struct({
  /** Every agent that has a skills folder, connected or not. Only connected ones get new skills. */
  folders: Schema.Array(
    Schema.Struct({ path: Schema.String, drivers: Schema.Array(ProviderDriverKind) }),
  ),
  /** Only skills this server copied in, which are the only ones it removes. */
  installed: Schema.Array(
    Schema.Struct({
      name: SkillName,
      repository: Schema.String,
      drivers: Schema.Array(ProviderDriverKind),
    }),
  ),
});
export type SkillListResult = typeof SkillListResult.Type;

export const SkillRemoveInput = Schema.Struct({ name: SkillName });
export type SkillRemoveInput = typeof SkillRemoveInput.Type;

const SkillInstallFailure = Schema.Literals([
  "invalidRepository",
  "downloadFailed",
  "noSkillsFound",
  "noAgents",
  "removeFailed",
  "readFailed",
]);
export type SkillInstallFailure = typeof SkillInstallFailure.Type;

const FAILURE_MESSAGES: Record<SkillInstallFailure, string> = {
  invalidRepository: "Enter a GitHub repository, such as owner/name or a github.com link.",
  downloadFailed: "The repository could not be downloaded.",
  noSkillsFound: "No skills were found there.",
  noAgents: "No installed agent can take skills yet.",
  removeFailed: "The skill could not be removed from every agent.",
  readFailed: "The agents' skills could not be read.",
};

export class SkillInstallError extends Schema.TaggedError<SkillInstallError>()(
  "SkillInstallError",
  {
    reason: SkillInstallFailure,
    /** Git's own words, with credentials removed. */
    detail: Schema.optional(Schema.String),
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    const summary = FAILURE_MESSAGES[this.reason];
    return this.detail === undefined ? summary : `${summary} ${this.detail}`;
  }
}
