// @effect-diagnostics nodeBuiltinImport:off - Junctions are the only links Windows makes without extra rights.
import * as NodeFS from "node:fs";

import { assert, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  SourceControlRepositoryError,
  SourceControlProviderKind,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerSettings from "../serverSettings.ts";
import * as SourceControlRepositoryService from "../sourceControl/SourceControlRepositoryService.ts";
import * as ProviderRegistry from "./ProviderRegistry.ts";
import * as SkillInstaller from "./SkillInstaller.ts";

const REPOSITORY = "acme/skills";

const provider = (driver: string, options: { id?: string; installed?: boolean } = {}) =>
  ({
    instanceId: ProviderInstanceId.make(options.id ?? driver),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: options.installed ?? true,
  }) as ServerProvider;

const skill = (name: string, description = `About ${name}`) =>
  `---\nname: ${name}\ndescription: ${description}\n---\nDo it.\n`;

/** Runs against a temporary home, with `files` (by path) standing in for the repository. */
const withInstaller = <A, E>(
  options: {
    readonly files?: Record<string, string>;
    readonly providers?: ReadonlyArray<ServerProvider>;
    readonly prepareClone?: (clone: string) => void;
    readonly cloneError?: SourceControlRepositoryError;
  },
  use: (input: {
    readonly installer: SkillInstaller.SkillInstaller["Service"];
    readonly at: (...segments: ReadonlyArray<string>) => string;
    readonly clones: ReadonlyArray<{ url: string | undefined; path: string; latestOnly: unknown }>;
  }) => Effect.Effect<A, E, FileSystem.FileSystem>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t3-skills-" }));
    const clones: Array<{ url: string | undefined; path: string; latestOnly: unknown }> = [];
    const layerRepositories = Layer.mock(
      SourceControlRepositoryService.SourceControlRepositoryService,
    )({
      cloneRepository: (input, cloneOptions) =>
        Effect.gen(function* () {
          clones.push({
            url: input.remoteUrl,
            path: input.destinationPath,
            latestOnly: cloneOptions?.latestOnly,
          });
          if (options.cloneError) return yield* options.cloneError;
          yield* fs.makeDirectory(input.destinationPath).pipe(Effect.orDie);
          for (const [file, contents] of Object.entries(options.files ?? {})) {
            const target = path.join(input.destinationPath, file);
            yield* fs.makeDirectory(path.dirname(target), { recursive: true }).pipe(Effect.orDie);
            yield* fs.writeFileString(target, contents).pipe(Effect.orDie);
          }
          options.prepareClone?.(input.destinationPath);
          return { cwd: input.destinationPath, remoteUrl: "", repository: null };
        }),
    });
    const layer = SkillInstaller.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          layerRepositories,
          Layer.mock(ProviderRegistry.ProviderRegistry)({
            getProviders: Effect.succeed(options.providers ?? [provider("claudeAgent")]),
          }),
          ServerSettings.layerTest({
            providerInstances: {
              [ProviderInstanceId.make("claude_work")]: {
                driver: ProviderDriverKind.make("claudeAgent"),
                config: { homePath: path.join(home, "work") },
              },
            },
          }),
        ),
      ),
    );
    return yield* Effect.gen(function* () {
      const installer = yield* SkillInstaller.SkillInstaller;
      return yield* use({ installer, at: (...segments) => path.join(home, ...segments), clones });
    }).pipe(
      Effect.provide(layer),
      // Around every call, so no test can reach the real agents' folders.
      Effect.provideService(HostProcess.HomeDirectory, home),
      Effect.provideService(HostProcess.Environment, {}),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

it.effect("copies a skill into every installed agent and takes back only its own copies", () =>
  withInstaller(
    {
      files: {
        "skills/pdf/SKILL.md": skill("pdf"),
        "skills/pdf/scripts/fill.py": "print()",
        "skills/other/SKILL.md": skill("other"),
      },
      providers: [
        provider("claudeAgent"),
        provider("claudeAgent", { id: "claude_work" }),
        provider("codex"),
        provider("kiro"),
        provider("grok", { installed: false }),
        provider("muse"),
      ],
    },
    ({ installer, at, clones }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.makeDirectory(at(".kiro", "skills", "pdf"), { recursive: true });
        yield* fs.writeFileString(at(".kiro", "skills", "pdf", "SKILL.md"), "mine");

        const result = yield* installer.install({ repository: REPOSITORY, names: ["pdf"] });
        const [claude, codex, kiro] = ["claudeAgent", "codex", "kiro"].map((driver) =>
          ProviderDriverKind.make(driver),
        );
        assert.deepStrictEqual(result.outcomes, [
          { name: "pdf", added: [claude!, claude!, codex!], kept: [kiro!], failed: [] },
        ]);
        for (const folder of [at(".claude"), at("work"), at(".agents")]) {
          assert.strictEqual(
            yield* fs.readFileString(`${folder}/skills/pdf/scripts/fill.py`),
            "print()",
          );
          assert.isFalse(yield* fs.exists(`${folder}/skills/other`));
        }
        assert.isFalse(yield* fs.exists(at(".grok")));
        assert.isFalse(yield* fs.exists(clones[0]!.path));

        const listed = yield* installer.list;
        assert.deepStrictEqual(listed.installed, [
          { name: "pdf", repository: "https://github.com/acme/skills", drivers: [claude!, codex!] },
        ]);
        assert.deepStrictEqual(
          listed.folders.map((folder) => folder.path),
          [
            at(".claude", "skills"),
            at("work", "skills"),
            at(".agents", "skills"),
            at(".kiro", "skills"),
            at(".grok", "skills"),
          ],
        );

        yield* installer.remove({ name: "pdf" });
        assert.isFalse(yield* fs.exists(at(".claude", "skills", "pdf")));
        assert.isFalse(yield* fs.exists(at(".agents", "skills", "pdf")));
        assert.strictEqual(
          yield* fs.readFileString(at(".kiro", "skills", "pdf", "SKILL.md")),
          "mine",
        );
        assert.deepStrictEqual((yield* installer.list).installed, []);
      }),
  ),
);

