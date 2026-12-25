import { createFileRoute } from "@tanstack/react-router";

import { GitHubPage, type GitHubSearch } from "../components/github/GitHubPage";

export const Route = createFileRoute("/_chat/github")({
  validateSearch: (raw: Record<string, unknown>): GitHubSearch => ({
    ...(typeof raw.account === "string" && raw.account ? { account: raw.account } : {}),
    ...(typeof raw.repo === "string" && raw.repo ? { repo: raw.repo } : {}),
    ...(raw.tab === "commits" ? { tab: "commits" } : {}),
  }),
  component: GitHubPage,
});
