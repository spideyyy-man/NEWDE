import { createFileRoute } from "@tanstack/react-router";

import { AgentAccountsPage } from "../components/onboarding/AgentAccountsPage";

export const Route = createFileRoute("/_chat/accounts")({
  component: AgentAccountsPage,
});