it.effect("offers each skill once, under a name that is safe as a folder", () =>
  withInstaller(
    {
      files: {
        "plugins/a/skills/pdf/SKILL.md": skill("pdf", "The deeper copy"),
        "skills/pdf/SKILL.md": skill("pdf", "The copy to use"),
        "skills/pdf/examples/nested/SKILL.md": skill("nested"),
        "skills/folder-name/SKILL.md": skill("../../escape", "Keeps its folder name"),
        "skills/bare/SKILL.md": "No header.",
        "node_modules/x/SKILL.md": skill("dependency"),
      },
    },
    ({ installer }) =>
      Effect.gen(function* () {
        const { skills } = yield* installer.find({ repository: REPOSITORY });
        assert.deepStrictEqual(skills, [
          { name: "bare" },
          { name: "folder-name", description: "Keeps its folder name" },
          { name: "pdf", description: "The copy to use" },
        ]);
      }),
  ),
);

it.effect("reads a link to one folder, and the branch it names", () =>
  withInstaller(
    { files: { "skills/pdf/SKILL.md": skill("pdf"), "skills/docx/SKILL.md": skill("docx") } },
    ({ installer, clones }) =>
      Effect.gen(function* () {
        const { skills } = yield* installer.find({
          repository: "https://github.com/acme/skills/blob/next/skills/pdf/SKILL.md?plain=1",
        });
        assert.deepStrictEqual(
          skills.map((found) => found.name),
          ["pdf"],
        );
        assert.strictEqual(clones[0]!.url, "https://github.com/acme/skills.git");
        assert.deepStrictEqual(clones[0]!.latestOnly, { ref: "next" });
      }),
  ),
);

