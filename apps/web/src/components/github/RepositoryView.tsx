import type { GitHubRepository, GitHubRepositoryDetail } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  ArrowLeftIcon,
  CheckIcon,
  CircleDotIcon,
  CopyIcon,
  ExternalLinkIcon,
  EyeIcon,
  GitForkIcon,
  GlobeIcon,
  HistoryIcon,
  InfoIcon,
  StarIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { useEnvironmentQuery } from "~/state/query";
import { sourceControlEnvironment } from "~/state/sourceControl";
import ChatMarkdown from "../ChatMarkdown";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { CommitHistory, type RepositoryRef } from "./CommitHistory";
import { Avatar } from "./GitHubAccounts";
import { canShowLive, shortName, withGitHubLinks } from "./GitHubPage.logic";
import { useGitHubFailure } from "./gitHubFailure";
import { LanguageDot, RepositoryCover, RepositoryMarks } from "./RepositoryCard";

export type RepositoryTab = "overview" | "commits";

/** The list may have been scrolled far down when this opened. */
const showTop = (node: HTMLElement | null) => node?.scrollIntoView({ block: "start" });

const compact = (value: number) =>
  new Intl.NumberFormat(undefined, { notation: "compact" }).format(value);

function Stat({
  icon,
  value,
  label,
}: {
  readonly icon: ReactNode;
  /** Null while it loads. */
  readonly value: number | null;
  readonly label: string;
}) {
  return (
    <li className="flex items-center gap-2.5 rounded-xl border bg-card px-3 py-2.5 text-card-foreground">
      <span aria-hidden className="text-muted-foreground [&_svg]:size-4">
        {icon}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-semibold tabular-nums">
          {value === null ? "–" : compact(value)}
        </span>
        <span className="truncate text-xs text-muted-foreground">{label}</span>
      </span>
    </li>
  );
}

