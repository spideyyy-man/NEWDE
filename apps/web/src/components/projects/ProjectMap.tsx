import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { PROVIDER_DISPLAY_NAMES, type ServerProvider } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import type { CSSProperties } from "react";

import { cn } from "~/lib/utils";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { ProjectFavicon } from "../ProjectFavicon";
import { resolveThreadStatusPill } from "../Sidebar.logic";
import { layoutProjectMap, type MapNode } from "./ProjectsPage.logic";

const place = ({ x, y }: { readonly x: number; readonly y: number }) =>
  ({ "--x": `${x}%`, "--y": `${y}%` }) as CSSProperties;

const TILE =
  "flex min-w-0 items-center gap-2 rounded-xl border bg-card p-2 text-card-foreground md:absolute md:top-(--y) md:left-(--x) md:w-36 md:-translate-1/2";

/** Every chat of a project around it, with the agents each one leads. */
export function ProjectMap({
  project,
  threads,
  providers,
}: {
  readonly project: EnvironmentProject;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly providers: ReadonlyArray<ServerProvider>;
}) {
  const gt = useGT();
  const m = useMessages();
  const { hubs, hidden } = layoutProjectMap(threads);

  if (hubs.length === 0) {
    return (
      <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
        {gt("No agent has worked here yet. Start a team or a chat, and it appears here.")}
      </p>
    );
  }

  const tile = ({ thread, x, y }: MapNode<EnvironmentThreadShell>, helperCount: number | null) => {
    const provider = providers.find((entry) => entry.instanceId === thread.providerInstanceId);
    const account = provider
      ? (provider.displayName ?? PROVIDER_DISPLAY_NAMES[provider.driver] ?? provider.driver)
      : thread.providerInstanceId;
    const pill = resolveThreadStatusPill({ thread });
    return (
      <Link
        to="/$environmentId/$threadId"
        params={{ environmentId: thread.environmentId, threadId: thread.id }}
        style={place({ x, y })}
        className={cn(
          TILE,
          "outline-none transition-colors hover:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          threadRuntimeIsActive(thread.runtime) && "border-info",
        )}
      >
        {provider ? (
          <ProviderInstanceIcon
            driverKind={provider.driver}
            displayName={account}
            accentColor={provider.accentColor}
            className="size-5 shrink-0"
          />
        ) : null}
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-xs font-medium">{thread.title}</span>
          <span className="truncate text-xs text-muted-foreground">
            {helperCount ? gt("Leads the team · {account}", { account }) : account}
          </span>
          {pill ? (
            <span className={cn("truncate text-xs", pill.colorClass)}>{m(pill.label)}</span>
          ) : null}
        </span>
      </Link>
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        className={cn(
          "relative rounded-xl border bg-muted/30 p-3 md:p-0",
          // A chat or two needs far less room than a full team.
          hubs.length < 3 && hubs.every((hub) => hub.helpers.length === 0) ? "md:h-72" : "md:h-136",
        )}
      >
        <svg
          aria-hidden
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 hidden size-full md:block"
        >
          {hubs.map((hub) => (
            <g key={hub.thread.id} fill="none" strokeWidth={1.5}>
              <path
                d={`M50 50L${hub.x} ${hub.y}`}
                vectorEffect="non-scaling-stroke"
                className="stroke-border"
              />
              {hub.helpers.map((node) => (
                <path
                  key={node.thread.id}
                  d={`M${hub.x} ${hub.y}L${node.x} ${node.y}`}
                  vectorEffect="non-scaling-stroke"
                  className={
                    threadRuntimeIsActive(node.thread.runtime) ? "stroke-info" : "stroke-border"
                  }
                />
              ))}
            </g>
          ))}
        </svg>
        <div
          style={place({ x: 50, y: 50 })}
          className="hidden size-16 items-center justify-center rounded-2xl border bg-background shadow-sm md:absolute md:top-(--y) md:left-(--x) md:flex md:-translate-1/2"
        >
          <ProjectFavicon project={project} className="size-8" />
        </div>
        <ul className="flex flex-col gap-2 md:contents">
          {hubs.map((hub) => (
            <li key={hub.thread.id} className="md:contents">
              {tile(hub, hub.helpers.length)}
              {hub.helpers.length > 0 ? (
                <ul className="mt-2 ms-4 flex flex-col gap-2 border-s ps-3 md:contents">
                  {hub.helpers.map((node) => (
                    <li key={node.thread.id} className="md:contents">
                      {tile(node, null)}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
      {hidden > 0 ? (
        <p className="text-xs text-muted-foreground">
          {gt("{count, plural, =1 {1 older chat is} other {{count} older chats are}} not shown.", {
            count: hidden,
          })}
        </p>
      ) : null}
    </div>
  );
}