it.effect("copies nothing from a skill that holds a link, and follows none", () =>
  withInstaller(
    {
      files: { "skills/leak/SKILL.md": skill("leak"), "skills/ok/SKILL.md": skill("ok") },
      prepareClone: (clone) => {
        NodeFS.mkdirSync(`${clone}-outside/secret`, { recursive: true });
        NodeFS.writeFileSync(`${clone}-outside/secret/SKILL.md`, skill("secret"));
        NodeFS.symlinkSync(`${clone}-outside`, `${clone}/skills/leak/refs`, "junction");
        NodeFS.symlinkSync(`${clone}-outside`, `${clone}/linked`, "junction");
      },
    },
    ({ installer, at }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { skills } = yield* installer.find({ repository: REPOSITORY });
        assert.deepStrictEqual(
          skills.map((found) => found.name),
          ["leak", "ok"],
        );
        const throughLink = yield* Effect.flip(
          installer.find({ repository: "https://github.com/acme/skills/tree/main/linked" }),
        );
        assert.strictEqual(throughLink.reason, "noSkillsFound");

        const claude = ProviderDriverKind.make("claudeAgent");
        const { outcomes } = yield* installer.install({
          repository: REPOSITORY,
          names: ["leak", "ok"],
        });
        assert.deepStrictEqual(outcomes, [
          { name: "leak", added: [], kept: [], failed: [claude] },
          { name: "ok", added: [claude], kept: [], failed: [] },
        ]);
        assert.isFalse(yield* fs.exists(at(".claude", "skills", "leak")));
      }),
  ),
);

it.effect("leaves the user's link to a copied skill alone", () =>
  withInstaller(
    {
      files: { "pdf/SKILL.md": skill("pdf") },
      providers: [provider("codex"), provider("grok")],
    },
    ({ installer, at }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        NodeFS.mkdirSync(at("elsewhere", "pdf"), { recursive: true });
        NodeFS.writeFileSync(
          at("elsewhere", "pdf", ".ah777-skill.json"),
          JSON.stringify({ repository: "https://github.com/acme/skills" }),
        );
        NodeFS.mkdirSync(at(".grok", "skills"), { recursive: true });
        NodeFS.symlinkSync(at("elsewhere", "pdf"), at(".grok", "skills", "pdf"), "junction");

        yield* installer.install({ repository: REPOSITORY, names: ["pdf"] });
        assert.deepStrictEqual((yield* installer.list).installed[0]?.drivers, [
          ProviderDriverKind.make("codex"),
        ]);
        yield* installer.remove({ name: "pdf" });
        assert.isFalse(yield* fs.exists(at(".agents", "skills", "pdf")));
        assert.isTrue(yield* fs.exists(at(".grok", "skills", "pdf", ".ah777-skill.json")));
      }),
  ),
);

it.effect.each([
  "acme",
  "acme/..",
  "--upload-pack=x/y",
  "https://gitlab.com/acme/skills",
  "https://github.com.evil.test/acme/skills",
  "https://github.com/acme/skills/tree/main/../../..",
  "https://github.com/acme/skills/tree/main/%2e%2e/%2e%2e",
  "https://github.com/acme/skills/tree/main/C:%5CUsers",
])("refuses %s without downloading anything", (repository) =>
  withInstaller({}, ({ installer, clones }) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(installer.find({ repository }));
      assert.strictEqual(error.reason, "invalidRepository");
      assert.strictEqual(clones.length, 0);
    }),
  ),
);

it.effect("says why a download failed, and when no agent can take a skill", () =>
  Effect.gen(function* () {
    const cloneError = new SourceControlRepositoryError({
      operation: "cloneRepository",
      provider: SourceControlProviderKind.make("github"),
      detail: "Repository not found.",
    });
    yield* withInstaller({ cloneError }, ({ installer }) =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(installer.find({ repository: REPOSITORY }));
        assert.strictEqual(
          error.message,
          "The repository could not be downloaded. Repository not found.",
        );
      }),
    );
    yield* withInstaller({ providers: [provider("muse")] }, ({ installer, clones }) =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(
          installer.install({ repository: REPOSITORY, names: ["pdf"] }),
        );
        assert.strictEqual(error.reason, "noAgents");
        assert.strictEqual(clones.length, 0);
      }),
    );
  }),
);
