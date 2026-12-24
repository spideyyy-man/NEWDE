const COLUMNS = 5;

/**
 * Places agents in a jittered grid around the centre cell, which holds the logo: the nearest cells
 * fill first, and the small fixed wobble keeps the grid from reading as rows while tiles never touch.
 */
export function constellationLayout(count: number) {
  const rows = Math.max(3, Math.ceil((count + 1) / COLUMNS) | 1);
  const centre = { column: (COLUMNS - 1) / 2, row: (rows - 1) / 2 };
  const cells = Array.from({ length: COLUMNS * rows }, (_, cell) => ({
    column: cell % COLUMNS,
    row: Math.floor(cell / COLUMNS),
  }))
    .filter((cell) => cell.column !== centre.column || cell.row !== centre.row)
    .toSorted(
      (a, b) =>
        Math.hypot(a.column - centre.column, (a.row - centre.row) * 1.4) -
          Math.hypot(b.column - centre.column, (b.row - centre.row) * 1.4) ||
        Math.atan2(a.row - centre.row, a.column - centre.column) -
          Math.atan2(b.row - centre.row, b.column - centre.column),
    );
  const positions = cells.slice(0, count).map((cell, index) => ({
    x: Math.round(((cell.column + 0.5) / COLUMNS + Math.sin(index * 12.9898) * 0.025) * 1000) / 10,
    y: Math.round(((cell.row + 0.5) / rows + (Math.cos(index * 78.233) * 0.1) / rows) * 1000) / 10,
  }));
  return { rows, positions };
}
