import type { GitHubAccount, GitHubCommitSummary, GitHubRepository } from "@t3tools/contracts";

export interface ListedRepository {
  readonly repository: GitHubRepository;
  /** The accounts that can open it; the first one reads it. */
  readonly logins: readonly string[];
}

export type RepositoryKind = "all" | "public" | "private" | "forks" | "archived";
export type RepositoryOrder = "recent" | "stars" | "name";

/** One entry per repository, however many of the accounts can see it, latest first. */
export function listRepositories(
  accounts: readonly GitHubAccount[],
  login: string | null,
): readonly ListedRepository[] {
  const byName = new Map<string, { repository: GitHubRepository; logins: string[] }>();
  for (const account of accounts) {
    if (login !== null && account.login !== login) continue;
    for (const repository of account.repositories) {
      const known = byName.get(repository.nameWithOwner);
      if (known) known.logins.push(account.login);
      else byName.set(repository.nameWithOwner, { repository, logins: [account.login] });
    }
  }
  return [...byName.values()];
}

function matchesKind(repository: GitHubRepository, kind: RepositoryKind): boolean {
  switch (kind) {
    case "all":
      return true;
    case "public":
      return !repository.isPrivate;
    case "private":
      return repository.isPrivate;
    case "forks":
      return repository.isFork;
    case "archived":
      return repository.isArchived;
  }
}

export function arrangeRepositories(
  repositories: readonly ListedRepository[],
  {
    search,
    kind,
    order,
  }: {
    readonly search: string;
    readonly kind: RepositoryKind;
    readonly order: RepositoryOrder;
  },
): readonly ListedRepository[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const recent = (a: ListedRepository, b: ListedRepository) =>
    (b.repository.pushedAt ?? "").localeCompare(a.repository.pushedAt ?? "");
  return repositories
    .filter(({ repository }) => {
      if (!matchesKind(repository, kind)) return false;
      const text =
        `${repository.nameWithOwner} ${repository.description ?? ""} ${repository.language?.name ?? ""}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .toSorted((a, b) =>
      order === "stars"
        ? b.repository.stars - a.repository.stars || recent(a, b)
        : order === "name"
          ? shortName(a.repository).localeCompare(shortName(b.repository))
          : recent(a, b),
    );
}

export function shortName({ nameWithOwner }: Pick<GitHubRepository, "nameWithOwner">): string {
  return nameWithOwner.slice(nameWithOwner.indexOf("/") + 1);
}

export type CommitKind = "added" | "fixed" | "docs";
const COMMIT_KINDS = new Map<string, CommitKind>([
  ["feat", "added"],
  ["fix", "fixed"],
  ["docs", "docs"],
]);

/** Turns the `feat(web): ` habit into a kind that can be shown in words; other titles stay whole. */
export function readCommitTitle(title: string): {
  readonly kind: CommitKind | null;
  readonly text: string;
} {
  const match = /^([a-z]+)(?:\([^)]*\))?!?:\s+(.+)$/i.exec(title);
  const kind = COMMIT_KINDS.get(match?.[1]?.toLowerCase() ?? "");
  const text = match?.[2];
  return kind === undefined || text === undefined
    ? { kind: null, text: title }
    : { kind, text: text.charAt(0).toUpperCase() + text.slice(1) };
}

const localDay = (iso: string) => new Date(iso).toDateString();

/** Commits under the day they were made, in the order they came. */
export function commitsByDay(
  commits: readonly GitHubCommitSummary[],
): ReadonlyArray<{ readonly day: string; readonly commits: readonly GitHubCommitSummary[] }> {
  const days: Array<{ day: string; commits: GitHubCommitSummary[] }> = [];
  for (const commit of commits) {
    const day = localDay(commit.committedAt);
    const last = days.at(-1);
    if (last?.day === day) last.commits.push(commit);
    else days.push({ day, commits: [commit] });
  }
  return days;
}

const RELATIVE = "(?![a-z][a-z0-9+.-]*:|//|#)";
const MARKDOWN_TARGET = new RegExp(`(\\]\\(<?)${RELATIVE}([^)\\s>]+)`, "gi");
const HTML_TARGET = new RegExp(`(\\s(?:src|href)=["'])${RELATIVE}([^"']+)`, "gi");
const PICTURE = /\.(?:png|jpe?g|gif|svg|webp|avif)(?:[?#].*)?$/i;

/** A README points at files beside it, which only exist on GitHub. */
export function withGitHubLinks(readme: string, nameWithOwner: string): string {
  const resolve = (_match: string, before: string, target: string) => {
    const path = target.replace(/^(?:\.?\/)+/, "");
    return PICTURE.test(path)
      ? `${before}https://raw.githubusercontent.com/${nameWithOwner}/HEAD/${path}`
      : `${before}https://github.com/${nameWithOwner}/blob/HEAD/${path}`;
  };
  return readme.replace(MARKDOWN_TARGET, resolve).replace(HTML_TARGET, resolve);
}

/** Only a secure page on another origin may be framed, so a site can never pose as this app. */
export function canShowLive(homepage: string | null, ownOrigin: string): homepage is string {
  if (homepage === null || !URL.canParse(homepage)) return false;
  const { protocol, origin } = new URL(homepage);
  return protocol === "https:" && origin !== ownOrigin;
}
