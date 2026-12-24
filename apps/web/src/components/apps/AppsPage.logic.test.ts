import { isAppAddress, ProviderDriverKind } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { agentsMissing, appLabel, appNameFrom, POPULAR_APPS } from "./AppsPage.logic";

const claude = ProviderDriverKind.make("claudeAgent");
const codex = ProviderDriverKind.make("codex");

describe("AppsPage.logic", () => {
  it("makes a name every agent can store", () => {
    expect(appNameFrom(" My Shop! ")).toBe("my-shop");
    expect(appNameFrom("--x")).toBe("x");
    expect(appNameFrom("日本")).toBeNull();
    expect(appNameFrom("a".repeat(65))).toBeNull();
  });

  it("lists popular apps by addresses that match what agents report back", () => {
    for (const app of POPULAR_APPS) {
      expect(isAppAddress(app.url)).toBe(true);
      expect(new URL(app.url).href).toBe(app.url);
      expect(appNameFrom(app.name)).toBe(app.name);
    }
  });

  it("only takes encrypted addresses, except on this computer", () => {
    expect(isAppAddress("http://localhost:3000/mcp")).toBe(true);
    expect(isAppAddress("http://acme.dev/mcp")).toBe(false);
    expect(isAppAddress("https://me:pass@acme.dev/mcp")).toBe(false);
    expect(isAppAddress("acme.dev")).toBe(false);
  });

  it("finds the agents that still need an app", () => {
    const notion = POPULAR_APPS.find((app) => app.name === "notion")!;
    const connected = { name: "notion", address: notion.url, drivers: [claude] };
    expect(agentsMissing(notion, [claude, codex], [connected])).toEqual([codex]);
    expect(agentsMissing(notion, [claude], [connected])).toEqual([]);
    expect(
      agentsMissing(notion, [claude], [{ ...connected, address: "https://other.dev/mcp" }]),
    ).toEqual([claude]);
    expect(appLabel(connected)).toBe("Notion");
    expect(appLabel({ name: "notion", address: "https://other.dev/mcp" })).toBe("notion");
  });
});
