import type { EnvironmentId, GitHubAccount, GitHubAccountList } from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ExternalLinkIcon, FolderGit2Icon, RefreshCwIcon } from "lucide-react";
import { useRef, useState } from "react";

import { isElectron } from "~/env";
import { useGlide } from "~/lib/glide";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { sourceControlEnvironment } from "~/state/sourceControl";
import { Button } from "../ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset } from "../ui/sidebar";
import { Skeleton } from "../ui/skeleton";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { AccountPicker, AddAccountButton } from "./GitHubAccounts";
import {
  arrangeRepositories,
  listRepositories,
  type RepositoryKind,
  type RepositoryOrder,
} from "./GitHubPage.logic";
import { useGitHubFailure } from "./gitHubFailure";
import { RepositoryCard } from "./RepositoryCard";
import { type RepositoryTab, RepositoryView } from "./RepositoryView";

export interface GitHubSearch {
  readonly account?: string;
  readonly repo?: string;
  readonly tab?: RepositoryTab;
}

const PAGE_LENGTH = 24;

interface ListView {
  readonly search: string;
  readonly kind: RepositoryKind;
  readonly order: RepositoryOrder;
  readonly limit: number;
}

function RepositoryList({
  accounts,
  login,
  view,
  onView,
  lastOpened,
  onOpen,
}: {
  readonly accounts: readonly GitHubAccount[];
  readonly login: string | null;
  readonly view: ListView;
  readonly onView: (view: ListView) => void;
  readonly lastOpened: string | null;
  readonly onOpen: (repository: string) => void;
}) {
  const gt = useGT();
  const { search, kind, order, limit } = view;
  const grid = useRef<HTMLUListElement>(null);
  useGlide(grid);
  const kinds: Record<RepositoryKind, string> = {
    all: gt("Every kind", { $context: "no filter on the list of repositories" }),
    public: gt("Public only"),
    private: gt("Private only"),
    forks: gt("Forks only"),
    archived: gt("Archived only"),
  };
  const orders: Record<RepositoryOrder, string> = {
    recent: gt("Latest changed first"),
    stars: gt("Most stars first"),
    name: gt("By name"),
  };
  const found = arrangeRepositories(listRepositories(accounts, login), { search, kind, order });
  const unlisted = accounts
    .filter((account) => login === null || account.login === login)
    .reduce(
      (sum, account) => sum + Math.max(0, account.totalRepositories - account.repositories.length),
      0,
    );

  return (
    <section aria-label={gt("Repositories")} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-48 flex-1">
          <Input
            type="search"
            aria-label={gt("Search repositories")}
            placeholder={gt("Search by name, words or language")}
            value={search}
            onChange={(event) => onView({ ...view, search: event.currentTarget.value })}
          />
        </div>
        <div className="w-40">
          <Select
            value={kind}
            onValueChange={(value) => onView({ ...view, kind: value as RepositoryKind })}
          >
            <SelectTrigger aria-label={gt("Which repositories to show")}>
              <SelectValue>{(value: RepositoryKind) => kinds[value]}</SelectValue>
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false}>
              {Object.entries(kinds).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        <div className="w-48">
          <Select
            value={order}
            onValueChange={(value) => onView({ ...view, order: value as RepositoryOrder })}
          >
            <SelectTrigger aria-label={gt("Order of the repositories")}>
              <SelectValue>{(value: RepositoryOrder) => orders[value]}</SelectValue>
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false}>
              {Object.entries(orders).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      </div>
      {found.length === 0 ? (
        <p role="status" className="py-12 text-center text-sm text-muted-foreground">
          {gt("No repository matches.")}
        </p>
      ) : (
        <ul ref={grid} className="stagger-in grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {found.slice(0, limit).map((listed) => (
            <RepositoryCard
              key={listed.repository.nameWithOwner}
              listed={listed}
              accounts={login === null ? accounts : []}
              wasOpen={listed.repository.nameWithOwner === lastOpened}
              onOpen={() => onOpen(listed.repository.nameWithOwner)}
            />
          ))}
        </ul>
      )}
      {found.length > limit ? (
        <Button
          variant="outline"
          className="self-center"
          onClick={() => onView({ ...view, limit: limit + PAGE_LENGTH })}
        >
          {gt("Show more ({count} left)", { count: found.length - limit })}
        </Button>
      ) : unlisted > 0 ? (
        <p className="text-center text-xs text-muted-foreground">
          {gt("{count} older repositories are only on GitHub.", { count: unlisted })}
        </p>
      ) : null}
    </section>
  );
}

