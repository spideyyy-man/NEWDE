import { createFileRoute } from "@tanstack/react-router";

import { AgentBoardPage } from "../components/board/AgentBoardPage";

export const Route = createFileRoute("/_chat/board")({
  component: AgentBoardPage,
});
