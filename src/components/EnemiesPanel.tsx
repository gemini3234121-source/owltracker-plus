import { useMemo, useState } from "react";
import { groupEnemies, type EnemyOp, type EnemyToken } from "../features/enemies/enemies";
import { applyEnemyOpNow } from "../features/enemies/storage";
import { dispatchOp } from "../features/resources/actions";
import { MAX_NAME_LENGTH, type TokenOp } from "../features/resources/logic";
import { useAppStore } from "../store/appStore";
import { useEnemiesStore } from "../store/enemiesStore";
import { t } from "../strings";
import { selectOnMap } from "./selectOnMap";
import { TextField } from "./TextField";
import { useUserViews } from "./useUserViews";

/**
 * DM only: the Current Enemies (by group), enemies that are not fighting right now, the enemy
 * groups, and which players may select or damage enemies.
 */
export function EnemiesPanel() {
  const config = useEnemiesStore((s) => s.config);
  const tokens = useEnemiesStore((s) => s.tokens);
  const selection = useAppStore((s) => s.selection);
  const sceneReady = useAppStore((s) => s.sceneReady);
  const views = useUserViews();
  const [error, setError] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);

  const lists = useMemo(() => groupEnemies(config, tokens), [config, tokens]);
  const currentCount = lists.current.reduce((sum, bucket) => sum + bucket.tokens.length, 0);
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

  /** The same operation on several tokens, one after another; stops at the first refusal. */
  const tokenOps = (ids: readonly string[], op: TokenOp) =>
    run(async () => {
      for (const id of ids) {
        const failure = await dispatchOp(id, op);
        if (failure) return t.failure[failure];
      }
      return null;
    });

  const enemyOp = (op: EnemyOp) =>
    run(async () => {
      const failure = await applyEnemyOpNow(op, { role: "GM" });
      return failure ? t.enemyFailure[failure] : null;
    });

  if (!sceneReady) return <p className="note">{t.needScene}</p>;

  return (
    <div className="stack">
      <section className="card">
        <h3>
          {t.enemiesCurrent} <span className="note">({currentCount})</span>
        </h3>
        {currentCount === 0 && <p className="note">{t.enemiesCurrentEmpty}</p>}
        {lists.current.map((bucket) => (
          <div key={bucket.group?.id ?? "none"} className="bucket">
            <p className="note bucket-title">
              {bucket.group?.name ?? t.noGroupBucket} ({bucket.tokens.length})
            </p>
            {bucket.tokens.map((token) => (
              <EnemyRow key={token.id} token={token} onGroup={(groupId) => void tokenOps([token.id], { kind: "setGroup", groupId })}>
                <button type="button" className="link" onClick={() => void tokenOps([token.id], { kind: "setInEncounter", inEncounter: false })}>
                  {t.enemyLeave}
                </button>
              </EnemyRow>
            ))}
          </div>
        ))}

        <div className="footer">
          <button type="button" className="add" disabled={selection.length === 0} onClick={() => void tokenOps(selection, { kind: "markEnemy" })}>
            {t.enemiesAddSelected(selection.length)}
          </button>
        </div>
        {selection.length === 0 && <p className="note">{t.enemiesNeedSelection}</p>}

        {currentCount > 0 &&
          (confirmEnd ? (
            <div className="row-line">
              <span className="note footer-text">{t.enemiesEndNote}</span>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  setConfirmEnd(false);
                  void tokenOps(
                    lists.current.flatMap((bucket) => bucket.tokens.map((token) => token.id)),
                    { kind: "setInEncounter", inEncounter: false },
                  );
                }}
              >
                {t.enemiesEndConfirm}
              </button>
              <button type="button" onClick={() => setConfirmEnd(false)}>
                {t.cancel}
              </button>
            </div>
          ) : (
            <div className="row-line">
              <button type="button" className="link" onClick={() => setConfirmEnd(true)}>
                {t.enemiesEnd}
              </button>
            </div>
          ))}
      </section>

      {lists.reserve.length > 0 && (
        <section className="card">
          <h3>
            {t.enemiesReserve} <span className="note">({lists.reserve.length})</span>
          </h3>
          <p className="note">{t.enemiesReserveHint}</p>
          {lists.reserve.map((token) => (
            <EnemyRow key={token.id} token={token} onGroup={(groupId) => void tokenOps([token.id], { kind: "setGroup", groupId })}>
              <button type="button" className="link" onClick={() => void tokenOps([token.id], { kind: "setInEncounter", inEncounter: true })}>
                {t.enemyJoin}
              </button>
              <button type="button" className="link" onClick={() => void tokenOps([token.id], { kind: "setFaction", faction: "neutral" })}>
                {t.enemyNotEnemy}
              </button>
            </EnemyRow>
          ))}
        </section>
      )}

      <GroupsCard tokens={tokens} onOp={(op) => void enemyOp(op)} />

      <section className="card">
        <h3>{t.permissionsTitle}</h3>
        <p className="note">{t.permissionsHint}</p>
        {realPlayers.length === 0 && <p className="note">{t.permissionsNone}</p>}
        {realPlayers.map((player) => {
          const grant = config.grants.find((g) => g.userId === player.id);
          return (
            <div key={player.id} className="token-row">
              <span className="token-name">
                {player.name}
                {!player.online && <span className="note"> {t.offlineSuffix}</span>}
              </span>
              <label className="check mini">
                <input
                  type="checkbox"
                  checked={grant?.select === true}
                  onChange={(e) => void enemyOp({ kind: "setGrant", userId: player.id, permission: "select", allowed: e.target.checked })}
                />
                {t.permSelect}
              </label>
              <label className="check mini" title={t.permDamageNote}>
                <input
                  type="checkbox"
                  checked={grant?.damage === true}
                  onChange={(e) => void enemyOp({ kind: "setGrant", userId: player.id, permission: "damage", allowed: e.target.checked })}
                />
                {t.permDamage}
              </label>
            </div>
          );
        })}
        {realPlayers.length > 0 && <p className="note">{t.permDamageNote}</p>}
      </section>

      <p className="note">{t.sceneEnemiesNote}</p>
      {error && <p className="note warn">{error}</p>}
    </div>
  );
}

