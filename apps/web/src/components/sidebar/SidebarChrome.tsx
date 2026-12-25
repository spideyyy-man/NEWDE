import * as Schema from "effect/Schema";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BotIcon,
  ChartNoAxesColumnIcon,
  LayoutGridIcon,
  SquareKanbanIcon,
  BlocksIcon,
  FolderGit2Icon,
  BoxesIcon,
  ChevronRightIcon,
  HammerIcon,
  NotebookPenIcon,
  PuzzleIcon,
  SettingsIcon,
  UsersIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { T, useGT } from "gt-react";
import { memo, useState } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";

import { useAtomValue } from "@effect/atom-react";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { shortcutLabelForCommand } from "../../keybindings";
import {
  navigateHistory,
  useCanNavigateHistory,
  type HistoryDirection,
} from "../../navigationHistory";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { cn } from "../../lib/utils";
import { useQuietThreadShells } from "../../state/entities";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import {
  resolveEnvironmentIdentificationPillLabel,
  resolveSidebarStageBackdropVariant,
  SidebarStageBackdrop,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { groupBoardThreads } from "../board/AgentBoard.logic";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import {
  SidebarFooter,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from "../ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { glideMark } from "~/lib/glide";
import { observeResize } from "~/lib/observeResize";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
}: {
  isElectron: boolean;
}) {
  const stageLabel = useEnvironmentStageLabel();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const gt = useGT();
  const backdropVariant = resolveSidebarStageBackdropVariant(
    stageLabel,
    environmentIdentificationMode,
  );
  const pillLabel =
    environmentIdentificationMode === "pill"
      ? resolveEnvironmentIdentificationPillLabel(stageLabel)
      : null;

  return (
    <div
      className={cn(
        "relative flex h-[var(--workspace-topbar-height)] shrink-0 flex-row items-center gap-2 pr-3",
        isElectron && "drag-region",
      )}
    >
      {backdropVariant ? <SidebarStageBackdrop variant={backdropVariant} /> : null}
      <div className="relative top-[calc(var(--workspace-controls-top)-env(safe-area-inset-top))] z-10 ml-[calc(var(--workspace-controls-left)+1px-env(safe-area-inset-left))] flex shrink-0 items-center md:hidden">
        <SidebarTrigger
          variant={backdropVariant ? "media-navigation" : "ghost"}
          className="relative top-auto translate-y-0"
          aria-label={gt("Toggle main sidebar")}
        />
      </div>
      <div className="relative z-10 flex h-8 min-w-0 flex-1 flex-wrap content-start items-center gap-x-2 overflow-hidden py-0.5">
        <div className="flex shrink-0 items-center gap-1">
          <SidebarBrand onBackdrop={backdropVariant !== null} />
          {isElectron ? (
            <div className="hidden items-center md:flex">
              <HistoryNavigationButton direction="back" onBackdrop={backdropVariant !== null} />
              <HistoryNavigationButton direction="forward" onBackdrop={backdropVariant !== null} />
            </div>
          ) : null}
        </div>
        {pillLabel ? (
          <div className="ml-1 flex h-7 items-center">
            <Badge data-environment-identification="pill" size="sm" variant="secondary">
              {pillLabel}
            </Badge>
          </div>
        ) : null}
      </div>
    </div>
  );
});

export function SidebarBrandWidthProbe({
  isElectron,
  onWidthChange,
}: {
  isElectron: boolean;
  onWidthChange: (width: number) => void;
}) {
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max border-r border-transparent pr-3"
      ref={observeWidth}
    >
      <div className="ml-[var(--workspace-titlebar-content-left)] flex gap-1">
        <SidebarBrandMark onBackdrop={false} />
        {isElectron ? <div className="w-[calc(2*var(--workspace-titlebar-control-size))]" /> : null}
      </div>
    </div>
  );
}

function HistoryNavigationButton({
  direction,
  onBackdrop,
}: {
  direction: HistoryDirection;
  onBackdrop: boolean;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = useCanNavigateHistory(direction);
  const gt = useGT();
  const label = direction === "back" ? gt("Go back") : gt("Go forward");
  const shortcutLabel = shortcutLabelForCommand(
    keybindings,
    direction === "back" ? "navigation.back" : "navigation.forward",
  );
  const Icon = direction === "back" ? ArrowLeftIcon : ArrowRightIcon;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label={label}
            className={cn(
              "[-webkit-app-region:no-drag]",
              onBackdrop && "relative top-auto translate-y-0",
            )}
            disabled={!enabled}
            onClick={() => navigateHistory(direction)}
            size="icon-sm"
            variant={onBackdrop ? "media-navigation" : "ghost"}
          />
        }
      >
        <Icon className="size-3.5" />
      </TooltipTrigger>
      <TooltipPopup side="bottom">
        {label}
        {shortcutLabel ? ` (${shortcutLabel})` : ""}
      </TooltipPopup>
    </Tooltip>
  );
}

