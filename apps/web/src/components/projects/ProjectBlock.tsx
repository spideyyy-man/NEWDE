import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { useState } from "react";

import { useAssetUrlState } from "~/assets/assetUrls";
import { cn } from "~/lib/utils";
import { ProjectFavicon } from "../ProjectFavicon";

/** Where web projects usually keep the picture that shows when their link is shared. */
const COVER_PATHS = [
  "public/share.jpg",
  "public/share.png",
  "public/og-image.png",
  "public/og-image.jpg",
  "public/og.png",
  "public/og.jpg",
];

/** The project's own sharing picture, or its icon while it has none. */
export function ProjectCover({ project }: { readonly project: EnvironmentProject }) {
  const [attempt, setAttempt] = useState(0);
  const path = COVER_PATHS[attempt];
  const asset = useAssetUrlState(
    project.environmentId,
    path === undefined ? null : { _tag: "draft-workspace-file", cwd: project.workspaceRoot, path },
  );
  if (path !== undefined && asset._tag === "Failure") setAttempt(attempt + 1);
  if (path !== undefined && asset._tag === "Success") {
    return (
      <img
        src={asset.url}
        alt=""
        className="size-full object-cover"
        draggable={false}
        onError={() => setAttempt(attempt + 1)}
      />
    );
  }
  // Each project gets its own shade of the brand colours, so blocks without a picture differ.
  const hue = [...project.id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360;
  return (
    <span className="relative flex size-full items-center justify-center">
      <span
        aria-hidden
        className="absolute inset-0 bg-linear-to-br from-brand-start via-brand-mid to-brand-end"
        style={{ filter: `hue-rotate(${hue}deg)` }}
      />
      <span className="relative flex size-14 items-center justify-center rounded-2xl bg-background text-foreground">
        <ProjectFavicon project={project} className="size-8" />
      </span>
    </span>
  );
}

/** A project as a solid block that turns to face you when you point at it. */
export function ProjectBlock({
  project,
  working,
  needsYou,
  label,
  onOpen,
}: {
  readonly project: EnvironmentProject;
  readonly working: boolean;
  readonly needsYou: boolean;
  readonly label: string;
  readonly onOpen: () => void;
}) {
  const edge = needsYou ? "bg-warning" : working ? "bg-info" : "bg-primary";
  return (
    <button
      type="button"
      aria-label={label}
      className="group relative block aspect-16/10 w-full rounded-lg outline-none perspective-[900px] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onClick={onOpen}
    >
      <span
        aria-hidden
        className="absolute inset-x-[12%] -bottom-3 h-6 rounded-full bg-foreground/25 blur-md transition-transform duration-300 group-hover:scale-x-90 motion-reduce:transition-none"
      />
      <span
        aria-hidden
        className="absolute inset-x-[9%] inset-y-[7%] block transition-transform duration-300 ease-out transform-3d [transform:rotateX(-10deg)_rotateY(-26deg)] group-hover:[transform:translateY(-6px)_rotateX(-4deg)_rotateY(-8deg)] group-focus-visible:[transform:translateY(-6px)_rotateX(-4deg)_rotateY(-8deg)] motion-reduce:transition-none"
      >
        <span className="absolute inset-0 block overflow-hidden rounded-xs border border-foreground/10 bg-card [transform:translateZ(14px)]">
          <ProjectCover project={project} />
        </span>
        <span
          className={cn(
            "absolute inset-y-0 right-0 block w-7 brightness-75 [transform:translateX(50%)_rotateY(90deg)]",
            edge,
          )}
        />
        <span
          className={cn(
            "absolute inset-x-0 top-0 block h-7 brightness-125 [transform:translateY(-50%)_rotateX(90deg)]",
            edge,
          )}
        />
      </span>
    </button>
  );
}
