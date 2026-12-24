import { applyEdits, modify, parse as parseJsonc, type ParseError } from "jsonc-parser";

/** `json` keeps apps under `mcpServers`, OpenCode 1 under `mcp`, OpenCode 2 under `mcp.servers`. */
export type AppConfigFormat = "json" | "toml" | "opencode1" | "opencode2";

const JSON_PATHS: Record<Exclude<AppConfigFormat, "toml">, ReadonlyArray<string>> = {
  json: ["mcpServers"],
  opencode1: ["mcp"],
  opencode2: ["mcp", "servers"],
};
const JSON_FORMATTING = { formattingOptions: { insertSpaces: true, tabSize: 2 } };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readJsonEntries(text: string, keys: ReadonlyArray<string>) {
  const errors: ParseError[] = [];
  let value: unknown =
    text.trim() === "" ? {} : parseJsonc(text, errors, { allowTrailingComma: true });
  if (errors.length > 0) return undefined;
  for (const key of keys) {
    if (!isRecord(value)) return undefined;
    value = value[key] ?? {};
  }
  if (!isRecord(value)) return undefined;
  return new Map(
    Object.entries(value).map(([name, entry]) => {
      const plain =
        isRecord(entry) &&
        typeof entry.url === "string" &&
        Object.keys(entry).every((key) => key === "url" || key === "type");
      return [name, plain ? (entry.url as string) : null];
    }),
  );
}

const TOML_SERVER_TABLE =
  /^\s*\[\s*mcp_servers\s*\.\s*(?:"([^"\\]+)"|'([^']+)'|([\w-]+))\s*(\]\s*(?:#.*)?)?/;
// Forms a new `[mcp_servers.name]` table could clash with, or whose names are not on their own line.
const TOML_OTHER_FORMS =
  /^\s*(?:["']?mcp_servers["']?\s*[.=]|\[\s*(?:["']mcp_servers["']|mcp_servers\s*\]))/;
const TOML_PLAIN_URL = /^\s*url\s*=\s*("(?:[^"\\]|\\.)*")\s*$/;

/** The app tables in a TOML file, or undefined when they are written in a form this cannot edit. */
function tomlTables(text: string) {
  // Blanked, because a line inside a multi-line string can look like a table.
  const lines = text
    .replace(/"""[\s\S]*?"""|'''[\s\S]*?'''/g, (quoted) => quoted.replace(/[^\r\n]/g, " "))
    .split(/\r?\n/);
  if (lines.some((line) => TOML_OTHER_FORMS.test(line))) return undefined;
  const headers = lines.flatMap((line, index) => (/^\s*\[/.test(line) ? [index] : []));
  return headers.flatMap((start, position) => {
    const match = TOML_SERVER_TABLE.exec(lines[start]!);
    if (match === null) return [];
    const end = headers[position + 1] ?? lines.length;
    const body = lines.slice(start + 1, end).filter((line) => line.trim() !== "");
    const url = body.length === 1 ? TOML_PLAIN_URL.exec(body[0]!)?.[1] : undefined;
    return [
      {
        name: (match[1] ?? match[2] ?? match[3])!,
        url: match[4] === undefined || url === undefined ? null : tomlString(url),
        start,
        end,
      },
    ];
  });
}

function tomlString(quoted: string): string | null {
  try {
    return JSON.parse(quoted) as string;
  } catch {
    return null;
  }
}

function readTomlEntries(text: string) {
  const tables = tomlTables(text);
  if (tables === undefined) return undefined;
  const entries = new Map<string, string | null>();
  for (const { name, url } of tables) {
    // A second table, such as `[mcp_servers.name.oauth]`, means the app was set up by hand.
    entries.set(name, entries.has(name) ? null : url);
  }
  return entries;
}

/**
 * Every app in an agent's config by name. The value is its address when the entry holds nothing
 * else, and null when it was set up by hand. Undefined means the file cannot be edited safely.
 */
export function readAppEntries(
  text: string,
  format: AppConfigFormat,
): ReadonlyMap<string, string | null> | undefined {
  return format === "toml" ? readTomlEntries(text) : readJsonEntries(text, JSON_PATHS[format]);
}

/** Keeps comments and formatting everywhere else in the file. */
export function withAppEntry(
  text: string,
  format: AppConfigFormat,
  name: string,
  url: string,
): string {
  if (format === "toml") {
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const before = text.trimEnd();
    return `${before}${before === "" ? "" : eol + eol}[mcp_servers.${name}]${eol}url = ${JSON.stringify(url)}${eol}`;
  }
  const source = text.trim() === "" ? "{}\n" : text;
  const entry = format === "json" ? { url } : { type: "remote", url };
  return applyEdits(source, modify(source, [...JSON_PATHS[format], name], entry, JSON_FORMATTING));
}

export function withoutAppEntry(text: string, format: AppConfigFormat, name: string): string {
  if (format === "toml") {
    const table = tomlTables(text)?.find((candidate) => candidate.name === name);
    if (table === undefined) return text;
    const lines = text.split("\n");
    lines.splice(table.start, table.end - table.start);
    return lines.join("\n");
  }
  return applyEdits(text, modify(text, [...JSON_PATHS[format], name], undefined, JSON_FORMATTING));
}
