import { describe, expect, it } from "vite-plus/test";

import type { BoardColumn } from "./AgentBoard.logic";
import {
  placeOnStage,
  type StageThread,
  ZONE_LIMIT,
  ZONE_ORIGIN,
  ZONE_SIZE,
} from "./AgentStage.logic";

const thread = (id: string) => ({ environmentId: "env", id }) as StageThread;
const board = (threads: Partial<Record<BoardColumn, readonly StageThread[]>>) =>
  placeOnStage({ needsYou: [], working: [], review: [], done: [], ...threads });

describe("placeOnStage", () => {
  it("stands every robot inside its own zone, apart from the others", () => {
    const places = board({ review: ["a", "b", "c", "d", "e"].map(thread) });
    for (const { x, y } of places) {
      expect(x).toBeGreaterThan(ZONE_ORIGIN.review.x);
      expect(x).toBeLessThan(ZONE_ORIGIN.review.x + ZONE_SIZE);
      expect(y).toBeGreaterThan(ZONE_ORIGIN.review.y);
      expect(y).toBeLessThan(ZONE_ORIGIN.review.y + ZONE_SIZE);
    }
    expect(new Set(places.map(({ x, y }) => `${x} ${y}`)).size).toBe(5);
  });

  it("keeps the order when a chat changes zone, so its robot walks there", () => {
    const before = board({ working: [thread("b")], done: [thread("a"), thread("c")] });
    const after = board({ review: [thread("b")], done: [thread("a"), thread("c")] });
    expect(after.map(({ key }) => key)).toEqual(before.map(({ key }) => key));
  });

  it("stops filling a zone at its limit", () => {
    const many = Array.from({ length: ZONE_LIMIT + 3 }, (_, index) => thread(`t${index}`));
    expect(board({ done: many })).toHaveLength(ZONE_LIMIT);
  });
});
