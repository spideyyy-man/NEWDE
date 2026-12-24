import { describe, expect, it } from "vite-plus/test";

import { isScratchProject, isScratchThreadFolder } from "./projects.ts";

describe("isScratchProject", () => {
  it.each([null, undefined])(
    "recognises a loaded scratch project when its environment offers no available root (%s)",
    (scratchWorkspaceRoot) => {
      const project = { workspaceRoot: "/remote/scratch", isScratch: true as const };

      expect(isScratchProject(project, scratchWorkspaceRoot)).toBe(true);
    },
  );
});

describe("isScratchThreadFolder", () => {
  it.each([
    ["/data/scratch/2026-01-01-notes", "/data/scratch", true],
    ["C:\\data\\scratch\\2026-01-01-notes", "C:\\data\\scratch", true],
    ["/data/scratch", "/data/scratch", false],
    ["/data/worktrees/repo/branch", "/data/scratch", false],
    ["/data/scratch/2026-01-01-notes/nested", "/data/scratch", false],
    ["/data/scratch/2026-01-01-notes", undefined, false],
    [null, "/data/scratch", false],
  ])("%s under %s: %s", (worktreePath, root, expected) => {
    expect(isScratchThreadFolder(worktreePath, root)).toBe(expected);
  });
});
