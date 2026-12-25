import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { environmentThreadShells } from "../../state/threads";
import { formatRelativeTimeLabel } from "../../timestampFormat";
import { AppRouteModal, AppRouteModalClose } from "../AppRouteModal";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import {
  getProviderStatusKey,
  getProviderSummary,
  PROVIDER_STATUS_STYLES,
} from "../settings/providerStatus";
import { resolveThreadStatusPill } from "../Sidebar.logic";
import { ScrollArea } from "../ui/scroll-area";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { type AgentAccount, collectAgentAccounts, collectDelegations } from "./AgentsPage.logic";

const DELEGATION_GROUP_LIMIT = 30;

function ThreadLink({ thread }: { readonly thread: EnvironmentThreadShell }) {
  return (
    <Link
      to="/$environmentId/$threadId"
      params={{ environmentId: thread.environmentId, threadId: thread.id }}
      className="min-w-0 truncate text-foreground underline-offset-2 hover:underline"
    >
      {thread.title}
    </Link>
  );
}

function ThreadStatus({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const m = useMessages();
  const pill = resolveThreadStatusPill({ thread });
  if (pill === null) return null;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-xs", pill.colorClass)}>
      <span aria-hidden className={cn("size-1.5 rounded-full", pill.dotClass)} />
      {m(pill.label)}
    </span>
  );
}

function AccountRow({
  account,
  showEnvironment,
  now,
}: {
  readonly account: AgentAccount;
  readonly showEnvironment: boolean;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const { provider } = account;
  const summary = getProviderSummary(provider, m);
  const busiest = account.busiestWindow;
  const details = [
    account.liveThreads.length > 0
      ? gt("{count} running", { count: account.liveThreads.length })
      : null,
    busiest
      ? gt("{window} {percent}% used", {
          window: busiest.label,
          percent: Math.round(busiest.usedPercent),
        })
      : null,
    account.lastActiveAt
      ? gt("Last active {time}", { time: formatRelativeTimeLabel(account.lastActiveAt, now, m) })
      : null,
  ].filter((detail) => detail !== null);
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <ProviderInstanceIcon
          driverKind={provider.driver}
          displayName={account.name}
          accentColor={provider.accentColor}
          className="size-5 shrink-0"
        />
        <div className="flex min-w-0 flex-1 basis-40 flex-col">
          <span className="truncate text-sm font-medium">
            {showEnvironment
              ? gt("{account} on {environment}", {
                  account: account.name,
                  environment: account.environmentLabel,
                })
              : account.name}
          </span>
          {provider.auth.email ? (
            <span className="truncate text-xs text-muted-foreground">{provider.auth.email}</span>
          ) : null}
        </div>
        <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span
            aria-hidden
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              PROVIDER_STATUS_STYLES[getProviderStatusKey(provider)].dot,
            )}
          />
          <span className="truncate">{summary.headline}</span>
        </span>
      </div>
      {details.length > 0 ? (
        <p className="text-xs text-muted-foreground">{details.join(" · ")}</p>
      ) : null}
      {account.liveThreads.length > 0 ? (
        <ul className="flex flex-col gap-1 text-sm">
          {account.liveThreads.map((thread) => (
            <li key={thread.id} className="flex min-w-0 items-center gap-2">
              <ThreadStatus thread={thread} />
              <ThreadLink thread={thread} />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function AgentsPage() {
  const gt = useGT();
  const m = useMessages();
  const [now] = useState(() => Date.now());
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const threads = useAtomValue(environmentThreadShells.visibleThreadShellsAtom);
  const accounts = collectAgentAccounts(presentations, threads);
  const delegations = collectDelegations(threads, DELEGATION_GROUP_LIMIT);
  const accountName = (thread: EnvironmentThreadShell) =>
    accounts.find(
      (account) =>
        account.environmentId === thread.environmentId &&
        account.provider.instanceId === thread.providerInstanceId,
    )?.name ?? thread.providerInstanceId;

  return (
    <AppRouteModal label={gt("Agent overview")}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-12 shrink-0 items-center gap-1 border-b ps-5 pe-2">
          <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{gt("Agent overview")}</h1>
          <AppRouteModalClose />
        </header>
        <ScrollArea className="min-h-0 flex-1" observeContent>
          <WorkspacePageContainer width="wide">
            <section aria-labelledby="agents-accounts" className="flex flex-col gap-3">
              <div>
                <h2 id="agents-accounts" className="text-sm font-medium">
                  {gt("Accounts")}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {gt(
                    "Every provider account on your connected environments and the threads each one is running.",
                  )}
                </p>
              </div>
              {accounts.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {gt("No accounts yet. Add one in Settings → Providers.")}
                </p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {accounts.map((account) => (
                    <AccountRow
                      key={account.key}
                      account={account}
                      showEnvironment={presentations.size > 1}
                      now={now}
                    />
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="agents-delegations" className="mt-8 flex flex-col gap-3">
              <div>
                <h2 id="agents-delegations" className="text-sm font-medium">
                  {gt("Delegations")}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {gt("Tasks that agents handed to other agents, with running ones first.")}
                </p>
              </div>
              {delegations.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {gt(
                    "No delegated tasks yet. Agents delegate when you ask them to split up work.",
                  )}
                </p>
              ) : (
                <ul className="stagger-in flex flex-col gap-3">
                  {delegations.map((group) => (
                    <li key={group.key} className="rounded-lg border px-4 py-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium">
                        {group.parent ? (
                          <ThreadLink thread={group.parent} />
                        ) : (
                          <span className="min-w-0 truncate">
                            {group.parentTitle ?? gt("Thread not loaded here")}
                          </span>
                        )}
                        <span className="text-xs font-normal text-muted-foreground">
                          {formatRelativeTimeLabel(group.updatedAt, now, m)}
                        </span>
                      </div>
                      <ul className="mt-2 flex flex-col gap-1.5 border-s ps-3 text-sm">
                        {group.children.map((child) => (
                          <li
                            key={`${child.environmentId}:${child.id}`}
                            className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5"
                          >
                            <ThreadStatus thread={child} />
                            <ThreadLink thread={child} />
                            <span className="text-xs text-muted-foreground">
                              {accountName(child)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </WorkspacePageContainer>
        </ScrollArea>
      </div>
    </AppRouteModal>
  );
}
