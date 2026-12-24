import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  ThreadId,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { type AgentThread, collectAgentAccounts, collectDelegations } from "./AgentsPage.logic";

const environmentId = EnvironmentId.make("env-local");
const linkedEnvironmentId = EnvironmentId.make("env-linked");
const work = ProviderInstanceId.make("codex_work");
const personal = ProviderInstanceId.make("codex_personal");

const provider = (instanceId: ProviderInstanceId, overrides: Partial<ServerProvider> = {}) =>
  ({
    driver: ProviderDriverKind.make("codex"),
    instanceId,
    enabled: true,
    installed: true,
    status: "ready",
    auth: { status: "authenticated" },
    version: null,
    checkedAt: "2026-12-12T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    ...overrides,
  }) satisfies ServerProvider;

const thread = (
  id: string,
  overrides: Partial<AgentThread> = {},
): AgentThread & { readonly title: string } => ({
  environmentId,
  id: ThreadId.make(id),
  title: id,
  providerInstanceId: work,
  archivedAt: null,
  deletedAt: null,
  runtime: null,
  updatedAt: "2026-12-12T01:00:00.000Z",
  lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: ThreadId.make(id) },
  delegatedFrom: null,
  ...overrides,
});

const running = (instanceId: ProviderInstanceId) => ({
  status: "running" as const,
  activeRunId: null,
  providerInstanceId: instanceId,
  providerName: null,
  lastError: null,
  updatedAt: "2026-12-12T01:00:00.000Z",
});

const subagentOf = (parent: string) => ({
  parentThreadId: ThreadId.make(parent),
  relationshipToParent: "subagent" as const,
  rootThreadId: ThreadId.make(parent),
});

describe("collectAgentAccounts", () => {
  it("counts each account's live threads, latest activity, and busiest limit window", () => {
    const accounts = collectAgentAccounts(
      new Map([
        [
          environmentId,
          {
            entry: { target: { label: "This Mac" } },
            serverConfig: {
              providers: [
                provider(personal, { displayName: "Personal" }),
                provider(work, {
                  displayName: "Work",
                  usageLimits: {
                    checkedAt: "2026-12-12T00:00:00.000Z",
                    windows: [
                      { id: "primary", kind: "session", label: "5h", usedPercent: 20 },
                      { id: "secondary", kind: "weekly", label: "Weekly", usedPercent: 70 },
                    ],
                  },
                }),
              ],
            },
          },
        ],
      ]),
      [
        thread("a", { runtime: running(work) }),
        thread("b", { updatedAt: "2026-12-12T03:00:00.000Z" }),
        thread("archived", { archivedAt: "2026-12-12T04:00:00.000Z", runtime: running(work) }),
      ],
    );
    expect(
      accounts.map((account) => ({
        name: account.name,
        live: account.liveThreads.map((live) => live.id),
        lastActiveAt: account.lastActiveAt,
        busiest: account.busiestWindow?.id ?? null,
      })),
    ).toEqual([
      { name: "Work", live: ["a"], lastActiveAt: "2026-12-12T03:00:00.000Z", busiest: "secondary" },
      { name: "Personal", live: [], lastActiveAt: null, busiest: null },
    ]);
  });
});

describe("collectDelegations", () => {
  it("groups subagents under their parent, running groups first", () => {
    const groups = collectDelegations(
      [
        thread("parent-done"),
        thread("parent-live"),
        thread("child-done", {
          lineage: subagentOf("parent-done"),
          updatedAt: "2026-12-12T05:00:00.000Z",
        }),
        thread("child-live", { lineage: subagentOf("parent-live"), runtime: running(personal) }),
        thread("child-linked", {
          delegatedFrom: {
            environmentId: linkedEnvironmentId,
            threadId: ThreadId.make("remote-parent"),
            title: "Remote parent",
          },
        }),
      ],
      10,
    );
    expect(
      groups.map((group) => ({
        parent: group.parent?.id ?? group.parentTitle,
        children: group.children.map((child) => child.id),
        active: group.active,
      })),
    ).toEqual([
      { parent: "parent-live", children: ["child-live"], active: true },
      { parent: "parent-done", children: ["child-done"], active: false },
      { parent: "Remote parent", children: ["child-linked"], active: false },
    ]);
    expect(collectDelegations([thread("solo")], 10)).toEqual([]);
  });
});