function Preview({ repository }: { readonly repository: GitHubRepository }) {
  const gt = useGT();
  const { homepage, image, nameWithOwner } = repository;
  const live = canShowLive(homepage, window.location.origin);
  const [view, setView] = useState<"picture" | "live">(image === null ? "live" : "picture");
  if (image === null && !live) {
    return homepage === null ? null : (
      <Panel title={gt("Preview")}>
        <Button
          size="sm"
          variant="outline"
          render={<a href={homepage} target="_blank" rel="noreferrer noopener" />}
        >
          <GlobeIcon aria-hidden />
          {gt("Open website")}
        </Button>
      </Panel>
    );
  }
  return (
    <Panel
      title={gt("Preview")}
      action={
        image !== null && live ? (
          <ToggleGroup
            aria-label={gt("What to preview")}
            value={[view]}
            onValueChange={([next]) => {
              if (next === "picture" || next === "live") setView(next);
            }}
          >
            <Toggle value="picture">{gt("Picture")}</Toggle>
            <Toggle value="live">{gt("Live website")}</Toggle>
          </ToggleGroup>
        ) : null
      }
    >
      <div
        key={view}
        className="aspect-video overflow-hidden rounded-lg border bg-muted/40 motion-safe:animate-page-in"
      >
        {view === "live" && live ? (
          <iframe
            title={gt("Website of {name}", { name: nameWithOwner })}
            src={homepage}
            loading="lazy"
            referrerPolicy="no-referrer"
            // oxlint-disable-next-line react/iframe-missing-sandbox -- canShowLive keeps it on another origin, where its own storage cannot reach this app.
            sandbox="allow-scripts allow-same-origin allow-forms"
            // Twice the size at half the scale, so the site lays itself out as on a computer.
            style={{ width: "200%", height: "200%", scale: "0.5" }}
            className="origin-top-left bg-white"
          />
        ) : (
          <img src={image ?? undefined} alt="" className="size-full object-contain" />
        )}
      </div>
      {homepage === null ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            variant="outline"
            render={<a href={homepage} target="_blank" rel="noreferrer noopener" />}
          >
            <GlobeIcon aria-hidden />
            {gt("Open website")}
          </Button>
          {view === "live" && live ? (
            <p className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">
              {gt("Empty? Some websites do not allow being shown here. Open it instead.")}
            </p>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

function Panel({
  title,
  action,
  children,
}: {
  readonly title: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Languages({ languages }: { languages: GitHubRepositoryDetail["languages"] }) {
  const gt = useGT();
  return (
    <Panel title={gt("Languages")}>
      <div aria-hidden className="flex h-2 gap-0.5 overflow-hidden rounded-full">
        {languages.map(({ name, color, share }) => (
          <span
            key={name}
            className="origin-left bg-muted-foreground motion-safe:animate-step-in"
            style={{ flexGrow: share, ...(color === null ? {} : { background: color }) }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
        {languages.map(({ name, color, share }) => (
          <li key={name} className="flex items-center gap-1.5">
            <LanguageDot color={color} />
            {name}
            <span className="text-muted-foreground tabular-nums">
              {share < 0.001 ? "<" : null}
              {new Intl.NumberFormat(undefined, {
                style: "percent",
                maximumFractionDigits: 1,
              }).format(Math.max(share, 0.001))}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function About({ detail }: { readonly detail: GitHubRepositoryDetail }) {
  const gt = useGT();
  const { createdAt, license, latestRelease, defaultBranch, contributors, topics } = detail;
  const facts = [
    [
      gt("Created", { $context: "when a repository was made" }),
      new Date(createdAt).toLocaleDateString(undefined, { dateStyle: "medium" }),
    ],
    [gt("Main branch"), defaultBranch],
    [gt("Licence"), license],
  ] as const;
  return (
    <Panel title={gt("About")}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
        {facts.map(([name, value]) =>
          value === null ? null : (
            <div key={name} className="contents">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="text-end wrap-anywhere">{value}</dd>
            </div>
          ),
        )}
        {latestRelease === null ? null : (
          <div className="contents">
            <dt className="text-muted-foreground">{gt("Latest release")}</dt>
            <dd className="text-end wrap-anywhere">
              <a
                href={latestRelease.url}
                target="_blank"
                rel="noreferrer noopener"
                className="text-primary underline-offset-4 hover:underline"
              >
                {latestRelease.name}
              </a>
            </dd>
          </div>
        )}
      </dl>
      {topics.length === 0 ? null : (
        <ul aria-label={gt("Topics")} className="flex flex-wrap gap-1.5">
          {topics.map((topic) => (
            <li key={topic}>
              <Badge variant="secondary">{topic}</Badge>
            </li>
          ))}
        </ul>
      )}
      {contributors.length === 0 ? null : (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs text-muted-foreground">{gt("People")}</h3>
          <ul className="flex flex-wrap gap-2">
            {contributors.map(({ login, avatarUrl }) => (
              <li key={login} className="flex items-center gap-1.5 text-xs">
                <Avatar url={avatarUrl} name={login} className="size-6" />
                {login}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

function Overview({
  repository,
  detail,
}: {
  readonly repository: GitHubRepository;
  readonly detail: GitHubRepositoryDetail;
}) {
  const gt = useGT();
  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <div className="stagger-in flex min-w-0 flex-col gap-4 lg:col-span-2">
        <Preview repository={repository} />
        <Panel title={gt("Read me")}>
          {detail.readme === null ? (
            <p className="text-sm text-muted-foreground">
              {gt("This repository has no introduction yet.")}
            </p>
          ) : (
            <div className="min-w-0 overflow-hidden">
              <ChatMarkdown
                text={withGitHubLinks(detail.readme, repository.nameWithOwner)}
                cwd={undefined}
                headingLevelOffset={2}
              />
            </div>
          )}
        </Panel>
      </div>
      <div className="stagger-in flex min-w-0 flex-col gap-4">
        {detail.languages.length === 0 ? null : <Languages languages={detail.languages} />}
        <About detail={detail} />
      </div>
    </div>
  );
}

/** One repository: what it is, how it looks, and everything that was ever committed to it. */
export function RepositoryView({
  source,
  known,
  tab,
  onTab,
  onBack,
}: {
  readonly source: RepositoryRef;
  /** What the list already had, shown while the rest loads. */
  readonly known: GitHubRepository | null;
  readonly tab: RepositoryTab;
  readonly onTab: (tab: RepositoryTab) => void;
  readonly onBack: () => void;
}) {
  const gt = useGT();
  const failure = useGitHubFailure();
  const { environmentId, login } = source;
  const query = useEnvironmentQuery(
    sourceControlEnvironment.gitHubRepository({
      environmentId,
      input: { login, repository: source.repository },
    }),
  );
  const { copyToClipboard, isCopied } = useCopyToClipboard({ timeout: 1500 });
  const detail = query.data;
  const repository = detail?.repository ?? known;

  return (
    <div ref={showTop} className="flex scroll-mt-4 flex-col gap-5 motion-safe:animate-step-in">
      <Button size="sm" variant="ghost" className="self-start" onClick={onBack}>
        <ArrowLeftIcon aria-hidden />
        {gt("All repositories")}
      </Button>
      {repository === null ? null : (
        <header className="overflow-hidden rounded-2xl border bg-card text-card-foreground">
          <div className="h-24">
            <RepositoryCover repository={repository} picture={false} />
          </div>
          <div className="flex flex-col gap-3 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 text-xl font-semibold wrap-anywhere">
                <span className="font-normal text-muted-foreground">
                  {repository.nameWithOwner.split("/")[0]}/
                </span>
                {shortName(repository)}
              </h2>
              <RepositoryMarks repository={repository} />
            </div>
            <p className="text-sm text-muted-foreground wrap-anywhere">
              {repository.description ?? gt("No description.")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                render={<a href={repository.url} target="_blank" rel="noreferrer noopener" />}
              >
                {gt("Open on GitHub")}
                <ExternalLinkIcon aria-hidden />
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => copyToClipboard(`${repository.url}.git`, undefined)}
              >
                {isCopied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
                {isCopied ? gt("Copied") : gt("Copy link to clone")}
              </Button>
            </div>
          </div>
        </header>
      )}
      {repository === null ? null : (
        <ul className="stagger-in grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat icon={<HistoryIcon />} value={detail?.totalCommits ?? null} label={gt("Commits")} />
          <Stat icon={<StarIcon />} value={repository.stars} label={gt("Stars")} />
          <Stat icon={<GitForkIcon />} value={repository.forks} label={gt("Forks")} />
          <Stat icon={<EyeIcon />} value={detail?.watchers ?? null} label={gt("Watching")} />
          <Stat icon={<CircleDotIcon />} value={repository.openIssues} label={gt("Open issues")} />
          <Stat
            icon={<PullRequestGlyph.pullRequest />}
            value={repository.openPullRequests}
            label={gt("Pull requests")}
          />
        </ul>
      )}
      <ToggleGroup
        aria-label={gt("What to show")}
        value={[tab]}
        onValueChange={([next]) => {
          if (next === "overview" || next === "commits") onTab(next);
        }}
      >
        <Toggle value="overview">
          <InfoIcon aria-hidden />
          {gt("Overview")}
        </Toggle>
        <Toggle value="commits">
          <HistoryIcon aria-hidden />
          {gt("Commit history")}
        </Toggle>
      </ToggleGroup>
      {detail !== null && repository !== null ? (
        <div key={tab} className="motion-safe:animate-step-in">
          {tab === "commits" ? (
            <CommitHistory source={source} detail={detail} />
          ) : (
            <Overview repository={repository} detail={detail} />
          )}
        </div>
      ) : query.failure === null ? (
        <div
          role="status"
          aria-label={gt("Loading repository")}
          className="grid gap-4 lg:grid-cols-3"
        >
          <Skeleton shape="card" className="h-72 lg:col-span-2" />
          <Skeleton shape="card" className="h-48" />
        </div>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="text-sm text-destructive-foreground">
            {failure.read(query.failure)}
          </p>
          <Button size="sm" variant="outline" onClick={query.refresh}>
            {gt("Try again")}
          </Button>
        </div>
      )}
    </div>
  );
}
