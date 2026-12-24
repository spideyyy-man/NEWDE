import { createFileRoute } from "@tanstack/react-router";

import { MemoryPage, type MemorySearch } from "../components/memory/MemoryPage";

export const Route = createFileRoute("/_chat/memory")({
  validateSearch: (raw: Record<string, unknown>): MemorySearch => ({
    ...(typeof raw.env === "string" && raw.env ? { env: raw.env } : {}),
    ...(typeof raw.project === "string" && raw.project ? { project: raw.project } : {}),
  }),
  component: MemoryPage,
});
