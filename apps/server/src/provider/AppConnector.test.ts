import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerSettings from "../serverSettings.ts";
import * as AppConnector from "./AppConnector.ts";
import * as ProviderRegistry from "./ProviderRegistry.ts";

const URL_TEXT = "https://mcp.notion.com/mcp";
const NOTION = { name: "notion", url: URL_TEXT };

const provider = (driver: string, extra: Partial<ServerProvider> = {}) =>
  ({
    instanceId: ProviderInstanceId.make(driver),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: null,
    ...extra,
  }) as ServerProvider;

/** Runs against a temporary home, so no test can reach the real agents' settings. */
const withConnector = <A, E>(
  agents: ReadonlyArray<ServerProvider>,
  use: (input: {
    readonly connector: AppConnector.AppConnector["Service"];
    readonly at: (...segments: ReadonlyArray<string>) => string;
    readonly put: (file: string, contents: string) => Effect.Effect<void>;
    readonly get: (file: string) => Effect.Effect<string>;
  }) => Effect.Effect<A, E, FileSystem.FileSystem>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t3-apps-" }));
    const at = (...segments: ReadonlyArray<string>) => path.join(home, ...segments);
    const layer = AppConnector.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.mock(ProviderRegistry.ProviderRegistry)({ getProviders: Effect.succeed(agents) }),
          ServerSettings.layerTest({
            providerInstances: {
              // A command that does not exist: Claude's settings must never be edited directly.
              [ProviderInstanceId.make("claudeAgent")]: {
                driver: ProviderDriverKind.make("claudeAgent"),
                config: { binaryPath: path.join(home, "no-claude-here") },
              },
            },
          }),
        ),
      ),
    );
    return yield* Effect.gen(function* () {
      return yield* use({
        connector: yield* AppConnector.AppConnector,
        at,
        put: (file, contents) =>
          fs
            .makeDirectory(path.dirname(at(file)), { recursive: true })
            .pipe(Effect.andThen(fs.writeFileString(at(file), contents)), Effect.orDie),
        get: (file) => fs.readFileString(at(file)).pipe(Effect.orDie),
      });
    }).pipe(
      Effect.provide(layer),
      Effect.provideService(HostProcess.HomeDirectory, home),
      Effect.provideService(HostProcess.Environment, {}),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

const kinds = (...drivers: ReadonlyArray<string>) =>
  drivers.map((driver) => ProviderDriverKind.make(driver));

it.effect("adds an app to every installed agent that can take one, then removes it", () =>
  withConnector(
    [
      provider("codex"),
      provider("cursor"),
      provider("grok"),
      provider("kiro", { installed: false }),
      provider("opencode", { version: "1.4.0" }),
      provider("pi"),
    ],
    ({ connector, put, get, at }) =>
      Effect.gen(function* () {
        yield* put(".codex/config.toml", 'model = "gpt"\n');
        const agents = kinds("codex", "cursor", "grok", "opencode");
        assert.deepStrictEqual(yield* connector.add(NOTION), {
          added: agents,
          kept: [],
          failed: [],
        });
        assert.strictEqual(
          yield* get(".codex/config.toml"),
          `model = "gpt"\n\n[mcp_servers.notion]\nurl = "${URL_TEXT}"\n`,
        );
        assert.deepStrictEqual(JSON.parse(yield* get(".config/opencode/opencode.json")), {
          mcp: { notion: { type: "remote", url: URL_TEXT } },
        });
        const fs = yield* FileSystem.FileSystem;
        assert.isFalse(yield* fs.exists(at(".kiro")));
        assert.deepStrictEqual(yield* connector.list, {
          agents,
          apps: [{ name: "notion", address: URL_TEXT, drivers: agents }],
        });

        yield* connector.remove({ name: "notion", address: URL_TEXT });
        assert.deepStrictEqual((yield* connector.list).apps, []);
        assert.include(yield* get(".codex/config.toml"), 'model = "gpt"');
      }),
  ),
);

it.effect("leaves an agent's own app of the same name alone, both ways", () =>
  withConnector([provider("cursor"), provider("kiro")], ({ connector, put, get }) =>
    Effect.gen(function* () {
      const mine = `{"mcpServers":{"notion":{"url":"${URL_TEXT}","headers":{"Authorization":"secret"}}}}`;
      yield* put(".cursor/mcp.json", mine);
      assert.deepStrictEqual(yield* connector.add(NOTION), {
        added: kinds("kiro"),
        kept: kinds("cursor"),
        failed: [],
      });
      yield* connector.remove({ name: "notion", address: URL_TEXT });
      assert.strictEqual(yield* get(".cursor/mcp.json"), mine);
    }),
  ),
);

it.effect("reports an agent it could not change and still adds the app to the others", () =>
  withConnector(
    [provider("claudeAgent"), provider("cursor"), provider("kiro")],
    ({ connector, put, get }) =>
      Effect.gen(function* () {
        yield* put(".cursor/mcp.json", "{ broken");
        yield* put(".claude.json", '{"mcpServers":{}}');
        assert.deepStrictEqual(yield* connector.add(NOTION), {
          added: kinds("kiro"),
          kept: [],
          failed: kinds("claudeAgent", "cursor"),
        });
        assert.strictEqual(yield* get(".cursor/mcp.json"), "{ broken");
        assert.strictEqual(yield* get(".claude.json"), '{"mcpServers":{}}');
      }),
  ),
);

it.effect("never sends an address's key to the page", () =>
  withConnector([provider("cursor")], ({ connector }) =>
    Effect.gen(function* () {
      yield* connector.add({ name: "acme", url: "https://acme.dev/mcp?key=secret" });
      assert.strictEqual((yield* connector.list).apps[0]!.address, "https://acme.dev/mcp");
      yield* connector.remove({ name: "acme", address: "https://acme.dev/mcp" });
      assert.deepStrictEqual((yield* connector.list).apps, []);
    }),
  ),
);
