import type { GitHubAccount, GitHubCommitSummary, GitHubRepository } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  arrangeRepositories,
  canShowLive,
  commitsByDay,
  listRepositories,
  readCommitTitle,
  withGitHubLinks,
} from "./GitHubPage.logic";

const repository = (nameWithOwner: string, extra: Partial<GitHubRepository> = {}) =>
  ({
    nameWithOwner,
    description: null,
    isPrivate: false,
    isFork: false,
    isArchived: false,
    stars: 0,
    language: null,
    pushedAt: "2026-01-01T00:00:00Z",
    ...extra,
  }) as GitHubRepository;

const account = (login: string, repositories: readonly GitHubRepository[]) =>
  ({ login, repositories }) as GitHubAccount;

describe("listRepositories", () => {
  const shared = repository("team/shared");
  const accounts = [
    account("ana", [shared, repository("ana/one")]),
    account("ben", [shared, repository("ben/two")]),
  ];

  it("lists a repository two accounts share once, with both of them", () => {
    const all = listRepositories(accounts, null);
    expect(all.map((entry) => entry.repository.nameWithOwner)).toEqual([
      "team/shared",
      "ana/one",
      "ben/two",
    ]);
    expect(all[0]?.logins).toEqual(["ana", "ben"]);
  });

  it("keeps to one account when it is chosen", () => {
    const own = listRepositories(accounts, "ben");
    expect(own.map((entry) => [entry.repository.nameWithOwner, entry.logins])).toEqual([
      ["team/shared", ["ben"]],
      ["ben/two", ["ben"]],
    ]);
  });
});

describe("arrangeRepositories", () => {
  const listed = [
    repository("ana/zoo", { pushedAt: "2026-03-01T00:00:00Z", description: "Animal shop" }),
    repository("ana/app", { isPrivate: true, stars: 9 }),
    repository("ana/bot", { pushedAt: "2026-02-01T00:00:00Z", stars: 2 }),
  ].map((entry) => ({ repository: entry, logins: ["ana"] }));
  const names = (options: Partial<Parameters<typeof arrangeRepositories>[1]>) =>
    arrangeRepositories(listed, { search: "", kind: "all", order: "recent", ...options }).map(
      (entry) => entry.repository.nameWithOwner,
    );

  it("orders by last change, stars or name", () => {
    expect(names({})).toEqual(["ana/zoo", "ana/bot", "ana/app"]);
    expect(names({ order: "stars" })).toEqual(["ana/app", "ana/bot", "ana/zoo"]);
    expect(names({ order: "name" })).toEqual(["ana/app", "ana/bot", "ana/zoo"]);
  });

  it("finds every word in the name or description and keeps to the chosen kind", () => {
    expect(names({ search: "SHOP zoo" })).toEqual(["ana/zoo"]);
    expect(names({ kind: "private" })).toEqual(["ana/app"]);
  });
});

it("puts commits under their own day", () => {
  const at = (committedAt: string) => ({ committedAt }) as GitHubCommitSummary;
  const days = commitsByDay([
    at("2026-05-02T12:00:00"),
    at("2026-05-02T09:00:00"),
    at("2026-05-01T09:00:00"),
  ]);
  expect(days.map(({ commits }) => commits.length)).toEqual([2, 1]);
});

it("points a README's own files at GitHub and leaves full links alone", () => {
  const text = [
    "[![logo](./art/logo.png)](docs/start.md)",
    '<img src="art/a.svg"> <a href="#top">',
    "[site](https://example.com) [mail](mailto:a@b.c)",
  ].join("\n");
  expect(withGitHubLinks(text, "ana/zoo")).toBe(
    [
      "[![logo](https://raw.githubusercontent.com/ana/zoo/HEAD/art/logo.png)](https://github.com/ana/zoo/blob/HEAD/docs/start.md)",
      '<img src="https://raw.githubusercontent.com/ana/zoo/HEAD/art/a.svg"> <a href="#top">',
      "[site](https://example.com) [mail](mailto:a@b.c)",
    ].join("\n"),
  );
});

it("reads the kind from a commit title and leaves other titles whole", () => {
  expect(readCommitTitle("feat(web): show robots")).toEqual({ kind: "added", text: "Show robots" });
  expect(readCommitTitle("fix!: crash")).toEqual({ kind: "fixed", text: "Crash" });
  expect(readCommitTitle("Note: read this")).toEqual({ kind: null, text: "Note: read this" });
  expect(readCommitTitle("constructor: tidy")).toEqual({ kind: null, text: "constructor: tidy" });
});

it("frames only secure pages from somewhere else", () => {
  expect(canShowLive("https://zoo.example", "https://app.example")).toBe(true);
  expect(canShowLive("https://app.example/x", "https://app.example")).toBe(false);
  expect(canShowLive("http://zoo.example", "https://app.example")).toBe(false);
  expect(canShowLive(null, "https://app.example")).toBe(false);
});