function NoAccounts({
  environmentId,
  list,
  onAdded,
}: {
  readonly environmentId: EnvironmentId;
  readonly list: GitHubAccountList;
  readonly onAdded: (login: string | null) => void;
}) {
  const gt = useGT();
  return (
    <Empty>
      <EmptyMedia variant="icon">
        <FolderGit2Icon />
      </EmptyMedia>
      <EmptyHeader>
        <EmptyTitle>{gt("See all your GitHub work here")}</EmptyTitle>
        <EmptyDescription>
          {list.canSignIn
            ? gt("Add one or more accounts. Their repositories appear together, and one by one.")
            : gt("Install GitHub's command line (gh) on this computer, then come back here.")}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        {list.canSignIn ? (
          <AddAccountButton environmentId={environmentId} canSignIn onAdded={onAdded} />
        ) : (
          <Button
            render={<a href="https://cli.github.com" target="_blank" rel="noreferrer noopener" />}
          >
            {gt("Get it from GitHub")}
            <ExternalLinkIcon aria-hidden />
          </Button>
        )}
      </EmptyContent>
    </Empty>
  );
}

function Library({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const failure = useGitHubFailure();
  const navigate = useNavigate();
  const search = useSearch({ from: "/_chat/github" });
  const query = useEnvironmentQuery(
    sourceControlEnvironment.gitHubAccounts({ environmentId, input: {} }),
  );
  const { data } = query;
  // Kept here so that opening a repository and coming back finds the list as it was.
  const [view, setView] = useState<ListView>({
    search: "",
    kind: "all",
    order: "recent",
    limit: PAGE_LENGTH,
  });
  const [lastOpened, setLastOpened] = useState<string | null>(null);
  const go = (next: GitHubSearch) => void navigate({ to: "/github", search: next });

  if (data === null) {
    return query.failure === null ? (
      <div role="status" aria-label={gt("Loading repositories")} className="flex flex-col gap-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} shape="card" className="h-15" />
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Skeleton key={index} shape="card" className="h-52" />
          ))}
        </div>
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
    );
  }

  const added = (login: string | null) => {
    query.refresh();
    go(login === null ? {} : { account: login });
  };
  if (data.accounts.length === 0) {
    return <NoAccounts environmentId={environmentId} list={data} onAdded={added} />;
  }

  const account = data.accounts.some(({ login }) => login === search.account)
    ? (search.account ?? null)
    : null;
  const withAccount = account === null ? {} : { account };
  const listed = listRepositories(data.accounts, account);
  if (search.repo !== undefined) {
    const { repo } = search;
    const known = listed.find(({ repository }) => repository.nameWithOwner === repo);
    const reader = known?.logins[0] ?? account ?? data.accounts[0]!.login;
    return (
      <RepositoryView
        key={repo}
        source={{ environmentId, login: reader, repository: repo }}
        known={known?.repository ?? null}
        tab={search.tab ?? "overview"}
        onTab={(tab) =>
          void navigate({
            to: "/github",
            search: { ...withAccount, repo, ...(tab === "overview" ? {} : { tab }) },
            replace: true,
          })
        }
        onBack={() => go(withAccount)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">
          {gt("Everything you can open on GitHub, together or one account at a time.")}
        </p>
        <Button size="sm" variant="ghost" disabled={query.isPending} onClick={query.refresh}>
          <RefreshCwIcon aria-hidden />
          {query.isPending ? gt("Refreshing…") : gt("Refresh")}
        </Button>
        <AddAccountButton
          environmentId={environmentId}
          canSignIn={data.canSignIn}
          onAdded={added}
        />
      </div>
      <AccountPicker
        environmentId={environmentId}
        accounts={data.accounts}
        total={listRepositories(data.accounts, null).length}
        selected={account}
        onSelect={(login) => {
          setLastOpened(null);
          setView({ ...view, limit: PAGE_LENGTH });
          go(login === null ? {} : { account: login });
        }}
        onChanged={query.refresh}
      />
      <RepositoryList
        key={account}
        accounts={data.accounts}
        login={account}
        view={view}
        onView={setView}
        lastOpened={lastOpened}
        onOpen={(repo) => {
          setLastOpened(repo);
          go({ ...withAccount, repo });
        }}
      />
    </div>
  );
}

/** Every repository of every GitHub account signed in on this computer. */
export function GitHubPage() {
  const gt = useGT();
  const environmentId = usePrimaryEnvironmentId();
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={gt("GitHub breadcrumb")}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">GitHub</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto w-full max-w-6xl px-6 pt-4 pb-12">
            {environmentId === null ? (
              <p className="py-6 text-sm text-muted-foreground">
                {gt("Connect to a computer to see its GitHub accounts.")}
              </p>
            ) : (
              <Library key={environmentId} environmentId={environmentId} />
            )}
          </div>
        </ScrollArea>
      </div>
    </SidebarInset>
  );
}
