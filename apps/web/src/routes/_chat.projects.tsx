import { createFileRoute } from "@tanstack/react-router";

import { ProjectsPage, type ProjectsSearch } from "../components/projects/ProjectsPage";

export const Route = createFileRoute("/_chat/projects")({
  validateSearch: (raw: Record<string, unknown>): ProjectsSearch => ({
    ...(typeof raw.env === "string" && raw.env ? { env: raw.env } : {}),
    ...(typeof raw.project === "string" && raw.project ? { project: raw.project } : {}),
  }),
  component: ProjectsPage,
});
