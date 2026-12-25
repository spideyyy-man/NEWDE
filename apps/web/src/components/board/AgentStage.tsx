import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useGT, useMessages } from "gt-react";
import { MinusIcon, PlusIcon, RotateCcwIcon, RotateCwIcon } from "lucide-react";
import { type CSSProperties, type PointerEvent, type ReactNode, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { observeResize } from "~/lib/observeResize";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { AgentTaskCard, helperHue } from "../agents/HelperBots";
import { resolveThreadStatusPill } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import type { BoardColumn } from "./AgentBoard.logic";
import {
  FLOOR_SIZE,
  placeOnStage,
  type StagePlace,
  ZONE_LIMIT,
  ZONE_ORIGIN,
  ZONE_SIZE,
} from "./AgentStage.logic";

const TILT = 56;
const START_SPIN = -32;
const TURN = 45;
const DRAG_THRESHOLD = 4;
const HELPERS_SHOWN = 4;

/** Undoes the camera, so a label always faces the viewer. */
const FACE_VIEWER = `rotateZ(calc(var(--stage-spin) * -1)) rotateX(-${TILT}deg)`;

const ZONE_MARK: Record<BoardColumn, string> = {
  needsYou: "border-warning/40 bg-warning/8 text-warning",
  working: "border-info/40 bg-info/8 text-info",
  review: "border-primary/40 bg-primary/8 text-primary",
  done: "border-success/40 bg-success/8 text-success",
};

const LABEL_DOT: Record<BoardColumn, string> = {
  needsYou: "bg-warning",
  working: "bg-info",
  review: "bg-primary",
  done: "bg-success",
};

const shade = (hue: number, lightness: number) => `hsl(${hue} 42% ${lightness}%)`;

/** A box standing on the floor. Its own middle is the origin; `front` is drawn on the near side. */
function Box({
  size,
  height,
  lift,
  hue,
  front,
}: {
  readonly size: number;
  readonly height: number;
  readonly lift: number;
  readonly hue: number;
  readonly front?: ReactNode;
}) {
  return (
    <div className="absolute transform-3d" style={{ transform: `translateZ(${lift}px)` }}>
      {[0, 1, 2, 3].map((side) => (
        <div
          key={side}
          className="absolute flex origin-bottom items-center justify-center rounded-xs backface-hidden"
          style={{
            left: -size / 2,
            top: -height,
            width: size,
            height,
            background: shade(hue, side === 0 ? 54 : side === 2 ? 38 : 45),
            transform: `rotateZ(${side * 90}deg) translateY(${size / 2}px) rotateX(-90deg)`,
          }}
        >
          {side === 0 ? front : null}
        </div>
      ))}
      <div
        className="absolute rounded-xs"
        style={{
          left: -size / 2,
          top: -size / 2,
          width: size,
          height: size,
          background: shade(hue, 66),
          transform: `translateZ(${height}px)`,
        }}
      />
    </div>
  );
}

function Face({ asleep }: { readonly asleep: boolean }) {
  return (
    <span className="flex h-3/5 w-4/5 items-center justify-center gap-1.5 rounded-xs bg-black/75">
      <span className={cn("w-1.5 rounded-full bg-white", asleep ? "h-0.5" : "h-1.5")} />
      <span className={cn("w-1.5 rounded-full bg-white", asleep ? "h-0.5" : "h-1.5")} />
    </span>
  );
}

function Robot({
  hue,
  asleep,
  busy,
}: {
  readonly hue: number;
  readonly asleep: boolean;
  readonly busy: boolean;
}) {
  return (
    <>
      <span className="absolute size-14 -translate-1/2 rounded-full bg-black/15 blur-xs" />
      <div
        ref={busy ? observeVisibleAnimation : undefined}
        className={cn("absolute transform-3d", busy && "stage-hop")}
      >
        <Box size={30} height={24} lift={6} hue={hue} />
        <Box size={36} height={28} lift={33} hue={hue} front={<Face asleep={asleep} />} />
        <span
          className="absolute flex w-2 origin-bottom flex-col items-center"
          style={{ left: -4, top: -14, height: 14, transform: "translateZ(61px) rotateX(-90deg)" }}
        >
          <span className="size-2 rounded-full" style={{ background: shade(hue, 60) }} />
          <span className="w-0.5 flex-1" style={{ background: shade(hue, 42) }} />
        </span>
      </div>
    </>
  );
}

function useStatus() {
  const gt = useGT();
  const m = useMessages();
  return (thread: EnvironmentThreadShell) => {
    const pill = resolveThreadStatusPill({ thread });
    return pill ? m(pill.label) : gt("Working", { $context: "a helper agent that is running" });
  };
}

/** Helpers walk around the chat they work for, and stop while one is pointed at. */
function Helpers({ helpers }: { readonly helpers: ReadonlyArray<EnvironmentThreadShell> }) {
  const gt = useGT();
  const status = useStatus();
  if (helpers.length === 0) return null;
  const shown = helpers.slice(0, HELPERS_SHOWN);
  return (
    <div ref={observeVisibleAnimation} className="stage-orbit absolute transform-3d">
      {shown.map((helper, index) => (
        <Popover key={helper.id}>
          <PopoverTrigger
            openOnHover
            delay={60}
            nativeButton={false}
            render={
              <div
                aria-label={gt("{task}: {status}", {
                  task: helper.title,
                  status: status(helper),
                })}
                className="absolute cursor-pointer outline-none transform-3d group/helper"
                style={{
                  transform: `rotateZ(${(index * 360) / shown.length}deg) translateX(62px) scale3d(0.5, 0.5, 0.5)`,
                }}
              />
            }
          >
            <Robot hue={helperHue(helper.id)} asleep={false} busy />
          </PopoverTrigger>
          <PopoverPopup side="bottom" width="sm">
            <AgentTaskCard thread={helper} status={status(helper)} />
          </PopoverPopup>
        </Popover>
      ))}
    </div>
  );
}

function StageRobot({
  place,
  helpers,
  columnTitle,
}: {
  readonly place: StagePlace<EnvironmentThreadShell>;
  readonly helpers: ReadonlyArray<EnvironmentThreadShell>;
  readonly columnTitle: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const { thread, column } = place;
  const hue = helperHue(thread.id);
  const pill = resolveThreadStatusPill({ thread });
  const status = pill ? m(pill.label) : columnTitle;
  return (
    <li
      className="stage-walk absolute top-0 left-0 transform-3d"
      style={{ transform: `translate3d(${place.x}px, ${place.y}px, 0)` }}
    >
      <Popover>
        <PopoverTrigger
          openOnHover
          delay={100}
          nativeButton={false}
          render={
            <div
              aria-label={gt("{task}: {status}", { task: thread.title, status })}
              className="group absolute cursor-pointer outline-none transform-3d"
            />
          }
        >
          <div
            className="stage-turn absolute transform-3d"
            // Turned a little away from the viewer, each its own way, so a side stays in sight.
            style={{ transform: `rotateZ(calc(var(--stage-spin) * -1 + ${(hue % 50) - 25}deg))` }}
          >
            <Robot hue={hue} asleep={column === "done"} busy={column === "working"} />
          </div>
          <div
            className="stage-turn absolute transform-3d"
            style={{ transform: `translateZ(84px) ${FACE_VIEWER}` }}
          >
            <span className="absolute bottom-0 flex w-32 -translate-x-1/2 items-center gap-1.5 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm transition-colors duration-150 group-hover:border-foreground/40 group-focus-visible:border-ring group-focus-visible:bg-accent">
              <span className={cn("size-1.5 shrink-0 rounded-full", LABEL_DOT[column])} />
              <span className="truncate">{thread.title}</span>
            </span>
          </div>
        </PopoverTrigger>
        <PopoverPopup side="bottom" width="sm">
          <AgentTaskCard
            thread={thread}
            status={status}
            note={
              helpers.length > 0
                ? gt("{count, plural, one {{count} helper} other {{count} helpers}} working", {
                    count: helpers.length,
                  })
                : null
            }
          />
        </PopoverPopup>
      </Popover>
      <Helpers helpers={helpers} />
    </li>
  );
}

/** The agent board as a room to look around in: a robot for each chat, its helpers circling it. */
export function AgentStage({
  columns,
  zones,
  helpersOf,
}: {
  readonly columns: Readonly<Record<BoardColumn, ReadonlyArray<EnvironmentThreadShell>>>;
  readonly zones: ReadonlyArray<{ readonly column: BoardColumn; readonly title: string }>;
  readonly helpersOf: (thread: EnvironmentThreadShell) => ReadonlyArray<EnvironmentThreadShell>;
}) {
  const gt = useGT();
  const [spin, setSpin] = useState(START_SPIN);
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(1);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ readonly x: number; readonly spin: number; moved: boolean } | null>(null);

  const observeStage = (stage: HTMLDivElement | null) => {
    if (stage === null) return;
    return observeResize(stage, ([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setFit(Math.max(0.35, Math.min(width / 1120, height / 800)));
    });
  };
  const startDrag = (event: PointerEvent) => {
    if (event.button === 0) drag.current = { x: event.clientX, spin, moved: false };
  };
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (start === null) return;
    const distance = event.clientX - start.x;
    if (!start.moved) {
      if (Math.abs(distance) < DRAG_THRESHOLD) return;
      start.moved = true;
      // Only once it is a drag: capturing at once would take the click away from the robots.
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    }
    setSpin(start.spin - distance * 0.4);
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden motion-safe:animate-stage-in">
      <div
        ref={observeStage}
        data-dragging={dragging || undefined}
        className="stage absolute inset-0 cursor-grab touch-none select-none data-dragging:cursor-grabbing"
        style={{ "--stage-spin": `${spin}deg` } as CSSProperties}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div
          className="stage-turn absolute top-1/2 left-1/2 transform-3d"
          style={{
            width: FLOOR_SIZE,
            height: FLOOR_SIZE,
            transform: `translate(-50%, -52%) scale3d(${fit * zoom}, ${fit * zoom}, ${fit * zoom}) rotateX(${TILT}deg) rotateZ(var(--stage-spin))`,
          }}
        >
          {zones.map(({ column, title }) => {
            const hidden = columns[column].length - ZONE_LIMIT;
            return (
              <div
                key={column}
                className={cn(
                  "absolute flex items-center justify-center rounded-3xl border-2",
                  ZONE_MARK[column],
                )}
                style={{
                  left: ZONE_ORIGIN[column].x,
                  top: ZONE_ORIGIN[column].y,
                  width: ZONE_SIZE,
                  height: ZONE_SIZE,
                }}
              >
                <span
                  className="stage-turn flex flex-col items-center text-center text-3xl font-semibold"
                  style={{ transform: "rotateZ(calc(var(--stage-spin) * -1))" }}
                >
                  {title}
                  <span className="text-xl font-normal tabular-nums">
                    {columns[column].length}
                    {hidden > 0 ? " · " : null}
                    {hidden > 0 ? gt("{count} not shown", { count: hidden }) : null}
                  </span>
                </span>
              </div>
            );
          })}
          <ul className="transform-3d" aria-label={gt("Chats")}>
            {placeOnStage(columns).map((place) => (
              <StageRobot
                key={place.key}
                place={place}
                helpers={helpersOf(place.thread)}
                columnTitle={zones.find(({ column }) => column === place.column)?.title ?? ""}
              />
            ))}
          </ul>
        </div>
      </div>
      <div className="absolute right-4 bottom-4 flex items-center gap-1 rounded-lg border bg-popover p-1 shadow-sm">
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={gt("Turn left")}
          onClick={() => setSpin(spin + TURN)}
        >
          <RotateCwIcon aria-hidden />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={gt("Turn right")}
          onClick={() => setSpin(spin - TURN)}
        >
          <RotateCcwIcon aria-hidden />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={gt("Zoom out")}
          disabled={zoom <= 0.7}
          onClick={() => setZoom(zoom - 0.15)}
        >
          <MinusIcon aria-hidden />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={gt("Zoom in")}
          disabled={zoom >= 1.6}
          onClick={() => setZoom(zoom + 0.15)}
        >
          <PlusIcon aria-hidden />
        </Button>
      </div>
      <p className="pointer-events-none absolute bottom-5 left-5 text-xs text-muted-foreground max-sm:hidden">
        {gt("Drag to look around. Point at a robot to see its task.")}
      </p>
    </div>
  );
}