function EnemyRow({ token, onGroup, children }: { token: EnemyToken; onGroup: (groupId: string | null) => void; children: React.ReactNode }) {
  const groups = useEnemiesStore((s) => s.config.groups);
  // A group that no longer exists (deleted while another scene was open) shows as "no group".
  const value = groups.some((g) => g.id === token.groupId) ? (token.groupId as string) : "";
  return (
    <div className="token-row">
      <button type="button" className="link token-name" title={t.selectOnMap} onClick={() => selectOnMap(token.id)}>
        {token.name || t.unnamed}
        {token.userId !== null && <span className="note"> {t.enemyOwned}</span>}
      </button>
      {groups.length > 0 && (
        <select className="field group-select" aria-label={t.groupLabel} value={value} onChange={(e) => onGroup(e.target.value === "" ? null : e.target.value)}>
          <option value="">{t.noGroup}</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      )}
      {children}
    </div>
  );
}

function GroupsCard({ tokens, onOp }: { tokens: readonly EnemyToken[]; onOp: (op: EnemyOp) => void }) {
  const groups = useEnemiesStore((s) => s.config.groups);
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);

  const add = () => {
    if (name.trim() === "") return;
    onOp({ kind: "createGroup", name });
    setName("");
  };

  return (
    <section className="card">
      <h3>{t.groupsTitle}</h3>
      <p className="note">{t.groupsHint}</p>
      {groups.map((group) => (
        <div key={group.id} className="stack tight">
          <div className="row-line">
            <TextField label={t.groupLabel} value={group.name} maxLength={MAX_NAME_LENGTH} onCommit={(next) => onOp({ kind: "renameGroup", id: group.id, name: next })} />
            <span className="badge">{t.groupCount(tokens.filter((token) => token.groupId === group.id).length)}</span>
            {deleting !== group.id && (
              <button type="button" className="icon-btn" title={t.remove} aria-label={t.remove} onClick={() => setDeleting(group.id)}>
                🗑
              </button>
            )}
          </div>
          {deleting === group.id && (
            <div className="row-line">
              <span className="note footer-text">{t.groupDeleteNote}</span>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  setDeleting(null);
                  onOp({ kind: "deleteGroup", id: group.id });
                }}
              >
                {t.confirmRemove}
              </button>
              <button type="button" onClick={() => setDeleting(null)}>
                {t.cancel}
              </button>
            </div>
          )}
        </div>
      ))}
      <div className="row-line">
        <input
          className="field"
          type="text"
          aria-label={t.groupPlaceholder}
          placeholder={t.groupPlaceholder}
          maxLength={MAX_NAME_LENGTH}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
          }}
        />
        <button type="button" className="primary" disabled={name.trim() === ""} onClick={add}>
          {t.groupAdd}
        </button>
      </div>
    </section>
  );
}
