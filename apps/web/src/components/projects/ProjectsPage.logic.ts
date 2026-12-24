import {
  type EnvironmentThreadShell,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import type { DiscoveredLocalServer, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

export type MapThread = Pick<
  EnvironmentThreadShell,
  | "environmentId"
  | "id"
  | "archivedAt"
  | "deletedAt"
  | "runtime"
  | "updatedAt"
  | "lineage"
  | "delegatedFrom"
  | "worktreePath"
>;

export interface MapNode<T extends MapThread> {
  readonly thread: T;
  /** Percent of the map's width and height. */
  readonly x: number;
  readonly y: number;
}

export interface MapHub<T extends MapThread> extends MapNode<T> {
  /** Agents this one handed work to. */
  readonly helpers: readonly MapNode<T>[];
}

const HUB_LIMIT = 6;
const HELPER_LIMIT = 10;
/** A chat without helpers still needs room for its own tile. */
const MIN_SECTOR = 1.6;

const parentOf = (thread: MapThread): ThreadId | null =>
  thread.lineage.relationshipToParent === "subagent"
    ? thread.lineage.parentThreadId
    : thread.delegatedFrom?.environmentId === thread.environmentId
      ? thread.delegatedFrom.threadId
      : null;

const activeThenNewest = (left: MapThread, right: MapThread) =>
  Number(threadRuntimeIsActive(right.runtime)) - Number(threadRuntimeIsActive(left.runtime)) ||
  right.updatedAt.localeCompare(left.updatedAt);

/**
 * Places a project's chats in a ring around it, and the agents each chat leads outside that chat.
 * Every chat owns a slice of the circle as wide as its team, so tiles of different teams never mix.
 */
export function layoutProjectMap<T extends MapThread>(
  threads: readonly T[],
): { readonly hubs: readonly MapHub<T>[]; readonly hidden: number } {
  const open = threads.filter((thread) => thread.archivedAt === null && thread.deletedAt === null);
  const byId = new Map(open.map((thread) => [thread.id, thread]));
  const leadOf = (thread: T): T => {
    let lead = thread;
    const seen = new Set([thread.id]);
    for (let id = parentOf(thread); id !== null; id = parentOf(lead)) {
      if (seen.has(id)) return thread;
      const parent = byId.get(id);
      if (parent === undefined) break;
      seen.add(id);
      lead = parent;
    }
    return lead;
  };
  const teams = new Map<ThreadId, { readonly lead: T; readonly helpers: T[] }>();
  for (const thread of open) {
    const lead = leadOf(thread);
    const team = teams.get(lead.id) ?? { lead, helpers: [] };
    if (thread !== lead) team.helpers.push(thread);
    teams.set(lead.id, team);
  }
  let room = HELPER_LIMIT;
  const shown = [...teams.values()]
    .map((team) => ({
      ...team,
      first: [team.lead, ...team.helpers].toSorted(activeThenNewest)[0]!,
    }))
    .toSorted((left, right) => activeThenNewest(left.first, right.first))
    .slice(0, HUB_LIMIT)
    .map(({ lead, helpers }) => {
      const kept = helpers.toSorted(activeThenNewest).slice(0, room);
      room -= kept.length;
      return { lead, helpers: kept, weight: Math.max(MIN_SECTOR, kept.length) };
    });
  const total = shown.reduce((sum, team) => sum + team.weight, 0);
  const at = (turn: number, reach: number) => ({
    x: Math.round((50 + Math.cos(turn) * reach) * 10) / 10,
    y: Math.round((50 + Math.sin(turn) * reach) * 10) / 10,
  });
  let from = -Math.PI / 2;
  const hubs = shown.map(({ lead, helpers, weight }) => {
    const sector = (weight / total) * Math.PI * 2;
    const start = from;
    from += sector;
    return {
      thread: lead,
      ...at(start + sector / 2, 23),
      helpers: helpers.map((thread, index) => ({
        thread,
        ...at(start + (sector * (index + 0.5)) / helpers.length, 42),
      })),
    };
  });
  const placed = hubs.reduce((sum, hub) => sum + 1 + hub.helpers.length, 0);
  return { hubs, hidden: open.length - placed };
}

/** The running web server that one of these chats started; the last one listed when there are several. */
export function findProjectServer(
  servers: readonly DiscoveredLocalServer[],
  threadIds: ReadonlySet<ThreadId>,
): DiscoveredLocalServer | null {
  return (
    servers.findLast((server) => {
      const owner = server.terminal?.threadId ?? server.agent?.threadId;
      return owner !== undefined && threadIds.has(owner);
    }) ?? null
  );
}

const decodePackage = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ scripts: Schema.optional(Schema.Record(Schema.String, Schema.String)) }),
  ),
);

const LOCKFILES = [
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
] as const;

/** The command that shows a project while it is being worked on; null when it has no usual one. */
export function previewCommand(packageJson: string, fileNames: readonly string[]): string | null {
  const decoded = decodePackage(packageJson);
  if (decoded._tag === "None") return null;
  const script = ["dev", "start", "preview"].find((name) => decoded.value.scripts?.[name]);
  if (script === undefined) return null;
  const manager = LOCKFILES.find(([file]) => fileNames.includes(file))?.[1] ?? "npm";
  return `${manager} run ${script}`;
}

export interface TeamAccount {
  readonly instanceId: ProviderInstanceId;
  readonly name: string;
}

/** The lead agent's first message. It goes to the agent, so it stays in English. */
export function teamPrompt(input: {
  readonly goal: string;
  readonly lead: TeamAccount;
  readonly helpers: readonly TeamAccount[];
}): string {
  const accounts = [input.lead, ...input.helpers]
    .map((account) => `- ${account.name}: providerInstanceId \`${account.instanceId}\``)
    .join("\n");
  // oxlint-disable-next-line t3code/no-untranslated-copy -- goes to the agent
  return `You lead a team of agents that work on this project together. This is the goal:

${input.goal.trim()}

You run on ${input.lead.name}. Give work only to these accounts:
${accounts}

1. Read the project's memory and code first. Then tell me in plain words how you will split the work, who does what, and in which order. Give each agent a part that does not overlap with the others. If the goal is too small to split, say so and do it yourself.
2. Start each agent with \`delegate_task\` and name its account in \`target.providerInstanceId\`. Give every account in the list at least one real part when there is enough work. Two agents that change code at the same time each need \`isolation: "worktree"\`. Write everything an agent needs into its task, because it cannot see this chat.
3. Let them talk. When the agents are running, use \`t3_thread_send\` to tell each one the thread ID and the part of the others. Ask them to message each other with \`t3_thread_send\` when their parts meet, and you when they are blocked or a decision changes.
4. Pass on answers and decisions quickly. If an account cannot be used or runs out, tell me. Do not move its work to another account without saying so.
5. Bring it together yourself. Merge the parts, run the project, and check the whole result the way a person would use it. Send weak work back to the agent that made it.
6. Save lasting decisions in the project's memory. Finish by telling me what each agent did, what you checked, and what is still open.`;
}
