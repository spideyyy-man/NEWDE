import { createFileRoute } from "@tanstack/react-router";

import { BuildPage } from "../components/guidedBuild/BuildPage";

export const Route = createFileRoute("/_chat/build")({
  component: BuildPage,
});
