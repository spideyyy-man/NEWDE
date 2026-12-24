import { describe, expect, it } from "vite-plus/test";

import { buildPrompt, isProjectStartedHere } from "./BuildPage.logic";

describe("guided build", () => {
  it("gives the agent the idea and the guidance for its kind", () => {
    const prompt = buildPrompt({ kind: "3d", idea: "  A walk through my school \n" });
    expect(prompt).toContain("\n\nA walk through my school\n\nThis is a 3D experience");
    expect(prompt).not.toContain("This is a website");
  });

  it("knows projects the app created from folders someone added", () => {
    const root = "C:\\Users\\me\\.ah777\\projects";
    expect(isProjectStartedHere("C:\\Users\\me\\.ah777\\projects\\school", root)).toBe(true);
    expect(isProjectStartedHere("C:/Users/me/.ah777/projects/school", `${root}\\`)).toBe(true);
    expect(isProjectStartedHere("C:\\Users\\me\\.ah777\\projects-old\\school", root)).toBe(false);
    expect(isProjectStartedHere(root, root)).toBe(false);
    expect(isProjectStartedHere("D:\\work\\shop", root)).toBe(false);
    expect(isProjectStartedHere("D:\\work\\shop", undefined)).toBe(false);
  });
});
