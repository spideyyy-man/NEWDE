import { describe, expect, it } from "@effect/vitest";

import { claudeSignInUrl } from "./ClaudeAuth.ts";

describe("claudeSignInUrl", () => {
  it("reads the link out of the CLI's OSC 8 hyperlink", () => {
    const url = "https://claude.ai/oauth/authorize?code=true&client_id=abc&state=xyz";
    expect(claudeSignInUrl(`\u001b]8;;${url}\u0007${url}\u001b]8;;\u0007`)).toBe(url);
    expect(claudeSignInUrl(url)).toBe(url);
  });

  it("ignores lines without a sign-in link", () => {
    expect(claudeSignInUrl("Opening browser to sign in…")).toBeUndefined();
    expect(claudeSignInUrl("Docs: https://code.claude.com/docs/en/setup")).toBeUndefined();
  });
});
