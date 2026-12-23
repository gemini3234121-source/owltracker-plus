import { findFavorites, listAllTokens } from "../features/resources/panelList";
import { canClaimToken, canViewToken } from "../features/resources/permissions";
import type { TokenView } from "../features/resources/types";
import { useAppStore } from "../store/appStore";
import { useFavoritesStore } from "../store/favoritesStore";
import { useResourceStore } from "../store/resourceStore";
import { useUsersStore } from "../store/usersStore";
import { t } from "../strings";
import { TokenEditor } from "./TokenEditor";
import { useAllTokens } from "./useAllTokens";

const MAX_CARDS = 12;

/** The popover's Token tab: one editor per selected token, or per visible token when the DM chose "show all". */
export function TokenPanel() {
  const role = useAppStore((s) => s.role);
  const allowClaim = useUsersStore((s) => s.users.allowPlayerClaim);
  const sceneReady = useAppStore((s) => s.sceneReady);
  const selection = useAppStore((s) => s.selection);
  const tokens = useResourceStore((s) => s.tokens);
  const showAll = useResourceStore((s) => s.config.panelShowsAll);
  const { ids, belowSelected, toggle, setBelowSelected } = useFavoritesStore();
  // Favorites stay on screen without being selected, so they need the whole token list too.
  const everyToken = useAllTokens(showAll || ids.length > 0);

  if (!sceneReady) return <p className="note">{t.needScene}</p>;

  const usable = tokens.filter((token) => canViewToken(role, token.data) || canClaimToken(role, token, allowClaim));
  const favorites = findFavorites(role, ids, usable, everyToken);
  const favoriteIds = new Set(favorites.map((token) => token.id));
  const selectedIds = new Set(usable.map((token) => token.id));

  if (favorites.length === 0) {
    if (!showAll && selection.length === 0) return <p className="note">{t.emptySelection}</p>;
    if (usable.length === 0 && (!showAll || listAllTokens(role, usable, everyToken).length === 0)) {
      if (selection.length === 0) return <p className="note">{t.noTokensYet}</p>;
      return <p className="note">{role === "GM" ? t.emptySelection : t.playerNothing}</p>;
    }
  }

  // A favorite is listed once: in the favorites group, or with the selection when that goes first.
  const pinned = belowSelected ? favorites.filter((token) => !selectedIds.has(token.id)) : favorites;
  const selected = belowSelected ? usable : usable.filter((token) => !favoriteIds.has(token.id));
  const others = showAll
    ? listAllTokens(role, usable, everyToken).filter((token) => !selectedIds.has(token.id) && !favoriteIds.has(token.id))
    : [];
  // "Show all" has no limit: cutting it off would hide the very tokens the DM asked to see.
  const shown = showAll ? selected : selected.slice(0, MAX_CARDS);

  const card = (token: TokenView) => {
    const on = ids.includes(token.id);
    const label = on ? t.favoriteRemove : t.favoriteAdd;
    return (
      <article className="card" key={token.id}>
        <TokenEditor
          token={token}
          showName
          headerAction={
            <button type="button" className="step ghost fav" aria-pressed={on} aria-label={label} title={label} onClick={() => toggle(token.id)}>
              {on ? "★" : "☆"}
            </button>
          }
        />
      </article>
    );
  };
  const heading = (key: string, text: string) =>
    favorites.length > 0 ? (
      <h2 key={key} className="group-title">
        {text}
      </h2>
    ) : null;

  const favoriteGroup =
    favorites.length > 0
      ? [
          <div key="head-favorites" className="group-head">
            <h2>{t.favoritesTitle}</h2>
            <label className="check mini">
              <input type="checkbox" checked={belowSelected} onChange={(e) => setBelowSelected(e.target.checked)} />
              {t.favoritesBelow}
            </label>
          </div>,
          ...pinned.map(card),
        ]
      : [];
  const selectedGroup = [
    shown.length > 0 ? heading("head-selected", t.selectedTitle) : null,
    ...shown.map(card),
    selected.length > shown.length ? (
      <p key="more" className="note">
        {t.moreTokens(selected.length - shown.length)}
      </p>
    ) : null,
    !showAll && selection.length > 0 && usable.length === 0 ? (
      <p key="nothing" className="note">
        {role === "GM" ? t.emptySelection : t.playerNothing}
      </p>
    ) : null,
  ];

  // One flat list with stable keys, so a card keeps its open view when the order changes.
  return (
    <div className="stack">
      {belowSelected ? [...selectedGroup, ...favoriteGroup] : [...favoriteGroup, ...selectedGroup]}
      {others.length > 0 && heading("head-others", t.othersTitle)}
      {others.map(card)}
    </div>
  );
}
