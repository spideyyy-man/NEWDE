import { useLocation, useNavigate } from "@tanstack/react-router";
import { LayoutGridIcon } from "lucide-react";
import { useGT } from "gt-react";
import { useEffect } from "react";

import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { isTerminalFocused } from "../../lib/terminalFocus";

// Popups, menus and dialogs own Escape while open; so do embedded previews.
const OWNS_ESCAPE = '[role="dialog"], [role="menu"], [role="listbox"], iframe, [data-popup-open]';

/** On a thread opened from the agent grid: a way back, by click or Escape. */
export function AgentGridReturn() {
  const gt = useGT();
  const navigate = useNavigate();
  const fromGrid = useLocation({ select: (location) => location.state.fromAgentGrid === true });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for Escape back to the grid
  useEffect(() => {
    if (!fromGrid) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        isCommandPaletteOpen() ||
        isTerminalFocused() ||
        (event.target instanceof Element && event.target.closest(OWNS_ESCAPE) !== null)
      )
        return;
      event.preventDefault();
      void navigate({ to: "/grid" });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fromGrid, navigate]);

  if (!fromGrid) return null;
  return (
    <button
      type="button"
      onClick={() => void navigate({ to: "/grid" })}
      className="fixed top-2 left-1/2 z-40 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border bg-background/95 px-3 py-1 text-xs shadow-sm [-webkit-app-region:no-drag] hover:bg-accent"
    >
      <LayoutGridIcon aria-hidden className="size-3.5" />
      {gt("Back to grid")}
      <kbd className="rounded border px-1 font-sans text-3xs text-muted-foreground">Esc</kbd>
    </button>
  );
}
