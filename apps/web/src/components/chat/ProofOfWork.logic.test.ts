import { RunId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { collectProofMedia, lastChangedRunId } from "./ProofOfWork.logic";

const run = (id: string) => RunId.make(id);
const file = { path: "a.ts", kind: "modified", additions: 1, deletions: 0 };
type Rows = Parameters<typeof collectProofMedia>[0];
const row = (runId: string, item: Record<string, unknown>) =>
  ({ item: { runId: run(runId), ...item } }) as Rows[number];
const says = (runId: string, text: string) => row(runId, { type: "assistant_message", text });
const collect = (rows: Rows, runId: string) =>
  collectProofMedia(rows, run(runId), {
    threadId: ThreadId.make("thread"),
    workspaceRoot: "/repo",
  }).map((media) => [media.kind, media.resource.path]);

describe("proof of work", () => {
  it("is about the last run that changed files", () => {
    expect(
      lastChangedRunId([
        { runId: run("1"), files: [file] },
        { runId: run("2"), files: [file] },
        { runId: run("3"), files: [] },
      ]),
    ).toBe("2");
    expect(lastChangedRunId([{ runId: run("1"), files: [] }])).toBeNull();
  });

  it("gathers media shown since that run, once each, without web images", () => {
    const rows = [
      says("1", "![before](/shots/before.png)"),
      row("2", { type: "dynamic_tool", viewedImagePath: "/shots/viewed.png" }),
      says("2", "Done"),
      says("3", "![home](/shots/home.png) ![again](/shots/home.png) ![clip](/shots/clip.webm)"),
      says("3", "![badge](https://example.com/badge.png)"),
    ];
    expect(collect(rows, "2")).toEqual([
      ["image", "/shots/viewed.png"],
      ["image", "/shots/home.png"],
      ["video", "/shots/clip.webm"],
    ]);
  });

  it("uses everything loaded when the run itself is paged out", () => {
    expect(collect([says("9", "![home](/shots/home.png)")], "2")).toEqual([
      ["image", "/shots/home.png"],
    ]);
  });
});
