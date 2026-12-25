import type {
  EnvironmentId,
  GitHubCommitFile,
  GitHubCommitSummary,
  GitHubRepositoryDetail,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ChevronRightIcon, ExternalLinkIcon, GitBranchIcon, GitCommitIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { useEnvironmentQuery } from "~/state/query";
import { sourceControlEnvironment } from "~/state/sourceControl";
import { formatRelativeTimeLabel } from "~/timestampFormat";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Skeleton } from "../ui/skeleton";
import { Avatar } from "./GitHubAccounts";
import { commitsByDay, readCommitTitle } from "./GitHubPage.logic";
import { useGitHubFailure } from "./gitHubFailure";

export interface RepositoryRef {
  readonly environmentId: EnvironmentId;
  readonly login: string;
  readonly repository: string;
}

function LineCounts({ additions, deletions }: { additions: number; deletions: number }) {
  const gt = useGT();
  return (
    <span className="flex shrink-0 items-center gap-1.5 font-mono text-xs tabular-nums">
      <span className="sr-only">
        {gt("{additions} lines added, {deletions} removed", { additions, deletions })}
      </span>
      <span aria-hidden className="text-success-foreground">
        +{additions}
      </span>
      <span aria-hidden className="text-destructive-foreground">
        −{deletions}
      </span>
    </span>
  );
}

function Patch({ text }: { readonly text: string }) {
  return (
    <pre className="overflow-x-auto border-t bg-background py-1 font-mono text-xs leading-5">
      {text.split("\n").map((line, index) => (
        <span
          // oxlint-disable-next-line react/no-array-index-key -- positions are stable for one patch
          key={index}
          className={cn(
            "block w-max min-w-full px-3",
            line.startsWith("+") && "bg-success/10 text-success-foreground",
            line.startsWith("-") && "bg-destructive/10 text-destructive-foreground",
            line.startsWith("@@") && "text-muted-foreground",
          )}
        >
          {line || " "}
        </span>
      ))}
    </pre>
  );
}

function FileRow({ file }: { readonly file: GitHubCommitFile }) {
  const gt = useGT();
  const status = {
    added: gt("New", { $context: "a file added in a commit" }),
    removed: gt("Deleted", { $context: "a file removed in a commit" }),
    renamed: gt("Moved", { $context: "a file renamed in a commit" }),
    changed: null,
  }[file.status];
  const row = (
    <>
      <span className="min-w-0 flex-1 truncate font-mono text-xs">{file.path}</span>
      {status === null ? null : (
        <Badge
          size="sm"
          variant={
            file.status === "added" ? "success" : file.status === "removed" ? "error" : "info"
          }
        >
          {status}
        </Badge>
      )}
      <LineCounts additions={file.additions} deletions={file.deletions} />
    </>
  );
  if (file.patch === null) {
    return <li className="flex items-center gap-2 py-1.5 ps-8 pe-3">{row}</li>;
  }
  return (
    <li>
      <Collapsible>
        <CollapsibleTrigger className="group flex w-full items-center gap-2 px-3 py-1.5 text-start outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          <ChevronRightIcon
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-panel-open:rotate-90 motion-reduce:transition-none"
          />
          {row}
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <Patch text={file.patch} />
        </CollapsiblePanel>
      </Collapsible>
    </li>
  );
}

function CommitFiles({ source, sha }: { readonly source: RepositoryRef; readonly sha: string }) {
  const gt = useGT();
  const failure = useGitHubFailure();
  const { environmentId, login, repository } = source;
  const query = useEnvironmentQuery(
    sourceControlEnvironment.gitHubCommitFiles({
      environmentId,
      input: { login, repository, sha },
    }),
  );
  if (query.failure !== null) {
    return (
      <p role="alert" className="px-3 py-2 text-xs text-destructive-foreground">
        {failure.read(query.failure)}
      </p>
    );
  }
  if (query.data === null) {
    return (
      <div aria-hidden className="flex flex-col gap-2 p-3">
        <Skeleton className="h-3.5 w-2/3" />
        <Skeleton className="h-3.5 w-1/2" />
      </div>
    );
  }
  if (query.data.length === 0) {
    return (
      <p className="px-3 py-2 text-xs text-muted-foreground">
        {gt("This commit changed no files.")}
      </p>
    );
  }
  return (
    <ul aria-label={gt("Changed files")} className="divide-y">
      {query.data.map((file) => (
        <FileRow key={file.path} file={file} />
      ))}
    </ul>
  );
}

