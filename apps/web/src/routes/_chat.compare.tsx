import { createFileRoute } from "@tanstack/react-router";

import { ComparePage, type CompareSearch } from "../components/compare/ComparePage";

export const Route = createFileRoute("/_chat/compare")({
  validateSearch: (raw: Record<string, unknown>): CompareSearch => ({
    env: typeof raw.env === "string" ? raw.env : "",
    comparison: typeof raw.comparison === "string" ? raw.comparison : "",
  }),
  component: CompareRoute,
});

function CompareRoute() {
  return <ComparePage {...Route.useSearch()} />;
}
