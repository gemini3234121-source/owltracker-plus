import { useMemo, useState } from "react";
import { MAX_NAME_LENGTH } from "../features/resources/logic";
import { dispatchOp, dispatchUserOp } from "../features/resources/actions";
import type { TokenView } from "../features/resources/types";
import { groupTokens, isVirtualId, type UserOp, type UserView } from "../features/resources/users";
import { useAppStore } from "../store/appStore";
import { useUsersStore } from "../store/usersStore";
import { t } from "../strings";
import { selectOnMap } from "./selectOnMap";
import { TextField } from "./TextField";
import { useUserViews } from "./useUserViews";

/** DM only: every user (real and virtual) with the tokens linked to them, plus the tokens nobody is linked to. */
export function UsersPanel() {
  const users = useUsersStore((s) => s.users);
  const registered = useUsersStore((s) => s.registered);
  const selection = useAppStore((s) => s.selection);
  const views = useUserViews();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");

  const groups = useMemo(() => groupTokens(views, registered), [views, registered]);
  const realPlayers = views.filter((v) => v.kind === "real");

  async function run(action: () => Promise<string | null>) {
    setError(null);
    try {
      const failure = await action();
      if (failure) setError(failure);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const sendUser = (op: UserOp) => run(async () => {
    const failure = await dispatchUserOp(op);
    return failure ? t.userFailure[failure] : null;
  });

  const bindSelected = (userId: string) =>
    run(async () => {
      for (const id of selection) {
        const failure = await dispatchOp(id, { kind: "assignUser", userId });
        if (failure) return t.failure[failure];
      }
      return null;
    });

  const unbind = (tokenId: string) =>
    run(async () => {
      const failure = await dispatchOp(tokenId, { kind: "assignUser", userId: null });
      return failure ? t.failure[failure] : null;
    });

  const setActive = (userId: string, tokenId: string | null) => sendUser({ kind: "setActive", userId, tokenId });

  return (
    <div className="stack">
      <label className="check">
        <input
          type="checkbox"
          checked={users.allowPlayerClaim}
          onChange={(e) => void sendUser({ kind: "setAllowClaim", allow: e.target.checked })}
        />
        {t.claimSwitch}
      </label>

      {views.length === 0 && <p className="note">{t.usersEmpty}</p>}
      {views.length > 0 && selection.length === 0 && <p className="note">{t.bindNeedSelection}</p>}

      {groups.byUser.map(({ user, tokens }) => (
        <UserCard
          key={user.id}
          user={user}
          tokens={tokens}
          activeTokenId={users.active.find((a) => a.userId === user.id)?.tokenId ?? null}
          selectionCount={selection.length}
          realPlayers={realPlayers}
          onBind={() => void bindSelected(user.id)}
          onUnbind={(tokenId) => void unbind(tokenId)}
          onActive={(tokenId) => void setActive(user.id, tokenId)}
          sendUser={sendUser}
        />
      ))}

      <TokenGroup title={t.groupDm} tokens={groups.dm} />
      <TokenGroup title={t.groupUnassigned} tokens={groups.unassigned} />
      <TokenGroup title={t.groupOrphaned} tokens={groups.orphaned} onUnbind={(id) => void unbind(id)} />

      <section className="card">
        <h3>{t.virtualTitle}</h3>
        <p className="note">{t.virtualHint}</p>
        <div className="row-line">
          <input
            className="field"
            type="text"
            aria-label={t.virtualPlaceholder}
            placeholder={t.virtualPlaceholder}
            maxLength={MAX_NAME_LENGTH}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && name.trim() !== "") {
                void sendUser({ kind: "createVirtual", name });
                setName("");
              }
            }}
          />
          <button
            type="button"
            className="primary"
            disabled={name.trim() === ""}
            onClick={() => {
              void sendUser({ kind: "createVirtual", name });
              setName("");
            }}
          >
            {t.virtualAdd}
          </button>
        </div>
      </section>

      {error && <p className="note warn">{error}</p>}
    </div>
  );
}

function TokenRow({ token, children }: { token: TokenView; children?: React.ReactNode }) {
  return (
    <div className="token-row">
      <button type="button" className="link token-name" title={t.selectOnMap} onClick={() => selectOnMap(token.id)}>
        {token.name || t.unnamed}
      </button>
      {children}
    </div>
  );
}

