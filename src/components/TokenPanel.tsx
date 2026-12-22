import { listAllTokens } from "../features/resources/panelList";
import { canClaimToken, canViewToken } from "../features/resources/permissions";
import { useAppStore } from "../store/appStore";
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
  const everyToken = useAllTokens(showAll);

  if (!sceneReady) return <p className="note">{t.needScene}</p>;
  if (!showAll && selection.length === 0) return <p className="note">{t.emptySelection}</p>;

  const usable = tokens.filter((token) => canViewToken(role, token.data) || canClaimToken(role, token, allowClaim));
  const list = showAll ? listAllTokens(role, usable, everyToken) : usable;
  if (list.length === 0) {
    if (selection.length === 0) return <p className="note">{t.noTokensYet}</p>;
    return <p className="note">{role === "GM" ? t.emptySelection : t.playerNothing}</p>;
  }

  // "Show all" has no limit: cutting it off would hide the very tokens the DM asked to see.
  const shown = showAll ? list : list.slice(0, MAX_CARDS);
  return (
    <div className="stack">
      {shown.map((token) => (
        <article className="card" key={token.id}>
          <TokenEditor token={token} showName />
        </article>
      ))}
      {list.length > shown.length && <p className="note">{t.moreTokens(list.length - shown.length)}</p>}
    </div>
  );
}
