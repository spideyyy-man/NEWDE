import { useGT } from "gt-react";
import { MessageSquareIcon, TerminalIcon } from "lucide-react";
import type { ReactElement } from "react";

import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";

export type NewThreadKind = "chat" | "terminal";

/** Asks whether a new sidebar item is a chat or a terminal. Shift+click skips to a chat. */
export function NewThreadMenu(props: {
  readonly trigger: ReactElement;
  readonly onSelect: (kind: NewThreadKind, shiftKey: boolean) => void;
}) {
  const gt = useGT();
  return (
    <Menu
      onOpenChange={(open, details) => {
        if (!open || !(details.event instanceof MouseEvent) || !details.event.shiftKey) return;
        details.cancel();
        props.onSelect("chat", true);
      }}
    >
      <MenuTrigger render={props.trigger} />
      <MenuPopup align="end">
        <MenuItem onClick={() => props.onSelect("chat", false)}>
          <MessageSquareIcon aria-hidden />
          {gt("Chat", { $context: "kind of new sidebar item" })}
        </MenuItem>
        <MenuItem onClick={() => props.onSelect("terminal", false)}>
          <TerminalIcon aria-hidden />
          {gt("Terminal", { $context: "kind of new sidebar item" })}
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
