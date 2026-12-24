import {
  ClaudeSettings,
  type FoundSkill,
  type ProviderDriverKind,
  SkillInstallError,
  type SkillFindInput,
  type SkillFindResult,
  type SkillInstallInput,
  type SkillInstallResult,
  type SkillListResult,
  SkillName,
  type SkillRemoveInput,
  SourceControlProviderKind,
} from "@t3tools/contracts";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";

import * as ServerSettings from "../serverSettings.ts";
import * as SourceControlRepositoryService from "../sourceControl/SourceControlRepositoryService.ts";
import { antigravityUserSkillDirectories } from "./Drivers/AntigravitySkills.ts";
import { parseSkillFrontmatter, resolveClaudeConfigDirPath } from "./Drivers/ClaudeSkills.ts";
import { deriveProviderInstanceConfigMap } from "./ProviderInstanceRegistryHydration.ts";
import * as ProviderRegistry from "./ProviderRegistry.ts";

/** Written into every copied skill. Only folders that hold it are listed or removed. */
const MARKER_FILE = ".ah777-skill.json";
const SKILL_FILE = "SKILL.md";
const SKIPPED_FOLDERS = new Set([".git", "node_modules"]);
const MAX_DESCRIPTION_LENGTH = 1_024;

const Marker = Schema.fromJsonString(Schema.Struct({ repository: Schema.String }));
const decodeMarker = Schema.decodeUnknownEffect(Marker);
const encodeMarker = Schema.encodeEffect(Marker);
const isSkillName = Schema.is(SkillName);
const decodeClaudeSettings = Schema.decodeUnknownOption(ClaudeSettings);

class SkillLinkError extends Schema.TaggedError<SkillLinkError>()("SkillLinkError", {
  path: Schema.String,
}) {
  override get message(): string {
    return "The skill holds a link, which could point outside the skill.";
  }
}

export class SkillInstaller extends Context.Service<
  SkillInstaller,
  {
    readonly list: Effect.Effect<SkillListResult, SkillInstallError>;
    /** What a repository offers. Nothing is copied into an agent. */
    readonly find: (input: SkillFindInput) => Effect.Effect<SkillFindResult, SkillInstallError>;
    /** Copies skills into every installed agent, leaving any skill of the same name alone. */
    readonly install: (
      input: SkillInstallInput,
    ) => Effect.Effect<SkillInstallResult, SkillInstallError>;
    /** Removes the copies `install` made, and nothing else. */
    readonly remove: (input: SkillRemoveInput) => Effect.Effect<void, SkillInstallError>;
  }
>()("t3/provider/SkillInstaller") {}

interface SkillSource {
  readonly repository: string;
  readonly name: string;
  readonly ref?: string;
  readonly folder: ReadonlyArray<string>;
}

const GITHUB_SOURCE =
  /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/]+)(?:\/(.+))?)?$/i;

