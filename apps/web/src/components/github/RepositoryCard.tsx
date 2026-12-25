import type { GitHubAccount, GitHubRepository } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { CircleDotIcon, GitForkIcon, GlobeIcon, LockIcon, StarIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { formatRelativeTimeLabel } from "~/timestampFormat";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { Badge } from "../ui/badge";
import { Avatar } from "./GitHubAccounts";
import { type ListedRepository, shortName } from "./GitHubPage.logic";

const MONTH_MS = 30 * 86_400_000;

/** "3h ago" for what is recent, and a date for the rest, where "412d ago" would say little. */
function changedLabel(iso: string): string {
  return Date.now() - Date.parse(iso) < MONTH_MS
    ? formatRelativeTimeLabel(iso)
    : new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function LanguageDot({ color }: { readonly color: string | null }) {
  return (
    <span
      aria-hidden
      className="size-2.5 shrink-0 rounded-full bg-muted-foreground"
      style={color === null ? undefined : { background: color }}
    />
  );
}

/** The repository's own picture, or a wash of its language's colour while it has none. */
export function RepositoryCover({
  repository,
  picture = true,
}: {
  readonly repository: GitHubRepository;
  readonly picture?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  if (picture && repository.image !== null && !failed) {
    return (
      <img
        src={repository.image}
        alt=""
        loading="lazy"
        draggable={false}
        className="size-full object-cover"
        onError={() => setFailed(true)}
      />
    );
  }
  const color = repository.language?.color ?? "var(--primary)";
  return (
    <span
      aria-hidden
      className="relative flex size-full items-end overflow-hidden px-4"
      style={{
        background: `linear-gradient(120deg, color-mix(in srgb, ${color} 38%, var(--card)), color-mix(in srgb, ${color} 8%, var(--card)))`,
      }}
    >
      <span className="translate-y-1/4 truncate text-5xl font-bold tracking-tight text-foreground/10 select-none">
        {shortName(repository)}
      </span>
    </span>
  );
}

export function RepositoryMarks({ repository }: { readonly repository: GitHubRepository }) {
  const gt = useGT();
  return (
    <>
      {repository.isPrivate ? (
        <Badge size="sm" variant="warning">
          <LockIcon aria-hidden />
          {gt("Private", { $context: "a repository only some people can see" })}
        </Badge>
      ) : (
        <Badge size="sm" variant="success">
          {gt("Public", { $context: "a repository everyone can see" })}
        </Badge>
      )}
      {repository.isFork ? (
        <Badge size="sm" variant="secondary">
          {gt("Fork", { $context: "a copy of someone else's repository" })}
        </Badge>
      ) : null}
      {repository.isArchived ? (
        <Badge size="sm" variant="secondary">
          {gt("Archived", { $context: "a repository that is read-only" })}
        </Badge>
      ) : null}
    </>
  );
}

function Count({
  icon,
  value,
  label,
}: {
  readonly icon: ReactNode;
  readonly value: number;
  readonly label: string;
}) {
  if (value === 0) return null;
  return (
    <span className="flex items-center gap-1 tabular-nums [&_svg]:size-3.5">
      {icon}
      {new Intl.NumberFormat(undefined, { notation: "compact" }).format(value)}
      <span className="sr-only">{label}</span>
    </span>
  );
}

const focusCard = (node: HTMLButtonElement | null) => node?.focus();

export function RepositoryCard({
  listed: { repository, logins },
  accounts,
  wasOpen,
  onOpen,
}: {
  readonly listed: ListedRepository;
  /** Whose pictures to show, when the list holds more than one account. */
  readonly accounts: readonly GitHubAccount[];
  /** Coming back from it returns to its place in the list. */
  readonly wasOpen: boolean;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const { language } = repository;
  return (
    <li data-glide={repository.nameWithOwner} className="min-w-0">
      <button
        ref={wasOpen ? focusCard : undefined}
        type="button"
        className="lift group flex h-full w-full cursor-pointer flex-col overflow-hidden rounded-xl border bg-card text-start text-card-foreground outline-none hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={onOpen}
      >
        <span className="block h-20 w-full shrink-0 overflow-hidden border-b">
          <span className="block size-full transition-[scale] duration-500 ease-settle group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100">
            <RepositoryCover repository={repository} />
          </span>
        </span>
        <span className="flex w-full flex-1 flex-col gap-2 p-3.5">
          <span className="flex w-full items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">
              {shortName(repository)}
            </span>
            <RepositoryMarks repository={repository} />
          </span>
          <span className="line-clamp-2 min-h-8 text-xs text-muted-foreground wrap-anywhere">
            {repository.description ?? gt("No description.")}
          </span>
          <span className="mt-auto flex w-full flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-muted-foreground">
            {language === null ? null : (
              <span className="flex items-center gap-1.5">
                <LanguageDot color={language.color} />
                {language.name}
              </span>
            )}
            <Count icon={<StarIcon aria-hidden />} value={repository.stars} label={gt("Stars")} />
            <Count
              icon={<GitForkIcon aria-hidden />}
              value={repository.forks}
              label={gt("Forks")}
            />
            <Count
              icon={<CircleDotIcon aria-hidden />}
              value={repository.openIssues}
              label={gt("Open issues")}
            />
            <Count
              icon={<PullRequestGlyph.pullRequest aria-hidden />}
              value={repository.openPullRequests}
              label={gt("Pull requests")}
            />
            {repository.homepage === null ? null : (
              <span className="flex items-center gap-1">
                <GlobeIcon aria-hidden className="size-3.5" />
                {gt("Website")}
              </span>
            )}
          </span>
          <span className="flex w-full items-center gap-2 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 truncate">
              {repository.pushedAt === null
                ? gt("Nothing in it yet")
                : gt("Changed {when}", { when: changedLabel(repository.pushedAt) })}
            </span>
            {accounts.length < 2
              ? null
              : accounts
                  .filter(({ login }) => logins.includes(login))
                  .map(({ login, avatarUrl }) => (
                    <span key={login}>
                      <Avatar url={avatarUrl} name={login} className="size-5" />
                      <span className="sr-only">{login}</span>
                    </span>
                  ))}
          </span>
        </span>
      </button>
    </li>
  );
}
