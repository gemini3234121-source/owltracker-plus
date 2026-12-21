import { useMemo } from "react";
import { canSelectEnemies, groupEnemies } from "../features/enemies/enemies";
import { useAppStore } from "../store/appStore";
import { useEnemiesStore } from "../store/enemiesStore";
import { t } from "../strings";
import { selectOnMap } from "./selectOnMap";

/**
 * A player the DM allowed to select enemies sees the Current Enemies here and can select them on
 * the map. Everyone else gets nothing (and their client is not even given the list: see useEnemiesSync).
 */
export function EnemyPlayerList() {
  const role = useAppStore((s) => s.role);
  const playerId = useAppStore((s) => s.playerId);
  const sceneReady = useAppStore((s) => s.sceneReady);
  const config = useEnemiesStore((s) => s.config);
  const tokens = useEnemiesStore((s) => s.tokens);
  const lists = useMemo(() => groupEnemies(config, tokens), [config, tokens]);

  if (role !== "PLAYER" || !sceneReady || !canSelectEnemies(config, role, playerId)) return null;

  return (
    <section className="card">
      <h3>{t.enemiesPlayerTitle}</h3>
      {lists.current.length === 0 ? (
        <p className="note">{t.enemiesPlayerEmpty}</p>
      ) : (
        <>
          <p className="note">{t.enemiesPlayerHint}</p>
          {lists.current.map((bucket) => (
            <div key={bucket.group?.id ?? "none"} className="bucket">
              {(bucket.group !== null || lists.current.length > 1) && (
                <p className="note bucket-title">
                  {bucket.group?.name ?? t.noGroupBucket} ({bucket.tokens.length})
                </p>
              )}
              {bucket.tokens.map((token) => (
                <div key={token.id} className="token-row">
                  <button type="button" className="link token-name" title={t.selectOnMap} onClick={() => selectOnMap(token.id)}>
                    {token.name || t.unnamed}
                  </button>
                </div>
              ))}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
