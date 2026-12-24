import type { ProviderInstanceId, ServerProvider } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { cn } from "~/lib/utils";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { T3Wordmark } from "../T3Wordmark";
import { constellationLayout } from "./AgentConstellation.logic";

export type ConstellationAgentState =
  | "ready"
  | "checking"
  | "install"
  | "signIn"
  | "attention"
  | "disabled";

export interface ConstellationAgent {
  readonly provider: ServerProvider;
  readonly name: string;
  readonly state: ConstellationAgentState;
}

function statusDotClass(state: ConstellationAgentState) {
  if (state === "ready") return "bg-success";
  if (state === "disabled" || state === "checking") return "bg-muted-foreground/50";
  return "bg-warning";
}

export function AgentConstellation({
  agents,
  selectedId,
  onSelect,
  onAdd,
}: {
  readonly agents: ReadonlyArray<ConstellationAgent>;
  readonly selectedId: ProviderInstanceId | null;
  readonly onSelect: (instanceId: ProviderInstanceId) => void;
  /** Absent when this connection cannot add agents. */
  readonly onAdd: (() => void) | undefined;
}) {
  const gt = useGT();
  const layout = constellationLayout(agents.length + (onAdd ? 1 : 0));
  const statusLabel = (state: ConstellationAgentState) =>
    state === "ready"
      ? gt("Ready", { $context: "agent status" })
      : state === "checking"
        ? gt("Checking…")
        : state === "disabled"
          ? gt("Off", { $context: "agent status" })
          : state === "attention"
            ? gt("Needs attention")
            : gt("Needs setup");
  const place = (index: number): CSSProperties => {
    const { x, y } = layout.positions[index] ?? { x: 50, y: 50 };
    return {
      "--x": `${x}%`,
      "--y": `${y}%`,
      animationDelay: `${250 + index * 70}ms`,
    } as CSSProperties;
  };
  const tileClass =
    "group flex w-20 flex-col items-center gap-1.5 rounded-xl p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:absolute sm:top-(--y) sm:left-(--x) sm:-translate-1/2 motion-safe:animate-welcome-scatter";

  return (
    <div
      className="relative my-4 flex flex-wrap justify-center gap-3 sm:block sm:h-[calc(var(--rows)*6.5rem)]"
      style={{ "--rows": layout.rows } as CSSProperties}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 hidden size-20 -translate-1/2 items-center justify-center rounded-3xl bg-linear-to-br from-brand-start via-brand-mid to-brand-end shadow-lg sm:flex motion-safe:animate-welcome-pop"
      >
        <T3Wordmark className="h-8 text-white" />
      </div>
      {agents.map((agent, index) => {
        const selected = agent.provider.instanceId === selectedId;
        return (
          <button
            key={agent.provider.instanceId}
            type="button"
            aria-pressed={selected}
            className={tileClass}
            style={place(index)}
            onClick={() => onSelect(agent.provider.instanceId)}
          >
            <span
              className={cn(
                "relative flex size-12 items-center justify-center rounded-2xl border bg-card shadow-sm transition-transform group-hover:scale-105",
                selected ? "border-primary ring-2 ring-primary/40" : "border-border",
              )}
            >
              <ProviderInstanceIcon
                driverKind={agent.provider.driver}
                displayName={agent.name}
                iconClassName="size-6"
              />
              <span
                aria-hidden
                className={cn(
                  "absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-background",
                  statusDotClass(agent.state),
                )}
              />
            </span>
            <span className="max-w-full truncate text-xs text-muted-foreground group-hover:text-foreground">
              {agent.name}
            </span>
            <span className="sr-only">{statusLabel(agent.state)}</span>
          </button>
        );
      })}
      {onAdd ? (
        <button type="button" className={tileClass} style={place(agents.length)} onClick={onAdd}>
          <span className="flex size-12 items-center justify-center rounded-2xl border border-dashed border-border text-muted-foreground transition-transform group-hover:scale-105 group-hover:text-foreground">
            <PlusIcon className="size-5" />
          </span>
          <span className="text-xs text-muted-foreground group-hover:text-foreground">
            {gt("Add account")}
          </span>
        </button>
      ) : null}
    </div>
  );
}
