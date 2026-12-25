import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const GitHubLogin = TrimmedNonEmptyString.check(
  Schema.isMaxLength(100),
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
);

/** `owner/name`. Both halves go into request paths, so neither may be a dot segment. */
export const GitHubRepositoryName = TrimmedNonEmptyString.check(
  Schema.isMaxLength(210),
  Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_-]*\/(?!\.{1,2}$)[A-Za-z0-9_.-]+$/),
);

const GitHubLanguage = Schema.Struct({ name: Schema.String, color: Schema.NullOr(Schema.String) });

export const GitHubRepository = Schema.Struct({
  nameWithOwner: GitHubRepositoryName,
  description: Schema.NullOr(Schema.String),
  url: Schema.String,
  homepage: Schema.NullOr(Schema.String),
  /** The picture its owner chose for shared links, or null when GitHub would only draw a stock one. */
  image: Schema.NullOr(Schema.String),
  isPrivate: Schema.Boolean,
  isFork: Schema.Boolean,
  isArchived: Schema.Boolean,
  stars: Schema.Number,
  forks: Schema.Number,
  openIssues: Schema.Number,
  openPullRequests: Schema.Number,
  language: Schema.NullOr(GitHubLanguage),
  pushedAt: Schema.NullOr(Schema.String),
});
export type GitHubRepository = typeof GitHubRepository.Type;

export const GitHubLibraryFailure = Schema.Literals([
  "cliMissing",
  "signedOut",
  "notFound",
  "rateLimited",
  "unreachable",
  "signInFailed",
  "signInEnded",
  "signOutFailed",
]);
export type GitHubLibraryFailure = typeof GitHubLibraryFailure.Type;

export const GitHubAccount = Schema.Struct({
  login: GitHubLogin,
  name: Schema.NullOr(Schema.String),
  avatarUrl: Schema.NullOr(Schema.String),
  /** The account the GitHub command line, and so `git push`, uses on this computer. */
  isMain: Schema.Boolean,
  /** Set when the account's repositories could not be read. */
  failure: Schema.NullOr(GitHubLibraryFailure),
  repositories: Schema.Array(GitHubRepository),
  /** Larger than `repositories.length` when the account has more than are listed. */
  totalRepositories: Schema.Number,
});
export type GitHubAccount = typeof GitHubAccount.Type;

export const GitHubAccountList = Schema.Struct({
  /** False when the computer lacks the GitHub command line, which holds the sign-ins. */
  canSignIn: Schema.Boolean,
  accounts: Schema.Array(GitHubAccount),
});
export type GitHubAccountList = typeof GitHubAccountList.Type;

export const GitHubRepositoryInput = Schema.Struct({
  login: GitHubLogin,
  repository: GitHubRepositoryName,
});
export type GitHubRepositoryInput = typeof GitHubRepositoryInput.Type;

const GitHubPerson = Schema.Struct({ login: Schema.String, avatarUrl: Schema.String });

export const GitHubRepositoryDetail = Schema.Struct({
  repository: GitHubRepository,
  createdAt: Schema.String,
  /** Null while the repository is empty. */
  defaultBranch: Schema.NullOr(Schema.String),
  branches: Schema.Array(Schema.String),
  totalCommits: Schema.Number,
  watchers: Schema.Number,
  license: Schema.NullOr(Schema.String),
  topics: Schema.Array(Schema.String),
  latestRelease: Schema.NullOr(Schema.Struct({ name: Schema.String, url: Schema.String })),
  languages: Schema.Array(Schema.Struct({ ...GitHubLanguage.fields, share: Schema.Number })),
  contributors: Schema.Array(GitHubPerson),
  readme: Schema.NullOr(Schema.String),
});
export type GitHubRepositoryDetail = typeof GitHubRepositoryDetail.Type;

export const GitHubCommitsInput = Schema.Struct({
  ...GitHubRepositoryInput.fields,
  branch: TrimmedNonEmptyString.check(Schema.isMaxLength(500)),
  /** `next` from the page before. */
  after: Schema.NullOr(Schema.String.check(Schema.isMaxLength(500))),
});
export type GitHubCommitsInput = typeof GitHubCommitsInput.Type;

export const GitHubCommitSummary = Schema.Struct({
  sha: Schema.String,
  title: Schema.String,
  body: Schema.String,
  committedAt: Schema.String,
  url: Schema.String,
  additions: Schema.Number,
  deletions: Schema.Number,
  author: Schema.Struct({ name: Schema.String, avatarUrl: Schema.NullOr(Schema.String) }),
});
export type GitHubCommitSummary = typeof GitHubCommitSummary.Type;

export const GitHubCommitPage = Schema.Struct({
  commits: Schema.Array(GitHubCommitSummary),
  next: Schema.NullOr(Schema.String),
});
export type GitHubCommitPage = typeof GitHubCommitPage.Type;

export const GitHubCommitFilesInput = Schema.Struct({
  ...GitHubRepositoryInput.fields,
  sha: Schema.String.check(Schema.isPattern(/^[0-9a-f]{40,64}$/)),
});
export type GitHubCommitFilesInput = typeof GitHubCommitFilesInput.Type;

export const GitHubCommitFile = Schema.Struct({
  path: Schema.String,
  status: Schema.Literals(["added", "removed", "renamed", "changed"]),
  additions: Schema.Number,
  deletions: Schema.Number,
  /** The changed lines, or null for a file without any to show, such as a picture. */
  patch: Schema.NullOr(Schema.String),
});
export type GitHubCommitFile = typeof GitHubCommitFile.Type;

export const GitHubSignInPrompt = Schema.Struct({ code: Schema.String, url: Schema.String });
export type GitHubSignInPrompt = typeof GitHubSignInPrompt.Type;

export const GitHubAccountInput = Schema.Struct({ login: GitHubLogin });
export type GitHubAccountInput = typeof GitHubAccountInput.Type;

const FAILURE_MESSAGES: Record<GitHubLibraryFailure, string> = {
  cliMissing: "The GitHub command line (gh) is not installed on this computer.",
  signedOut: "GitHub no longer accepts this account's sign-in. Add the account again.",
  notFound: "GitHub cannot find this, or the account may not see it.",
  rateLimited: "GitHub asked to wait before reading more. Try again in a few minutes.",
  unreachable: "GitHub could not be reached.",
  signInFailed: "The sign-in did not finish.",
  signInEnded: "The sign-in was stopped.",
  signOutFailed: "The account could not be removed.",
};

export class GitHubLibraryError extends Schema.TaggedError<GitHubLibraryError>()(
  "GitHubLibraryError",
  { reason: GitHubLibraryFailure, cause: Schema.optional(Schema.Defect()) },
) {
  override get message(): string {
    return FAILURE_MESSAGES[this.reason];
  }
}
