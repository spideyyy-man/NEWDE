import {
  type AppAddInput,
  type AppAddResult,
  AppConnectionError,
  type AppListResult,
  AppName,
  type AppRemoveInput,
  ClaudeSettings,
  CodexSettings,
  type ConnectedApp,
  type ProviderDriverKind,
  type ServerProvider,
} from "@t3tools/contracts";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import { spawnAndCollect } from "@t3tools/provider-core/server/snapshotProbe";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveSpawnCommand } from "@t3tools/shared/shell";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ServerSettings from "../serverSettings.ts";
import {
  type AppConfigFormat,
  readAppEntries,
  withAppEntry,
  withoutAppEntry,
} from "./appConfigFile.ts";
import { claudeAccountConfigPath } from "./claudeResetCredits.ts";
import { makeClaudeEnvironment, mergeClaudeProcessEnvironment } from "./Drivers/ClaudeHome.ts";
import { resolveCodexHomeLayout } from "./Drivers/CodexHomeLayout.ts";
import { deriveProviderInstanceConfigMap } from "./ProviderInstanceRegistryHydration.ts";
import * as ProviderRegistry from "./ProviderRegistry.ts";

const decodeClaudeSettings = Schema.decodeUnknownOption(ClaudeSettings);
const decodeCodexSettings = Schema.decodeUnknownOption(CodexSettings);
const DEFAULT_CLAUDE_SETTINGS = Schema.decodeSync(ClaudeSettings)({});
const DEFAULT_CODEX_SETTINGS = Schema.decodeSync(CodexSettings)({});
const isAppName = Schema.is(AppName);

export class AppConnector extends Context.Service<
  AppConnector,
  {
    readonly list: Effect.Effect<AppListResult, AppConnectionError>;
    /** Adds an app to every installed agent, leaving any app of the same name alone. */
    readonly add: (input: AppAddInput) => Effect.Effect<AppAddResult, AppConnectionError>;
    /** Removes entries that hold an address and nothing else, so no key or option is lost. */
    readonly remove: (input: AppRemoveInput) => Effect.Effect<void, AppConnectionError>;
  }
>()("t3/provider/AppConnector") {}

class AppConfigError extends Schema.TaggedError<AppConfigError>()("AppConfigError", {
  path: Schema.String,
  detail: Schema.String,
}) {
  override get message(): string {
    return `${this.detail} (${this.path})`;
  }
}

/** Where one agent account keeps its apps. */
interface AppConfig {
  readonly path: string;
  readonly format: AppConfigFormat;
  readonly drivers: Set<ProviderDriverKind>;
  /** Claude rewrites its config while it runs, so only its own command may change it. */
  readonly claude?: { readonly binaryPath: string; readonly environment: NodeJS.ProcessEnv };
}

