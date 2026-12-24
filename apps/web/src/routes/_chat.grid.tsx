import { createFileRoute } from "@tanstack/react-router";

import { AgentGridPage } from "../components/grid/AgentGridPage";

export const Route = createFileRoute("/_chat/grid")({
  component: AgentGridPage,
});
