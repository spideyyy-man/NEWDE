import type {
  DesktopPermissionWidgetAction,
  DesktopPermissionWidgetState,
} from "@t3tools/contracts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
const isText = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 4_000;

/** Accept only actions represented by the current, enabled widget state. */
export function resolvePermissionWidgetAction(
  state: DesktopPermissionWidgetState | null,
  input: unknown,
): DesktopPermissionWidgetAction | null {
  if (!state?.enabled || !isRecord(input) || !isText(input.key)) return null;
  const item = state.items.find((candidate) => candidate.key === input.key);
  if (!item) return null;
  if (input.type === "open") return { type: "open", key: item.key };
  if (
    input.type === "respond" &&
    !item.busy &&
    isText(input.actionId) &&
    item.actions.some((action) => action.id === input.actionId)
  )
    return { type: "respond", key: item.key, actionId: input.actionId };
  return null;
}
