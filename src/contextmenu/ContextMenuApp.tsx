import { StatusBar } from "../components/StatusBar";
import { TokenEditor } from "../components/TokenEditor";
import { useEnemiesSync } from "../features/enemies/useEnemiesSync";
import { canClaimToken, canViewToken } from "../features/resources/permissions";
import { useResourceSync } from "../features/resources/useResourceSync";
import { useUsersSync } from "../features/resources/useUsersSync";
import { useObrBootstrap } from "../obr/useObrBootstrap";
import { useAppStore } from "../store/appStore";
import { useResourceStore } from "../store/resourceStore";
import { useUsersStore } from "../store/usersStore";
import { t } from "../strings";

/**
 * The editor embedded in a token's right-click menu. The frame is only about 280px wide,
 * so it shows the same compact TokenEditor as the popover, for the first selected token.
 */
export function ContextMenuApp() {
  useObrBootstrap();
  useResourceSync();
  useUsersSync();
  useEnemiesSync();

  const status = useAppStore((s) => s.status);
  const role = useAppStore((s) => s.role);
  const allowClaim = useUsersStore((s) => s.users.allowPlayerClaim);
  const sceneReady = useAppStore((s) => s.sceneReady);
  const tokens = useResourceStore((s) => s.tokens);

  if (status !== "ready") {
    return (
      <div className="embed">
        <StatusBar />
      </div>
    );
  }
  if (!sceneReady) {
    return (
      <div className="embed">
        <p className="note">{t.needScene}</p>
      </div>
    );
  }

  const first = tokens.find((token) => canViewToken(role, token.data) || canClaimToken(role, token, allowClaim));
  if (!first) {
    return (
      <div className="embed">
        <p className="note">{role === "GM" ? t.emptySelection : t.playerNothing}</p>
      </div>
    );
  }

  return (
    <div className="embed">
      {/* key: switching to another token starts again from the list view */}
      <TokenEditor key={first.id} token={first} />
      {tokens.length > 1 && <p className="note cm-note">{t.menuMany(tokens.length)}</p>}
    </div>
  );
}
