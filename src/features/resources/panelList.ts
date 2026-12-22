import { canViewToken, visibleResources, type Role } from "./permissions";
import type { TokenView } from "./types";

/**
 * The "show every token" list of the Token tab: selected tokens first (as the normal panel
 * would show them), then every other token that has at least one value this person may see.
 * `others` must already leave out tokens that are hidden on the map from this person.
 */
export function listAllTokens(role: Role | null, selected: readonly TokenView[], others: readonly TokenView[]): TokenView[] {
  const selectedIds = new Set(selected.map((token) => token.id));
  const rest = others
    .filter((token) => !selectedIds.has(token.id) && canViewToken(role, token.data) && visibleResources(role, token.data).length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, "th") || a.id.localeCompare(b.id));
  return [...selected, ...rest];
}
