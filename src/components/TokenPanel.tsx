import { canClaimToken, canViewToken } from "../features/resources/permissions";
import { useAppStore } from "../store/appStore";
import { useResourceStore } from "../store/resourceStore";
import { useUsersStore } from "../store/usersStore";
import { t } from "../strings";
import { TokenEditor } from "./TokenEditor";

const MAX_CARDS = 12;

/** The popover's Token tab: one editor per selected token. */
export function TokenPanel() {
  const role = useAppStore((s) => s.role);
  const allowClaim = useUsersStore((s) => s.users.allowPlayerClaim);
  const sceneReady = useAppStore((s) => s.sceneReady);
  const selection = useAppStore((s) => s.selection);
  const tokens = useResourceStore((s) => s.tokens);

  if (!sceneReady) return <p className="note">{t.needScene}</p>;
  if (selection.length === 0) return <p className="note">{t.emptySelection}</p>;

  const usable = tokens.filter((token) => canViewToken(role, token.data) || canClaimToken(role, token, allowClaim));
  if (usable.length === 0) return <p className="note">{role === "GM" ? t.emptySelection : t.playerNothing}</p>;

  const shown = usable.slice(0, MAX_CARDS);
  return (
    <div className="stack">
      {shown.map((token) => (
        <article className="card" key={token.id}>
          <TokenEditor token={token} showName />
        </article>
      ))}
      {usable.length > shown.length && <p className="note">{t.moreTokens(usable.length - shown.length)}</p>}
    </div>
  );
}