function parseSkillSource(text: string): SkillSource | undefined {
  const match = GITHUB_SOURCE.exec(text.replace(/[?#].*$/, "").replace(/\/+$/, ""));
  const [, owner, name, ref, folder = ""] = match ?? [];
  if (owner === undefined || name === undefined || /^\.+$/.test(name)) return undefined;
  let segments: ReadonlyArray<string>;
  try {
    segments = decodeURIComponent(folder).split("/").filter(Boolean);
  } catch {
    return undefined;
  }
  if (segments.some((segment) => segment === "." || segment === ".." || /[\\:]/.test(segment))) {
    return undefined;
  }
  return {
    repository: `https://github.com/${owner}/${name}`,
    name,
    ...(ref === undefined ? {} : { ref }),
    folder: segments.at(-1) === SKILL_FILE ? segments.slice(0, -1) : segments,
  };
}

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const settings = yield* ServerSettings.ServerSettingsService;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const repositories = yield* SourceControlRepositoryService.SourceControlRepositoryService;
  const folderForDriver = (
    driver: ProviderDriverKind,
    config: unknown,
    environment: NodeJS.ProcessEnv,
    home: string,
  ): Effect.Effect<string | undefined> => {
    switch (driver as string) {
      case "claudeAgent":
        return resolveClaudeConfigDirPath(
          Option.getOrElse(decodeClaudeSettings(config ?? {}), () => ({ homePath: "" })),
          environment,
        ).pipe(
          Effect.map((directory) => path.join(directory, "skills")),
          Effect.provideService(Path.Path, path),
        );
      case "pi":
        return Effect.succeed(
          path.join(
            environment.PI_CODING_AGENT_DIR
              ? expandHomePath(environment.PI_CODING_AGENT_DIR, home)
              : path.join(home, ".pi", "agent"),
            "skills",
          ),
        );
      case "antigravity":
        return Effect.succeed(antigravityUserSkillDirectories(path, path.join(home, ".gemini"))[0]);
      // Codex reads this one for every account; its own `$CODEX_HOME/skills` is deprecated.
      case "codex":
        return Effect.succeed(path.join(home, ".agents", "skills"));
      case "opencode":
        return Effect.succeed(path.join(home, ".config", "opencode", "skills"));
      case "cursor":
      case "fx":
      case "grok":
      case "kiro":
        return Effect.succeed(path.join(home, `.${driver}`, "skills"));
      // Muse only takes skills through `muse skills`, and registry agents name no folder.
      default:
        return Effect.undefined;
    }
  };

  const agentFolders = Effect.fn("SkillInstaller.agentFolders")(function* () {
    const configs = deriveProviderInstanceConfigMap(
      yield* settings.getSettings.pipe(
        Effect.mapError((cause) => new SkillInstallError({ reason: "readFailed", cause })),
      ),
    );
    const home = yield* HostProcess.HomeDirectory;
    const hostEnvironment = yield* HostProcess.Environment;
    const byPath = new Map<
      string,
      { path: string; drivers: Set<ProviderDriverKind>; installed: boolean }
    >();
    for (const provider of yield* providers.getProviders) {
      const instance = configs[provider.instanceId];
      const environment = yield* mergeProviderInstanceEnvironment(
        instance?.environment,
        hostEnvironment,
      );
      const folder = yield* folderForDriver(provider.driver, instance?.config, environment, home);
      if (folder === undefined) continue;
      // One agent's folder can be a link to another's.
      const key = yield* fileSystem.realPath(folder).pipe(Effect.orElseSucceed(() => folder));
      const entry = byPath.get(key) ?? { path: folder, drivers: new Set(), installed: false };
      entry.drivers.add(provider.driver);
      entry.installed ||= provider.enabled && provider.installed;
      byPath.set(key, entry);
    }
    return [...byPath.values()].map((entry) => ({ ...entry, drivers: [...entry.drivers] }));
  });

  const readMarker = (skillFolder: string) =>
    fileSystem
      .readFileString(path.join(skillFolder, MARKER_FILE))
      .pipe(Effect.flatMap(decodeMarker), Effect.option);

  const list = Effect.gen(function* () {
    const folders = yield* agentFolders();
    const installed = new Map<string, { repository: string; drivers: Set<ProviderDriverKind> }>();
    for (const folder of folders) {
      const entries = yield* fileSystem.readDirectoryEntries(folder.path).pipe(
        Effect.catchIf(
          (cause) => cause.reason._tag === "NotFound",
          () => Effect.succeed([]),
        ),
        Effect.mapError((cause) => new SkillInstallError({ reason: "readFailed", cause })),
      );
      yield* Effect.forEach(
        entries.filter((entry) => entry.type === "Directory" && isSkillName(entry.name)),
        (entry) =>
          readMarker(path.join(folder.path, entry.name)).pipe(
            Effect.map(
              Option.map(({ repository }) => {
                const skill = installed.get(entry.name) ?? { repository, drivers: new Set() };
                for (const driver of folder.drivers) skill.drivers.add(driver);
                installed.set(entry.name, skill);
              }),
            ),
          ),
        { concurrency: 16, discard: true },
      );
    }
    return {
      folders: folders.map(({ path: folderPath, drivers }) => ({ path: folderPath, drivers })),
      installed: [...installed]
        .map(([name, skill]) => ({ ...skill, name, drivers: [...skill.drivers] }))
        .sort((left, right) => left.name.localeCompare(right.name)),
    };
  }).pipe(Effect.withSpan("SkillInstaller.list"));

  // Links are left out: in a downloaded repository one can point anywhere on this computer.
  const skillFolders: (
    folder: string,
    isRoot: boolean,
  ) => Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError> = Effect.fn(
    "SkillInstaller.skillFolders",
  )(function* (folder: string, isRoot: boolean) {
    const entries = yield* fileSystem.readDirectoryEntries(folder);
    const isSkill = entries.some((entry) => entry.type === "File" && entry.name === SKILL_FILE);
    if (isSkill && !isRoot) return [folder];
    const nested = yield* Effect.forEach(
      entries
        .filter((entry) => entry.type === "Directory" && !SKIPPED_FOLDERS.has(entry.name))
        .sort((left, right) => left.name.localeCompare(right.name)),
      (entry) => skillFolders(path.join(folder, entry.name), false),
    );
    return [...(isSkill ? [folder] : []), ...nested.flat()];
  });

  const download = Effect.fn("SkillInstaller.download")(function* (repository: string) {
    const source = parseSkillSource(repository);
    if (source === undefined) return yield* new SkillInstallError({ reason: "invalidRepository" });
    const temporary = yield* Effect.acquireRelease(
      fileSystem.makeTempDirectory({ prefix: "ah777-skills-" }),
      (directory) =>
        fileSystem.remove(directory, { recursive: true, force: true }).pipe(
          // Windows refuses while a stopped git still holds its files.
          Effect.retry({ schedule: Schedule.spaced("200 millis"), times: 5 }),
          Effect.ignoreCause({ log: true }),
        ),
    ).pipe(Effect.mapError((cause) => new SkillInstallError({ reason: "downloadFailed", cause })));
    const clone = path.join(temporary, "repository");
    yield* repositories
      .cloneRepository(
        {
          provider: SourceControlProviderKind.make("github"),
          remoteUrl: `${source.repository}.git`,
          destinationPath: clone,
        },
        { latestOnly: source.ref === undefined ? {} : { ref: source.ref } },
      )
      .pipe(
        Effect.mapError(
          (cause) =>
            new SkillInstallError({ reason: "downloadFailed", detail: cause.detail, cause }),
        ),
      );

    return yield* Effect.gen(function* () {
      const cloneRoot = yield* fileSystem.realPath(clone);
      const root = yield* fileSystem.realPath(path.join(clone, ...source.folder));
      if (root !== cloneRoot && !root.startsWith(`${cloneRoot}${path.sep}`)) return new Map();
      const found = new Map<string, FoundSkill & { readonly folder: string }>();
      const folders = yield* skillFolders(root, true);
      // The same skill often sits in several agent folders; the one nearest the top wins.
      const depth = (folder: string) => folder.split(path.sep).length;
      for (const folder of folders.toSorted((left, right) => depth(left) - depth(right))) {
        const frontmatter = parseSkillFrontmatter(
          yield* fileSystem.readFileString(path.join(folder, SKILL_FILE)),
        );
        const { name: declared, description } =
          frontmatter.kind === "parsed" ? frontmatter : { name: undefined, description: undefined };
        const fallback = folder === cloneRoot ? source.name : path.basename(folder);
        const name = [declared, fallback].find(isSkillName);
        if (name === undefined || found.has(name)) continue;
        found.set(name, {
          name,
          folder,
          ...(description ? { description: description.slice(0, MAX_DESCRIPTION_LENGTH) } : {}),
        });
      }
      return found as ReadonlyMap<string, FoundSkill & { readonly folder: string }>;
    }).pipe(
      Effect.catchIf(
        (cause) => cause.reason._tag === "NotFound",
        () => Effect.succeed(new Map<string, FoundSkill & { readonly folder: string }>()),
      ),
      Effect.mapError((cause) => new SkillInstallError({ reason: "downloadFailed", cause })),
      Effect.filterOrFail(
        (found) => found.size > 0,
        () => new SkillInstallError({ reason: "noSkillsFound" }),
      ),
      Effect.map((skills) => ({ repository: source.repository, skills })),
    );
  });

  const find = Effect.fn("SkillInstaller.find")(function* (input: SkillFindInput) {
    const { skills } = yield* download(input.repository);
    return {
      skills: [...skills.values()]
        .map(({ folder: _folder, ...skill }) => skill)
        .sort((left, right) => left.name.localeCompare(right.name)),
    };
  }, Effect.scoped);

  const copyContents: (
    from: string,
    to: string,
  ) => Effect.Effect<void, PlatformError.PlatformError | SkillLinkError> = Effect.fn(
    "SkillInstaller.copyContents",
  )(function* (from: string, to: string) {
    for (const entry of yield* fileSystem.readDirectoryEntries(from)) {
      if (SKIPPED_FOLDERS.has(entry.name)) continue;
      const source = path.join(from, entry.name);
      const target = path.join(to, entry.name);
      if (entry.type === "Directory") {
        yield* fileSystem.makeDirectory(target);
        yield* copyContents(source, target);
      } else if (entry.type === "File") {
        yield* fileSystem.copyFile(source, target);
      } else {
        return yield* new SkillLinkError({ path: source });
      }
    }
  });

  const copySkill = (input: {
    readonly from: string;
    readonly to: string;
    readonly repository: string;
  }) =>
    Effect.acquireUseRelease(
      // Creating the folder claims the name, so an agent's own skill is never written to.
      fileSystem.makeDirectory(input.to),
      () =>
        copyContents(input.from, input.to).pipe(
          Effect.andThen(encodeMarker({ repository: input.repository })),
          Effect.flatMap((marker) =>
            fileSystem.writeFileString(path.join(input.to, MARKER_FILE), marker),
          ),
          Effect.as("added" as const),
        ),
      (_, exit) =>
        Exit.isSuccess(exit)
          ? Effect.void
          : fileSystem
              .remove(input.to, { recursive: true, force: true })
              .pipe(Effect.ignoreCause({ log: true })),
    ).pipe(
      Effect.catch((cause) =>
        cause._tag === "PlatformError" &&
        cause.reason._tag === "AlreadyExists" &&
        cause.reason.method === "makeDirectory"
          ? Effect.succeed("kept" as const)
          : Effect.logWarning("Could not copy a skill into an agent", {
              folder: input.to,
              cause,
            }).pipe(Effect.as("failed" as const)),
      ),
    );

  const install = Effect.fn("SkillInstaller.install")(function* (input: SkillInstallInput) {
    const folders = (yield* agentFolders()).filter((folder) => folder.installed);
    if (folders.length === 0) return yield* new SkillInstallError({ reason: "noAgents" });
    const { repository, skills } = yield* download(input.repository);
    const chosen = [...new Set(input.names)].flatMap((name) => skills.get(name) ?? []);
    if (chosen.length === 0) return yield* new SkillInstallError({ reason: "noSkillsFound" });
    const outcomes: Array<SkillInstallResult["outcomes"][number]> = [];
    for (const skill of chosen) {
      const drivers = { added: [], kept: [], failed: [] } as Record<
        "added" | "kept" | "failed",
        Array<ProviderDriverKind>
      >;
      for (const folder of folders) {
        const outcome = yield* fileSystem.makeDirectory(folder.path, { recursive: true }).pipe(
          Effect.andThen(
            copySkill({ from: skill.folder, to: path.join(folder.path, skill.name), repository }),
          ),
          Effect.catch((cause) =>
            Effect.logWarning("Could not create an agent's skills folder", {
              folder: folder.path,
              cause,
            }).pipe(Effect.as("failed" as const)),
          ),
        );
        drivers[outcome].push(...folder.drivers);
      }
      outcomes.push({ name: skill.name, ...drivers });
    }
    return { outcomes };
  }, Effect.scoped);

  const remove = Effect.fn("SkillInstaller.remove")(function* (input: SkillRemoveInput) {
    const failures: Array<PlatformError.PlatformError> = [];
    for (const folder of yield* agentFolders()) {
      const target = path.join(folder.path, input.name);
      // A link with this name is the user's own, even when it leads to a copy made here.
      const type = yield* fileSystem.lstat(target).pipe(
        Effect.map((info) => info.type),
        Effect.option,
      );
      if (Option.getOrUndefined(type) !== "Directory") continue;
      if (Option.isNone(yield* readMarker(target))) continue;
      yield* fileSystem
        .remove(target, { recursive: true })
        .pipe(Effect.catch((cause) => Effect.sync(() => failures.push(cause))));
    }
    if (failures.length > 0) {
      return yield* new SkillInstallError({ reason: "removeFailed", cause: failures[0] });
    }
  });

  return SkillInstaller.of({ list, find, install, remove });
});

export const layer = Layer.effect(SkillInstaller, make);