function addressOf(url: string): string {
  if (!URL.canParse(url)) return url;
  const { origin, pathname } = new URL(url);
  return `${origin}${pathname}`;
}

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const settings = yield* ServerSettings.ServerSettingsService;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const lock = yield* Semaphore.make(1);

  const configFor = Effect.fn("AppConnector.configFor")(
    function* (
      provider: ServerProvider,
      instance:
        | ReturnType<typeof deriveProviderInstanceConfigMap>[ServerProvider["instanceId"]]
        | undefined,
    ): Effect.fn.Return<AppConfig | undefined, never, FileSystem.FileSystem | Path.Path> {
      const home = yield* HostProcess.HomeDirectory;
      const hostEnvironment = yield* HostProcess.Environment;
      const environment = yield* mergeProviderInstanceEnvironment(
        instance?.environment,
        hostEnvironment,
      );
      const drivers = new Set([provider.driver]);
      const folder = (configured: string | undefined, fallback: string) =>
        configured?.trim() ? expandHomePath(configured, home) : path.join(home, fallback);
      switch (provider.driver as string) {
        case "claudeAgent": {
          const config = Option.getOrElse(
            decodeClaudeSettings(instance?.config ?? {}),
            () => DEFAULT_CLAUDE_SETTINGS,
          );
          const claudeEnvironment = yield* mergeClaudeProcessEnvironment(
            config,
            instance?.environment,
            hostEnvironment,
          ).pipe(Effect.flatMap((base) => makeClaudeEnvironment(config, base)));
          return {
            path: yield* claudeAccountConfigPath(claudeEnvironment.CLAUDE_CONFIG_DIR?.trim()),
            format: "json",
            drivers,
            claude: { binaryPath: config.binaryPath, environment: claudeEnvironment },
          };
        }
        case "codex": {
          const config = Option.getOrElse(
            decodeCodexSettings(instance?.config ?? {}),
            () => DEFAULT_CODEX_SETTINGS,
          );
          const { sharedHomePath } = yield* resolveCodexHomeLayout({
            ...config,
            homePath: config.homePath.trim() || (environment.CODEX_HOME ?? ""),
          });
          return { path: path.join(sharedHomePath, "config.toml"), format: "toml", drivers };
        }
        case "grok":
          return {
            path: path.join(folder(environment.GROK_HOME, ".grok"), "config.toml"),
            format: "toml",
            drivers,
          };
        case "cursor":
          return { path: path.join(home, ".cursor", "mcp.json"), format: "json", drivers };
        case "kiro":
          return {
            path: path.join(home, ".kiro", "settings", "mcp.json"),
            format: "json",
            drivers,
          };
        case "opencode": {
          const directory = path.join(folder(environment.XDG_CONFIG_HOME, ".config"), "opencode");
          const commented = path.join(directory, "opencode.jsonc");
          const hasCommented = yield* fileSystem
            .exists(commented)
            .pipe(Effect.orElseSucceed(() => false));
          return {
            path: hasCommented ? commented : path.join(directory, "opencode.json"),
            format: /^v?1\./.test(provider.version ?? "") ? "opencode1" : "opencode2",
            drivers,
          };
        }
        // Antigravity runs here in a private home that keeps the user's own servers out on purpose.
        // Pi has no built-in MCP client, and the rest document no config entry for a remote server.
        default:
          return undefined;
      }
    },
    Effect.provideService(FileSystem.FileSystem, fileSystem),
    Effect.provideService(Path.Path, path),
  );

  const agentConfigs = Effect.gen(function* () {
    const instances = deriveProviderInstanceConfigMap(
      yield* settings.getSettings.pipe(
        Effect.mapError((cause) => new AppConnectionError({ reason: "readFailed", cause })),
      ),
    );
    const byPath = new Map<string, AppConfig>();
    for (const provider of yield* providers.getProviders) {
      if (!provider.enabled || !provider.installed) continue;
      const config = yield* configFor(provider, instances[provider.instanceId]);
      if (config === undefined) continue;
      const known = byPath.get(config.path);
      if (known === undefined) byPath.set(config.path, config);
      else known.drivers.add(provider.driver);
    }
    return [...byPath.values()];
  });

  const read = Effect.fn("AppConnector.read")(function* (config: AppConfig) {
    const text = yield* fileSystem.readFileString(config.path).pipe(
      Effect.catchIf(
        (cause) => cause.reason._tag === "NotFound",
        () => Effect.succeed(""),
      ),
    );
    const entries = readAppEntries(text, config.format);
    if (entries === undefined) {
      return yield* new AppConfigError({
        path: config.path,
        detail: "The agent's settings file could not be understood, so it was left alone.",
      });
    }
    return { text, entries };
  });

  const runClaude = Effect.fn("AppConnector.runClaude")(function* (
    claude: NonNullable<AppConfig["claude"]>,
    args: ReadonlyArray<string>,
  ) {
    const command = yield* resolveSpawnCommand(claude.binaryPath, ["mcp", ...args], {
      env: claude.environment,
    });
    const { code, stderr } = yield* spawnAndCollect(
      claude.binaryPath,
      ChildProcess.make(command.command, command.args, {
        // Not a project folder, whose own settings could take part.
        cwd: yield* HostProcess.HomeDirectory,
        env: claude.environment,
        shell: command.shell,
        stdin: "ignore",
      }),
    ).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.timeout("45 seconds"),
    );
    if (code !== 0) {
      return yield* new AppConfigError({ path: claude.binaryPath, detail: stderr.trim() });
    }
  });

  const write = (config: AppConfig, contents: string) =>
    writeFileStringAtomically({ filePath: config.path, contents }).pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
    );

  const list = Effect.gen(function* () {
    const configs = yield* agentConfigs;
    const apps = new Map<
      string,
      Omit<ConnectedApp, "drivers"> & { drivers: Set<ProviderDriverKind> }
    >();
    for (const config of configs) {
      const entries = yield* read(config).pipe(
        Effect.map((file) => file.entries),
        Effect.catch((cause) =>
          Effect.logWarning("Could not read an agent's apps", { cause }).pipe(
            Effect.as(new Map<string, string | null>()),
          ),
        ),
      );
      for (const [name, url] of entries) {
        if (url === null || !isAppName(name)) continue;
        const address = addressOf(url);
        const key = `${name} ${address}`;
        const app = apps.get(key) ?? { name, address, drivers: new Set() };
        for (const driver of config.drivers) app.drivers.add(driver);
        apps.set(key, app);
      }
    }
    return {
      agents: [...new Set(configs.flatMap((config) => [...config.drivers]))],
      apps: [...apps.values()]
        .map((app) => ({ ...app, drivers: [...app.drivers] }))
        .sort((left, right) => left.name.localeCompare(right.name)),
    };
  }).pipe(Effect.withSpan("AppConnector.list"));

  const addTo = Effect.fn("AppConnector.addTo")(function* (config: AppConfig, input: AppAddInput) {
    const { text, entries } = yield* read(config);
    if (entries.has(input.name)) return "kept" as const;
    // Normalized, which also escapes everything a config string could trip over.
    const url = new URL(input.url).href;
    if (config.claude !== undefined) {
      yield* runClaude(config.claude, [
        "add",
        "--scope",
        "user",
        "--transport",
        "http",
        input.name,
        url,
      ]);
      return "added" as const;
    }
    const next = withAppEntry(text, config.format, input.name, url);
    // Read back before saving: a file this cannot edit safely must stay as it is.
    if (readAppEntries(next, config.format)?.get(input.name) !== url) {
      return yield* new AppConfigError({
        path: config.path,
        detail: "The app could not be added to the agent's settings file safely.",
      });
    }
    yield* write(config, next);
    return "added" as const;
  });

  const add = Effect.fn("AppConnector.add")(function* (input: AppAddInput) {
    const configs = yield* agentConfigs;
    if (configs.length === 0) return yield* new AppConnectionError({ reason: "noAgents" });
    const outcomes = yield* Effect.forEach(
      configs,
      (config) =>
        addTo(config, input).pipe(
          Effect.catch((cause) =>
            Effect.logWarning("Could not add an app to an agent", { cause }).pipe(
              Effect.as("failed" as const),
            ),
          ),
          Effect.map((outcome) => ({ outcome, drivers: [...config.drivers] })),
        ),
      { concurrency: 4 },
    );
    const driversWith = (wanted: "added" | "kept" | "failed") => [
      ...new Set(outcomes.flatMap(({ outcome, drivers }) => (outcome === wanted ? drivers : []))),
    ];
    return {
      added: driversWith("added"),
      kept: driversWith("kept"),
      failed: driversWith("failed"),
    };
  }, lock.withPermits(1));

  const removeFrom = Effect.fn("AppConnector.removeFrom")(function* (
    config: AppConfig,
    input: AppRemoveInput,
  ) {
    const { text, entries } = yield* read(config);
    const url = entries.get(input.name);
    if (url === undefined || url === null || addressOf(url) !== input.address) return;
    if (config.claude !== undefined) {
      return yield* runClaude(config.claude, ["remove", "--scope", "user", input.name]);
    }
    yield* write(config, withoutAppEntry(text, config.format, input.name));
  });

  const remove = Effect.fn("AppConnector.remove")(function* (input: AppRemoveInput) {
    const failures: Array<unknown> = [];
    for (const config of yield* agentConfigs) {
      yield* removeFrom(config, input).pipe(
        Effect.catch((cause) => Effect.sync(() => failures.push(cause))),
      );
    }
    if (failures.length > 0) {
      return yield* new AppConnectionError({ reason: "removeFailed", cause: failures[0] });
    }
  }, lock.withPermits(1));

  return AppConnector.of({ list, add, remove });
});

export const layer = Layer.effect(AppConnector, make);
