# Personal IDE: audit and roadmap

This fork extends Ah777 Code into a personal multi-account, multi-agent IDE. This page records what
upstream already provides, what this fork adds, and in what order. Audited at upstream `667cb3b2`.

## The entity model already exists

The brief asks for Provider → Account → Agent instance → Session. Ah777 Code already has it under other
names, so the fork adds no parallel model:

| Brief          | Ah777 Code                                    | Where                                                        |
| -------------- | --------------------------------------------- | ------------------------------------------------------------ |
| Provider       | Driver kind (`codex`, `claudeAgent`, …)       | `packages/contracts/src/providerInstance.ts`                 |
| Account        | Provider instance with its own home and env   | `ProviderInstanceConfig`, `settings.providerInstances`       |
| Agent instance | Thread bound to an instance + model selection | `orchestrationV2.ts` thread projection                       |
| Session        | Thread run / provider session                 | `apps/server/src/orchestration-v2`, `ProviderSessionRuntime` |
| Delegation     | Subagent task with parent/child node links    | MCP `delegate_task`, `task_status`, `task_cancel`            |

Every operation already routes by explicit thread, run and instance IDs. There is no global
"current account" (see [03_providers.md](../internals/03_providers.md): "Route by provider instance,
not driver kind").

## Existing capabilities (keep)

- **Account isolation.** Each instance has its own config home (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`,
  `GROK_HOME`, …) and environment; ambient credentials the instance did not configure are stripped.
  Threads can switch only between instances sharing a home. Secrets go through secret sources
  (1Password, OS store), never plaintext settings.
- **Independent sessions.** Threads run in the background and survive navigation and restarts
  (event-sourced SQLite, `statev2.sqlite`). Stop, archive, snooze and per-thread runtime modes exist.
- **Providers.** Codex, Claude Code, Antigravity, Cursor, Grok, OpenCode, Pi, Muse, Kiro, fx, plus
  any ACP agent through the ACP registry or a local ACP command.
- **Delegation.** Agents get a T3 MCP server with `delegate_task` (any instance, optional worktree
  isolation, async or wait), `task_status`, `task_cancel`, `create_threads`, and thread read/send.
  Runtime and interaction modes cannot escalate past the parent's.
- **Usage.** Token and cost history per provider (92-day retention), plus **Limits**: verified
  provider quota windows per account (session/5-hour, weekly, model-specific), reset times, hubs and
  user-hosted HTTP quota sources. Limit stops can snooze until reset and auto-resume.
- **Workspace.** Projects, multi-repo projects, worktrees, checkpoints and rollback, diffs, source
  control (GitHub, GitLab, …), PR review, scheduled tasks, workflows, command palette, keybindings,
  notifications (desktop and mobile), remote access, T3 Connect.

## Gaps against the brief

| Gap                                                  | Status                                                   |
| ---------------------------------------------------- | -------------------------------------------------------- |
| Per-account delegation permissions                   | **Done (phase 1)**: `delegationTargets`, server-enforced |
| Quota-aware account choice for delegation            | **Done (phase 2)**: exhausted accounts go last           |
| Configurable quota alerts (approaching / exhausted)  | **Done (phase 3)**: client setting, web and desktop      |
| Agents overview (all accounts, live state, last use) | Phase 4                                                  |
| Collaboration view (delegation graph and history)    | Phase 4                                                  |
| Shell redesign (sidebar sections, session tabs)      | Phase 5, after the above are stable                      |
| Hourly usage                                         | Not offered: providers report 5-hour and weekly windows  |

FreePI, FreeBuff and DeepCode were not verified. If one speaks ACP it works today through the ACP
registry or a local ACP command; otherwise it has no supported interface here and is not faked.

## Decisions

- **Reuse instances as accounts.** A second account is a second instance with its own home. No new
  account table, no credential storage of our own.
- **Delegation allowlist lives on the sending instance.** Absent means unrestricted, which keeps
  upstream behavior and existing workflows. An empty list confines an account to itself. Delegating
  to the same instance is always allowed (it uses no other account). A restricted account cannot
  delegate to linked environments, because its list names only local instances. Enforcement is in
  `OrchestratorMcpService.resolveTarget`, which serves both `delegate_task` and `create_threads`;
  `orchestrator_capabilities` marks denied targets so agents do not try them.
- **Orchestration-only instance fields must not restart sessions.** The provider registry rebuilds
  an instance, stopping its sessions, when any field outside its ignore list changes. New fields
  that only orchestration reads (like `delegationTargets`) go in that list in
  `ProviderInstanceRegistry.ts`.
- **Never estimate quota.** Account choice and alerts use only verified provider windows; an account
  with no reading is "unknown", never "available".
- **Alerts fire on crossings, not levels.** A first reading never alerts, so launching or
  reconnecting with an account already past the threshold stays quiet; a reset re-arms it.

## Roadmap

1. **Delegation permissions.** Done.
2. **Quota-aware delegation.** Done: when `delegate_task` or `create_threads` names only a driver,
   permitted instances with a verified exhausted window go last (`exhaustedUsageWindow`). Active
   threads never switch accounts.
3. **Quota alerts.** Done: `usageLimitAlertPercent` (50/75/90, off) alerts when a reading crosses
   it and again at 100%, through the thread notification channels. Client-side, so web and desktop
   only while open; mobile would need server push and is not covered.
4. **Agents and Collaboration views.** Read-only views over instances, live threads and subagent
   tasks, built from existing projections.
5. **Shell redesign.** Only once 2–4 are verified; keep T3's performance rules (no repainting
   animations, bounded wire payloads).

## Risks

- Upstream merges: keep changes small and in upstream's patterns so rebases stay cheap.
- Windows: the repo targets Node 26.13.1 and `vp`; dev servers must not touch `~/.t3/userdata`.
- Provider terms: multiple accounts must each be legitimately owned; account choice must not be
  used to evade a provider's limits.
