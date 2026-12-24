import {
  PROVIDER_DISPLAY_NAMES,
  type ProviderDriverKind,
  type ServerProvider,
  type SkillListResult,
} from "@t3tools/contracts";

export interface SharedSkill {
  readonly name: string;
  readonly description: string | null;
  /** The plugin that brings the skill, when an agent names one, such as `figma` in `figma:use`. */
  readonly plugin: string | null;
  readonly drivers: readonly ProviderDriverKind[];
}

const isConnected = (provider: ServerProvider) => provider.enabled && provider.installed;

/** Every skill a connected agent can use, once each, with the agents that have it. */
export function collectSharedSkills(providers: readonly ServerProvider[]): readonly SharedSkill[] {
  const skills = new Map<string, SharedSkill & { drivers: ProviderDriverKind[] }>();
  for (const provider of providers) {
    if (!isConnected(provider)) continue;
    for (const skill of provider.skills) {
      if (!skill.enabled) continue;
      const key = skill.name.trim().toLowerCase();
      const known = skills.get(key);
      if (known === undefined) {
        const plugin = skill.name.includes(":") ? skill.name.slice(0, skill.name.indexOf(":")) : "";
        skills.set(key, {
          name: skill.name,
          description: skill.shortDescription ?? skill.description ?? null,
          plugin: plugin || null,
          drivers: [provider.driver],
        });
      } else if (!known.drivers.includes(provider.driver)) {
        known.drivers.push(provider.driver);
      }
    }
  }
  return [...skills.values()].sort((left, right) => left.name.localeCompare(right.name));
}

export function filterSharedSkills(
  skills: readonly SharedSkill[],
  query: string,
): readonly SharedSkill[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return skills;
  return skills.filter((skill) => {
    const text = [
      skill.name,
      skill.description,
      ...skill.drivers.map((driver) => PROVIDER_DISPLAY_NAMES[driver] ?? driver),
    ]
      .join(" ")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Agent names for a sentence. Two accounts of one agent read as that agent once. */
export function agentNames(drivers: readonly ProviderDriverKind[]): string {
  return [...new Set(drivers)]
    .map((driver) => PROVIDER_DISPLAY_NAMES[driver] ?? driver)
    .sort((left, right) => left.localeCompare(right))
    .join(", ");
}

/** The folders new skills go to now; the server lists those of agents that are off as well. */
export function connectedFolders(
  providers: readonly ServerProvider[],
  folders: SkillListResult["folders"],
): readonly string[] {
  const connected = new Set(providers.filter(isConnected).map((provider) => provider.driver));
  return folders
    .filter((folder) => folder.drivers.some((driver) => connected.has(driver)))
    .map((folder) => folder.path);
}

/** The names of connected agents that have no skills folder to copy into. */
export function agentsWithoutFolder(
  providers: readonly ServerProvider[],
  folders: SkillListResult["folders"],
): readonly string[] {
  const covered = new Set(folders.flatMap((folder) => folder.drivers));
  return providers
    .filter((provider) => isConnected(provider) && !covered.has(provider.driver))
    .map(
      (provider) =>
        provider.displayName ?? PROVIDER_DISPLAY_NAMES[provider.driver] ?? provider.driver,
    );
}

/** The first message of a chat that has an agent install a skill. The user can edit it first. */
export function skillRequestPrompt(request: string, folders: readonly string[]): string {
  return [
    `Install this skill so that every agent on this computer can use it: ${request}`,
    "",
    "Put a full copy of the skill's folder, the one that holds its SKILL.md, in each of these folders:",
    ...folders.map((folder) => `- ${folder}`),
    "",
    "Never replace a skill that already has the same name. Read the whole skill before you install it, and stop and ask me if it does anything risky. When you finish, tell me its name and what it does.",
  ].join("\n");
}
