import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { GitHubLibraryError, type GitHubLibraryFailure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { msg, useMessages } from "gt-react";

const FAILURES: Record<GitHubLibraryFailure, string> = {
  cliMissing: msg("Install GitHub's command line (gh) on this computer first."),
  signedOut: msg("GitHub no longer accepts this account's sign-in. Add the account again."),
  notFound: msg("GitHub cannot find this, or the account may not see it."),
  rateLimited: msg("GitHub asked to wait before reading more. Try again in a few minutes."),
  unreachable: msg("GitHub could not be reached. Check your internet connection and try again."),
  signInFailed: msg("The sign-in did not finish. Try again."),
  signInEnded: msg("The sign-in was stopped."),
  signOutFailed: msg("The account could not be removed. Try again."),
};

const isGitHubLibraryError = Schema.is(GitHubLibraryError);

/** Plain words for a failed read or command, or null when it was only cancelled. */
export function useGitHubFailure() {
  const m = useMessages();
  const text = (error: unknown) =>
    isGitHubLibraryError(error)
      ? m(FAILURES[error.reason])
      : (thrownErrorMessage(error, m) ?? m(msg("An error occurred.")));
  return {
    reason: (reason: GitHubLibraryFailure) => m(FAILURES[reason]),
    read: text,
    command: (
      result: Extract<AtomCommandResult<unknown, unknown>, { readonly _tag: "Failure" }>,
    ): string | null =>
      isAtomCommandInterrupted(result) ? null : text(squashAtomCommandFailure(result)),
  };
}
