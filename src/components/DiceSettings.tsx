import { useState } from "react";
import { VISIBILITIES, type Visibility } from "../features/dice/dice";
import { changeDice } from "../features/dice/storage";
import { useDiceStore } from "../store/diceStore";
import { t } from "../strings";

/** DM only: who may roll and which visibility modes players may choose. */
export function DiceSettings() {
  const config = useDiceStore((s) => s.config);
  const [error, setError] = useState<string | null>(null);

  async function run(job: Promise<keyof typeof t.dice.failure | null>) {
    setError(null);
    try {
      const failure = await job;
      if (failure) setError(t.dice.failure[failure]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <section className="card">
      <h3>{t.dice.settingsTitle}</h3>
      <label className="check">
        <input type="checkbox" checked={config.playersMayRoll} onChange={(e) => void run(changeDice({ kind: "setPlayersMayRoll", value: e.target.checked }))} />
        {t.dice.playersMayRoll}
      </label>
      <fieldset className="check-group" disabled={!config.playersMayRoll}>
        <legend className="note">{t.dice.playerVisibilities}</legend>
        {VISIBILITIES.map((visibility) => (
          <label key={visibility} className="check" title={t.dice.visibilityHint[visibility]}>
            <input
              type="checkbox"
              checked={config.playerVisibilities.includes(visibility)}
              onChange={(e) => void run(changeDice({ kind: "setPlayerVisibility", visibility, allowed: e.target.checked }))}
            />
            {t.dice.visibilityName[visibility]}
          </label>
        ))}
      </fieldset>
      <label className="row-line">
        <span className="note">{t.dice.defaultVisibility}</span>
        <select
          className="field"
          value={config.defaultVisibility}
          onChange={(e) => void run(changeDice({ kind: "setDefaultVisibility", visibility: e.target.value as Visibility }))}
        >
          {VISIBILITIES.map((visibility) => (
            <option key={visibility} value={visibility}>
              {t.dice.visibilityName[visibility]}
            </option>
          ))}
        </select>
      </label>
      <p className="note">{t.dice.settingsHint}</p>
      {error && <p className="note warn">{error}</p>}
    </section>
  );
}
