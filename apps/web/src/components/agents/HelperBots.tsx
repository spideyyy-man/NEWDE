import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";

import { cn } from "~/lib/utils";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { useQuietThreadShells } from "~/state/entities";
import { resolveThreadStatusPill } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { helperLeadKey, helpersByLead } from "./HelperBots.logic";

const SHOWN = 6;

export const helperHue = (id: string) =>
  [...id].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) % 360, 0);

function Bot({ hue }: { readonly hue: number }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 20 20"
      className="size-5"
      style={{ color: `hsl(${hue} 65% 52%)` }}
    >
      <path d="M10 5V2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="10" cy="2" r="1.5" fill="currentColor" />
      <rect x="3" y="5" width="14" height="12" rx="4" fill="currentColor" />
      <circle cx="7.5" cy="10.5" r="1.6" className="fill-background" />
      <circle cx="12.5" cy="10.5" r="1.6" className="fill-background" />
      <path d="M8 14h4" className="stroke-background" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

/** What an agent is doing, with a link to its chat. Shown when its robot is pointed at. */
export function AgentTaskCard({
  thread,
  status,
  note = null,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly status: string;
  readonly note?: string | null;
}) {
  const gt = useGT();
  return (
    <div className="flex flex-col gap-2 text-sm">
      <span className="font-medium wrap-anywhere">{thread.title}</span>
      <span className="text-xs text-muted-foreground wrap-anywhere">
        {status} · {thread.modelSelection.model}
      </span>
      {note === null ? null : <span className="text-xs text-muted-foreground">{note}</span>}
      <Link
        to="/$environmentId/$threadId"
        params={{ environmentId: thread.environmentId, threadId: thread.id }}
        className="rounded-sm text-xs text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {gt("Open this agent's chat")}
      </Link>
    </div>
  );
}

/** One small moving robot per working helper agent. Hover or select it to see its task. */
export function HelperBots({
  helpers,
  className,
}: {
  readonly helpers: ReadonlyArray<EnvironmentThreadShell>;
  readonly className?: string;
}) {
  const gt = useGT();
  const m = useMessages();
  if (helpers.length === 0) return null;
  return (
    <ul aria-label={gt("Helper agents")} className={cn("flex flex-wrap items-center", className)}>
      {helpers.slice(0, SHOWN).map((helper, index) => {
        const pill = resolveThreadStatusPill({ thread: helper });
        const status = pill
          ? m(pill.label)
          : gt("Working", { $context: "a helper agent that is running" });
        return (
          <li key={helper.id}>
            <Popover>
              <PopoverTrigger
                openOnHover
                delay={100}
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={gt("{task}: {status}", { task: helper.title, status })}
                  />
                }
              >
                <span
                  ref={observeVisibleAnimation}
                  className="helper-wander block"
                  // Each starts somewhere else in the loop, so they do not move in step.
                  style={{ animationDelay: `-${index * 0.7}s` }}
                >
                  <Bot hue={helperHue(helper.id)} />
                </span>
              </PopoverTrigger>
              <PopoverPopup side="bottom" align="start" width="sm">
                <AgentTaskCard thread={helper} status={status} />
              </PopoverPopup>
            </Popover>
          </li>
        );
      })}
      {helpers.length > SHOWN ? (
        <li className="ps-1 text-xs text-muted-foreground">+{helpers.length - SHOWN}</li>
      ) : null}
    </ul>
  );
}

/** The helpers of the open chat, shown under its sidebar row. */
export function ThreadHelperBots({ lead }: { readonly lead: EnvironmentThreadShell }) {
  const threads = useQuietThreadShells();
  return (
    <HelperBots className="ps-6" helpers={helpersByLead(threads).get(helperLeadKey(lead)) ?? []} />
  );
}
