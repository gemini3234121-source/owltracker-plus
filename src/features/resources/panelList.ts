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

/**
 * This person's favorite tokens that are in the scene and that they may still see, in the order
 * they were starred. A selected token's data is preferred over the copy in `everyToken`.
 */
export function findFavorites(role: Role | null, ids: readonly string[], selected: readonly TokenView[], everyToken: readonly TokenView[]): TokenView[] {
  const byId = new Map<string, TokenView>();
  for (const token of everyToken) if (canViewToken(role, token.data)) byId.set(token.id, token);
  for (const token of selected) byId.set(token.id, token);
  return ids.flatMap((id) => {
    const token = byId.get(id);
    return token?.data ? [token] : [];
  });
}
