import { describe, expect, it } from "vite-plus/test";

import { constellationLayout } from "./AgentConstellation.logic";

// Tiles are 80px wide and about 74px tall in a grid row of 6.5rem (104px).
function overlaps(count: number, width: number) {
  const { rows, positions } = constellationLayout(count);
  const height = rows * 104;
  const px = positions.map(({ x, y }) => ({ x: (x * width) / 100, y: (y * height) / 100 }));
  const clashes = px.flatMap((a, i) =>
    px.slice(i + 1).filter((b) => Math.abs(a.x - b.x) < 84 && Math.abs(a.y - b.y) < 78),
  ).length;
  const onLogo = px.filter(
    (p) => Math.abs(p.x - width / 2) < 82 && Math.abs(p.y - height / 2) < 80,
  ).length;
  return { clashes, onLogo, placed: positions.length };
}

describe("constellationLayout", () => {
  it("places every agent apart from the others and off the centre logo", () => {
    for (const width of [580, 720]) {
      for (let count = 1; count <= 24; count++) {
        expect(overlaps(count, width)).toEqual({ clashes: 0, onLogo: 0, placed: count });
      }
    }
  });

  it("keeps an odd row count so the logo sits in the middle row", () => {
    for (let count = 1; count <= 24; count++) {
      expect(constellationLayout(count).rows % 2).toBe(1);
    }
  });
});
