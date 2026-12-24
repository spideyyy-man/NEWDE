import { assert, describe, it } from "@effect/vitest";

import { readAppEntries, withAppEntry, withoutAppEntry } from "./appConfigFile.ts";

const URL_TEXT = "https://mcp.notion.com/mcp";

describe("appConfigFile", () => {
  it.each(["json", "toml", "opencode1", "opencode2"] as const)(
    "adds an app to an empty %s file and takes it out again",
    (format) => {
      const added = withAppEntry("", format, "notion", URL_TEXT);
      assert.deepStrictEqual([...readAppEntries(added, format)!], [["notion", URL_TEXT]]);
      assert.strictEqual(readAppEntries(withoutAppEntry(added, format, "notion"), format)!.size, 0);
    },
  );

  it("keeps the rest of a JSON file, comments included", () => {
    const text = `{\n  // mine\n  "theme": "dark",\n  "mcpServers": { "old": { "command": "x" } }\n}\n`;
    const added = withAppEntry(text, "json", "notion", URL_TEXT);
    assert.include(added, "// mine");
    assert.deepStrictEqual(
      [...readAppEntries(added, "json")!],
      [
        ["old", null],
        ["notion", URL_TEXT],
      ],
    );
  });

  it("keeps the rest of a TOML file, with its Windows line endings", () => {
    const text = 'model = "x"\r\n\r\n[mcp_servers.old]\r\ncommand = "y"\r\n\r\n[tui]\r\na = 1\r\n';
    const added = withAppEntry(text, "toml", "notion", URL_TEXT);
    assert.isTrue(added.startsWith(text.trimEnd()));
    assert.deepStrictEqual(
      [...readAppEntries(added, "toml")!],
      [
        ["old", null],
        ["notion", URL_TEXT],
      ],
    );
    assert.strictEqual(withoutAppEntry(added, "toml", "notion").trimEnd(), text.trimEnd());
  });

  it("treats an app with a key or options of its own as set up by hand", () => {
    assert.isNull(
      readAppEntries(
        `{"mcpServers":{"a":{"url":"${URL_TEXT}","headers":{"Authorization":"k"}}}}`,
        "json",
      )!.get("a"),
    );
    assert.isNull(
      readAppEntries(
        `[mcp_servers.a]\nurl = "${URL_TEXT}"\n[mcp_servers.a.oauth]\nclientId = "k"\n`,
        "toml",
      )!.get("a"),
    );
  });

  it("does not mistake text inside a multi-line string for an app", () => {
    const text = `notes = """\n[mcp_servers.fake]\nurl = "x"\n"""\n`;
    assert.strictEqual(readAppEntries(text, "toml")!.size, 0);
  });

  it.each([
    ["json", "{ broken"],
    ["json", '{"mcpServers": []}'],
    ["toml", 'mcp_servers = { a = { url = "x" } }'],
    ["toml", '[mcp_servers]\na = { url = "x" }'],
    ["toml", 'mcp_servers.a.url = "x"'],
  ] as const)("refuses a %s file it cannot edit safely: %s", (format, text) => {
    assert.isUndefined(readAppEntries(text, format));
  });
});