function CommitRow({
  source,
  commit,
}: {
  readonly source: RepositoryRef;
  readonly commit: GitHubCommitSummary;
}) {
  const gt = useGT();
  const { kind, text } = readCommitTitle(commit.title);
  return (
    <li className="overflow-hidden rounded-xl border bg-card text-card-foreground transition-colors duration-200 has-data-panel-open:border-primary/40">
      <Collapsible>
        <CollapsibleTrigger className="group flex w-full items-center gap-3 px-3 py-2.5 text-start outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          <Avatar url={commit.author.avatarUrl} name={commit.author.name} className="size-8" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 items-center gap-2">
              {kind === "added" ? (
                <Badge size="sm" variant="success">
                  {gt("New", { $context: "a commit that adds something" })}
                </Badge>
              ) : kind === "fixed" ? (
                <Badge size="sm" variant="warning">
                  {gt("Fix", { $context: "a commit that repairs something" })}
                </Badge>
              ) : kind === "docs" ? (
                <Badge size="sm" variant="info">
                  {gt("Docs", { $context: "a commit that changes documentation" })}
                </Badge>
              ) : null}
              <span className="truncate text-sm font-medium">{text}</span>
            </span>
            <span className="truncate text-xs text-muted-foreground">
              {commit.author.name} · {formatRelativeTimeLabel(commit.committedAt)}
            </span>
          </span>
          <span className="max-sm:hidden">
            <LineCounts additions={commit.additions} deletions={commit.deletions} />
          </span>
          <ChevronRightIcon
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-panel-open:rotate-90 motion-reduce:transition-none"
          />
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <div className="border-t">
            {commit.body === "" ? null : (
              <p className="px-3 pt-3 text-sm whitespace-pre-wrap text-muted-foreground wrap-anywhere">
                {commit.body}
              </p>
            )}
            <p className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
              <span className="font-mono">{commit.sha.slice(0, 7)}</span>
              <span>
                {new Date(commit.committedAt).toLocaleString(undefined, {
                  dateStyle: "long",
                  timeStyle: "short",
                })}
              </span>
              <Button
                size="xs"
                variant="ghost"
                render={<a href={commit.url} target="_blank" rel="noreferrer noopener" />}
              >
                {gt("Open on GitHub")}
                <ExternalLinkIcon aria-hidden />
              </Button>
            </p>
            <div className="border-t bg-muted/30">
              <CommitFiles source={source} sha={commit.sha} />
            </div>
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </li>
  );
}

interface PageStart {
  readonly after: string | null;
  /** The day the page before ended on, so its heading is not repeated. */
  readonly lastDay: string | null;
}

function CommitPage({
  source,
  branch,
  start,
  onMore,
}: {
  readonly source: RepositoryRef;
  readonly branch: string;
  readonly start: PageStart;
  /** Null once the next page is shown. */
  readonly onMore: ((next: PageStart) => void) | null;
}) {
  const gt = useGT();
  const failure = useGitHubFailure();
  const { environmentId, login, repository } = source;
  const query = useEnvironmentQuery(
    sourceControlEnvironment.gitHubCommits({
      environmentId,
      input: { login, repository, branch, after: start.after },
    }),
  );
  if (query.data === null) {
    if (query.failure !== null) {
      return (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="text-sm text-destructive-foreground">
            {failure.read(query.failure)}
          </p>
          <Button size="sm" variant="outline" onClick={query.refresh}>
            {gt("Try again")}
          </Button>
        </div>
      );
    }
    return (
      <div role="status" aria-label={gt("Loading commits")} className="flex flex-col gap-2">
        {Array.from({ length: start.after === null ? 6 : 2 }, (_, index) => (
          <Skeleton key={index} shape="card" className="h-14" />
        ))}
      </div>
    );
  }
  const { commits, next } = query.data;
  const days = commitsByDay(commits);
  const lastDay = days.at(-1)?.day ?? start.lastDay;
  return (
    <>
      <div className="stagger-in flex flex-col gap-6">
        {days.map(({ day, commits: made }) => (
          <section key={day} className="flex flex-col gap-2">
            {day === start.lastDay ? null : (
              <h3 className="flex items-center gap-2 text-sm font-medium">
                <GitCommitIcon aria-hidden className="size-4 text-primary" />
                {new Date(day).toLocaleDateString(undefined, { dateStyle: "full" })}
                <span className="text-xs font-normal text-muted-foreground">
                  {gt("{count, plural, one {{count} commit} other {{count} commits}}", {
                    count: made.length,
                  })}
                </span>
              </h3>
            )}
            <ul className="ms-2 flex flex-col gap-2 border-s ps-4">
              {made.map((commit) => (
                <CommitRow key={commit.sha} source={source} commit={commit} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {onMore === null ? null : next === null ? (
        <p className="text-center text-xs text-muted-foreground">
          {gt("That is the whole history.")}
        </p>
      ) : (
        <Button
          variant="outline"
          className="self-center"
          onClick={() => onMore({ after: next, lastDay })}
        >
          {gt("Show older commits")}
        </Button>
      )}
    </>
  );
}

const FIRST_PAGE: readonly PageStart[] = [{ after: null, lastDay: null }];

function BranchCommits({ source, branch }: { source: RepositoryRef; branch: string }) {
  const [pages, setPages] = useState(FIRST_PAGE);
  return (
    <div className="flex flex-col gap-6">
      {pages.map((start, index) => (
        <CommitPage
          key={start.after ?? ""}
          source={source}
          branch={branch}
          start={start}
          onMore={index === pages.length - 1 ? (next) => setPages([...pages, next]) : null}
        />
      ))}
    </div>
  );
}

export function CommitHistory({
  source,
  detail,
}: {
  readonly source: RepositoryRef;
  readonly detail: GitHubRepositoryDetail;
}) {
  const gt = useGT();
  const [chosen, setChosen] = useState(detail.defaultBranch);
  if (chosen === null) {
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        {gt("This repository is empty, so there is no history yet.")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-56 max-w-full">
          <Select
            value={chosen}
            onValueChange={(value) => {
              if (typeof value === "string") setChosen(value);
            }}
          >
            <SelectTrigger size="sm" aria-label={gt("Branch")}>
              <GitBranchIcon aria-hidden className="size-3.5" />
              <SelectValue />
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false}>
              {[...new Set([chosen, ...detail.branches])].map((branch) => (
                <SelectItem key={branch} value={branch}>
                  {branch}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        <p className="text-xs text-muted-foreground">
          {gt("Select a commit to see what it changed.")}
        </p>
      </div>
      <BranchCommits key={chosen} source={source} branch={chosen} />
    </div>
  );
}
