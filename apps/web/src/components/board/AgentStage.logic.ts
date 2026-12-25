import { helperLeadKey } from "../agents/HelperBots.logic";
import type { BoardColumn } from "./AgentBoard.logic";

/** Pixels on the stage floor before the camera scales it. */
export const ZONE_SIZE = 340;
const ZONE_GAP = 32;
export const FLOOR_SIZE = ZONE_SIZE * 2 + ZONE_GAP;
export const ZONE_LIMIT = 6;
const ACROSS = 3;

const FAR = ZONE_SIZE + ZONE_GAP;

/** What needs a person stands nearest the viewer. */
export const ZONE_ORIGIN: Record<BoardColumn, { readonly x: number; readonly y: number }> = {
  working: { x: 0, y: 0 },
  done: { x: FAR, y: 0 },
  needsYou: { x: 0, y: FAR },
  review: { x: FAR, y: FAR },
};

export type StageThread = Parameters<typeof helperLeadKey>[0];

export interface StagePlace<T> {
  readonly key: string;
  readonly thread: T;
  readonly column: BoardColumn;
  readonly x: number;
  readonly y: number;
}

/**
 * Where each chat's robot stands. Sorted by key, so one that changes zone keeps its element and
 * walks there instead of being drawn again.
 */
export function placeOnStage<T extends StageThread>(
  columns: Readonly<Record<BoardColumn, readonly T[]>>,
): readonly StagePlace<T>[] {
  const places: StagePlace<T>[] = [];
  for (const column of Object.keys(ZONE_ORIGIN) as BoardColumn[]) {
    const shown = columns[column].slice(0, ZONE_LIMIT);
    for (const [index, thread] of shown.entries()) {
      const row = Math.floor(index / ACROSS);
      const inRow = Math.min(ACROSS, shown.length - row * ACROSS);
      places.push({
        key: helperLeadKey(thread),
        thread,
        column,
        x: ZONE_ORIGIN[column].x + (ZONE_SIZE * ((index % ACROSS) + 0.5)) / inRow,
        // The middle stays free for the zone's name.
        y: ZONE_ORIGIN[column].y + ZONE_SIZE * (row === 0 ? 0.2 : 0.8),
      });
    }
  }
  return places.sort((left, right) => left.key.localeCompare(right.key));
}
