import { ProviderDriverKind, type ServerProvider } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  agentNames,
  agentsWithoutFolder,
  collectSharedSkills,
  connectedFolders,
  filterSharedSkills,
} from "./SkillsPage.logic";

const agent = (
  driver: string,
  skills: ReadonlyArray<{ name: string; description?: string; enabled?: boolean }>,
  installed = true,
) =>
  ({
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed,
    skills: skills.map((skill) => ({ enabled: true, path: "", ...skill })),
  }) as unknown as ServerProvider;

const claude = ProviderDriverKind.make("claudeAgent");
const codex = ProviderDriverKind.make("codex");

describe("SkillsPage.logic", () => {
  const skills = collectSharedSkills([
    agent("claudeAgent", [
      { name: "pdf", description: "Fill in forms" },
      { name: "figma:use" },
      { name: "off", enabled: false },
    ]),
    agent("claudeAgent", [{ name: "pdf" }]),
    agent("codex", [{ name: "PDF" }]),
    agent("grok", [{ name: "only-grok" }], false),
  ]);

  it("lists each usable skill once with the connected agents that have it", () => {
    expect(skills).toEqual([
      { name: "figma:use", description: null, plugin: "figma", drivers: [claude] },
      { name: "pdf", description: "Fill in forms", plugin: null, drivers: [claude, codex] },
    ]);
  });

  it("finds skills by name, description or agent", () => {
    const names = (query: string) => filterSharedSkills(skills, query).map((skill) => skill.name);
    expect(names("  ")).toEqual(["figma:use", "pdf"]);
    expect(names("forms PDF")).toEqual(["pdf"]);
    expect(names("codex")).toEqual(["pdf"]);
    expect(names("nothing")).toEqual([]);
  });

  it("names agents once and tells connected agents with and without a folder apart", () => {
    const pi = ProviderDriverKind.make("pi");
    const providers = [agent("claudeAgent", []), agent("muse", []), agent("pi", [], false)];
    const folders = [
      { path: "/home/.claude/skills", drivers: [claude] },
      { path: "/home/.pi/agent/skills", drivers: [pi] },
    ];
    expect(agentNames([codex, claude, claude])).toBe("Claude, Codex");
    expect(connectedFolders(providers, folders)).toEqual(["/home/.claude/skills"]);
    expect(agentsWithoutFolder(providers, folders)).toEqual(["Muse Code"]);
  });
});