function TokenGroup({ title, tokens, onUnbind }: { title: string; tokens: TokenView[]; onUnbind?: (id: string) => void }) {
  if (tokens.length === 0) return null;
  return (
    <section className="card">
      <h3>
        {title} <span className="note">({tokens.length})</span>
      </h3>
      {tokens.map((token) => (
        <TokenRow key={token.id} token={token}>
          {onUnbind && (
            <button type="button" className="link" onClick={() => onUnbind(token.id)}>
              {t.unbind}
            </button>
          )}
        </TokenRow>
      ))}
    </section>
  );
}

function UserCard({
  user,
  tokens,
  activeTokenId,
  selectionCount,
  realPlayers,
  onBind,
  onUnbind,
  onActive,
  sendUser,
}: {
  user: UserView;
  tokens: TokenView[];
  activeTokenId: string | null;
  selectionCount: number;
  realPlayers: UserView[];
  onBind: () => void;
  onUnbind: (tokenId: string) => void;
  onActive: (tokenId: string | null) => void;
  sendUser: (op: UserOp) => Promise<void>;
}) {
  const virtual = isVirtualId(user.id);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [linking, setLinking] = useState(false);
  const [target, setTarget] = useState("");

  return (
    <section className="card">
      <div className="row-line">
        <span className={`dot ${user.online ? "online" : "offline"}`} style={{ ["--c" as string]: user.online ? "var(--heal)" : "var(--muted)" }} aria-hidden="true" />
        {virtual ? (
          <TextField
            label={t.virtualTitle}
            value={user.name}
            maxLength={MAX_NAME_LENGTH}
            onCommit={(next) => void sendUser({ kind: "renameVirtual", id: user.id, name: next })}
          />
        ) : (
          <strong className="user-name">
            {user.name}
            {!user.online && <span className="note"> {t.offlineSuffix}</span>}
          </strong>
        )}
        {virtual && <span className="badge">{t.virtualSuffix}</span>}
      </div>

      {tokens.length === 0 && <p className="note">{t.noTokens}</p>}
      {tokens.map((token) => (
        <TokenRow key={token.id} token={token}>
          <button
            type="button"
            className="step ghost"
            aria-pressed={activeTokenId === token.id}
            title={activeTokenId === token.id ? t.activeOn : t.activeOff}
            onClick={() => onActive(activeTokenId === token.id ? null : token.id)}
          >
            {activeTokenId === token.id ? "★" : "☆"}
          </button>
          <button type="button" className="link" onClick={() => onUnbind(token.id)}>
            {t.unbind}
          </button>
        </TokenRow>
      ))}

      <div className="footer">
        <button type="button" className="add" disabled={selectionCount === 0} onClick={onBind}>
          {t.bindSelected(selectionCount)}
        </button>
        {virtual && (
          <button type="button" className="icon-btn" title={t.linkReal} aria-label={t.linkReal} onClick={() => setLinking((v) => !v)}>
            🔗
          </button>
        )}
        {virtual && !confirmDelete && (
          <button type="button" className="icon-btn" title={t.remove} aria-label={t.remove} onClick={() => setConfirmDelete(true)}>
            🗑
          </button>
        )}
      </div>

      {virtual && confirmDelete && (
        <div className="row-line">
          <span className="note footer-text">{t.deleteVirtualNote}</span>
          <button type="button" className="danger" onClick={() => void sendUser({ kind: "deleteVirtual", id: user.id })}>
            {t.deleteVirtualConfirm}
          </button>
          <button type="button" onClick={() => setConfirmDelete(false)}>
            {t.cancel}
          </button>
        </div>
      )}

      {virtual && linking && (
        <div className="stack">
          <p className="note">{t.linkHint}</p>
          {realPlayers.length === 0 ? (
            <p className="note">{t.noRealPlayers}</p>
          ) : (
            <div className="row-line">
              <select className="field" value={target} aria-label={t.choosePlayer} onChange={(e) => setTarget(e.target.value)}>
                <option value="">{t.choosePlayer}</option>
                {realPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.online ? "" : ` ${t.offlineSuffix}`}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="primary"
                disabled={target === ""}
                onClick={() => void sendUser({ kind: "linkVirtual", virtualId: user.id, playerId: target })}
              >
                {t.linkConfirm}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