function SidebarBrand({ onBackdrop }: { onBackdrop: boolean }) {
  const gt = useGT();
  return (
    <Link
      aria-label={gt("Ah777 Code home")}
      className={cn(
        "relative z-10 ml-[var(--workspace-titlebar-content-left)] hidden h-7 w-fit min-w-0 shrink-0 items-center overflow-hidden rounded-md outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset md:flex",
        onBackdrop ? "text-white" : "text-foreground",
      )}
      to="/"
    >
      <SidebarBrandMark onBackdrop={onBackdrop} />
    </Link>
  );
}

function SidebarBrandMark({ onBackdrop }: { onBackdrop: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-baseline gap-1 text-sm font-medium tracking-tight">
      {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
      <span className="shrink-0 font-semibold">{"Ah777"}</span>
      <span
        className={cn(
          "truncate [text-box:trim-both_cap_alphabetic] supports-[text-box:trim-both_cap_alphabetic]:py-1",
          onBackdrop ? "text-white/70" : "text-muted-foreground",
        )}
      >
        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
        {"Code"}
      </span>
    </span>
  );
}

function SidebarPageLink({
  icon,
  label,
  hint,
  isActive,
  onClick,
  size,
  badge,
}: {
  icon: ReactNode;
  label: string;
  size?: "sm";
  badge?: ReactNode;
  /** Says what the page is for while the row is hovered or focused. */
  hint: string;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <SidebarMenuItem>
      <Tooltip>
        <TooltipTrigger
          render={
            <SidebarMenuButton
              aria-current={isActive ? "page" : undefined}
              isActive={isActive}
              onClick={onClick}
              size={size}
            >
              {icon}
              <span className="min-w-0 truncate">{label}</span>
              {badge}
            </SidebarMenuButton>
          }
        />
        <TooltipPopup side="right">
          {size === "sm" ? <span className="block font-medium">{label}</span> : null}
          {hint}
        </TooltipPopup>
      </Tooltip>
      {isActive ? (
        <span
          ref={glideMark}
          aria-hidden
          className="pointer-events-none absolute inset-y-2 left-0 w-0.5 rounded-full bg-primary"
        />
      ) : null}
    </SidebarMenuItem>
  );
}

/** How many chats wait for you, or else how many are working, so the board need not be opened to know. */
function BoardCount() {
  const gt = useGT();
  const columns = groupBoardThreads(useQuietThreadShells(), useNowMinute());
  const waiting = columns.needsYou.length;
  const count = waiting > 0 ? waiting : columns.working.length;
  if (count === 0) return null;
  return (
    <span
      key={`${waiting > 0} ${count}`}
      className={cn(
        "ms-auto min-w-5 shrink-0 rounded-full px-1.5 text-center text-xs leading-5 tabular-nums motion-safe:animate-welcome-pop",
        waiting > 0 ? "bg-warning/15 text-warning-foreground" : "bg-info/15 text-info-foreground",
      )}
    >
      <span className="sr-only">
        {waiting > 0
          ? gt("Needs you")
          : gt("Working", { $context: "board column of agents that are running" })}{" "}
      </span>
      {count}
    </span>
  );
}

/** The app's pages, listed above the chats so they scroll away with them. The main ones stay short. */
export const SidebarPageNav = memo(function SidebarPageNav() {
  const navigate = useNavigate();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebar();
  const pathname = useLocation({ select: (location) => location.pathname });
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [moreOpen, setMoreOpen] = useLocalStorage("sidebar-more-pages", false, Schema.Boolean);
  // The current page stays listed even while the rest are folded away.
  const onMorePage = [
    "/skills",
    "/apps",
    "/memory",
    "/agents",
    "/grid",
    "/pull-requests",
    "/issues",
    "/usage",
  ].includes(pathname);
  const [foldedOn, setFoldedOn] = useState<string | null>(null);
  const showMore = moreOpen || (onMorePage && foldedOn !== pathname);
  const toggleMore = () => {
    setMoreOpen(!showMore);
    setFoldedOn(showMore ? pathname : null);
  };
  const closeMobileSidebar = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  const handlePullRequestsClick = () => {
    closeMobileSidebar();
    void navigate({
      to: "/pull-requests",
      search: readPullRequestListPreferences(),
    });
  };
  const handleIssuesClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/issues", search: readIssueListPreferences() });
  };
  const handleUsageClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/usage" });
  };

  const handleAccountsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/accounts" });
  };

  const handleSkillsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/skills" });
  };

  const handleAppsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/apps" });
  };

  const handleMemoryClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/memory" });
  };

  const handleAgentsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/agents" });
  };

  const handleBuildClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/build" });
  };

  const handleProjectsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/projects", search: {} });
  };

  const handleGitHubClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/github", search: {} });
  };

  const handleBoardClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/board" });
  };

  const handleGridClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/grid" });
  };

  return (
    <SidebarGroup>
      <nav aria-label={gt("Pages")}>
        <SidebarMenu layout="dense">
          <SidebarPageLink
            icon={<HammerIcon />}
            label={gt("Build", { $context: "page where you start making something new" })}
            hint={gt("Turn an idea into a website or app")}
            isActive={pathname === "/build"}
            onClick={handleBuildClick}
          />
          <SidebarPageLink
            icon={<BoxesIcon />}
            label={gt("Projects")}
            hint={gt("See every project and who works on it")}
            isActive={pathname === "/projects"}
            onClick={handleProjectsClick}
          />
          <SidebarPageLink
            icon={<SquareKanbanIcon />}
            label={gt("Agent board")}
            hint={gt("See what is working, waiting for you or done")}
            badge={<BoardCount />}
            isActive={pathname === "/board"}
            onClick={handleBoardClick}
          />
          <SidebarPageLink
            icon={<FolderGit2Icon />}
            label="GitHub"
            hint={gt("See the repositories of all your accounts")}
            isActive={pathname === "/github"}
            onClick={handleGitHubClick}
          />
          <SidebarPageLink
            icon={<UsersIcon />}
            label={gt("Agents and accounts")}
            hint={gt("Connect agents and sign in")}
            isActive={pathname === "/accounts"}
            onClick={handleAccountsClick}
          />
        </SidebarMenu>
        <Collapsible open={showMore} onOpenChange={toggleMore}>
          <CollapsibleTrigger render={<SidebarMenuButton />}>
            <ChevronRightIcon
              className={cn(
                "transition-transform duration-200 motion-reduce:transition-none",
                showMore && "rotate-90",
              )}
            />
            <span>{gt("More", { $context: "shows the rest of the sidebar pages" })}</span>
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <SidebarMenu layout="grid">
              <SidebarPageLink
                size="sm"
                icon={<PuzzleIcon />}
                label={gt("Skills")}
                hint={gt("Teach every agent a new job")}
                isActive={pathname === "/skills"}
                onClick={handleSkillsClick}
              />
              <SidebarPageLink
                size="sm"
                icon={<BlocksIcon />}
                label={gt("Apps", { $context: "services such as Figma that agents can use" })}
                hint={gt("Let your agents use Figma, Notion and more")}
                isActive={pathname === "/apps"}
                onClick={handleAppsClick}
              />
              <SidebarPageLink
                size="sm"
                icon={<NotebookPenIcon />}
                label={gt("Memory", { $context: "what agents remember" })}
                hint={gt("What your agents remember")}
                isActive={pathname === "/memory"}
                onClick={handleMemoryClick}
              />
              <SidebarPageLink
                size="sm"
                icon={<BotIcon />}
                label={gt("Agent overview")}
                hint={gt("What each agent is doing now")}
                isActive={pathname === "/agents"}
                onClick={handleAgentsClick}
              />
              <SidebarPageLink
                size="sm"
                icon={<LayoutGridIcon />}
                label={gt("Agent grid")}
                hint={gt("Watch several chats side by side")}
                isActive={pathname === "/grid"}
                onClick={handleGridClick}
              />
              {pullRequestsSupported ? (
                <SidebarPageLink
                  size="sm"
                  icon={<PullRequestGlyph.pullRequest />}
                  label={gt("Pull requests")}
                  hint={gt("Review and merge code changes")}
                  isActive={pathname === "/pull-requests"}
                  onClick={handlePullRequestsClick}
                />
              ) : null}
              {issuesSupported ? (
                <SidebarPageLink
                  size="sm"
                  icon={<IssueGlyph.issue />}
                  label={gt("Issues", { $context: "sidebar link to the list of issues" })}
                  hint={gt("Bugs and tasks from your repositories")}
                  isActive={pathname === "/issues"}
                  onClick={handleIssuesClick}
                />
              ) : null}
              <SidebarPageLink
                size="sm"
                icon={<ChartNoAxesColumnIcon />}
                label={gt("Usage")}
                hint={gt("How much of each plan you have used")}
                isActive={pathname === "/usage"}
                onClick={handleUsageClick}
              />
            </SidebarMenu>
          </CollapsiblePanel>
        </Collapsible>
      </nav>
    </SidebarGroup>
  );
});

const SidebarUtilityMenu = memo(function SidebarUtilityMenu() {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebar();
  const isOnUtilityPage = useLocation({
    select: (location) => isSidebarUtilityPage(location.pathname),
  });
  const handleClick = () => {
    if (isMobile) setOpenMobile(false);
    void (isOnUtilityPage ? navigateToMainApp() : navigate({ to: "/settings" }));
  };

  return (
    <SidebarMenu className="flex-row items-center">
      <SidebarMenuItem className="min-w-0 flex-1">
        <SidebarMenuButton onClick={handleClick}>
          {isOnUtilityPage ? <ArrowLeftIcon /> : <SettingsIcon />}
          <span>{isOnUtilityPage ? <T>Back</T> : gt("Settings")}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarThreadUndoNotice />
      <SidebarUpdatePill />
    </SidebarMenu>
  );
});

export const SidebarChromeFooter = memo(function SidebarChromeFooter() {
  return (
    <SidebarFooter>
      <SidebarProviderUpdatePill />
      <SidebarUpdateArchitectureWarning />
      <SidebarUtilityMenu />
    </SidebarFooter>
  );
});
