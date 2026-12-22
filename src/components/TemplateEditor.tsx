import { useState } from "react";
import {
  MAX_NAME_LENGTH,
  addTemplate,
  canAddTemplate,
  createCustomTemplate,
  removeTemplate,
  setPanelShowsAll,
  setShowMapBars,
  updateTemplate,
} from "../features/resources/logic";
import { saveConfig } from "../features/resources/storage";
import type { ResourceConfig, ResourceTemplate } from "../features/resources/types";
import { useResourceStore } from "../store/resourceStore";
import { t } from "../strings";
import { NumberField } from "./NumberField";
import { ColorPicker } from "./ColorPicker";
import { TextField } from "./TextField";
import { TypePicker } from "./TypePicker";

type Patch = Parameters<typeof updateTemplate>[2];

/** DM only: the list of defaults offered when someone presses "+" on a token. */
export function TemplateEditor() {
  const config = useResourceStore((s) => s.config);
  const { resources, showMapBars, panelShowsAll } = config;
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // Always start from the newest stored config so two quick edits never overwrite each other.
  async function commit(change: (config: ResourceConfig) => ResourceConfig) {
    const next = change(useResourceStore.getState().config);
    await saveConfig(next);
    useResourceStore.getState().setConfig(next);
  }

  const update = (id: string, patch: Patch) => void run(() => commit((config) => updateTemplate(config, id, patch)));
  const remove = (id: string) => void run(() => commit((config) => removeTemplate(config, id)));
  const add = () =>
    void run(() =>
      commit((config) => {
        if (!canAddTemplate(config)) throw new Error(t.limitReached);
        return addTemplate(config, createCustomTemplate(`custom-${crypto.randomUUID().slice(0, 8)}`));
      }),
    );

  return (
    <div className="stack">
      <section className="card">
        <h3>{t.displayTitle}</h3>
        <div className="setting">
          <span className="label">{t.displayMap}</span>
          <div className="segmented" role="group" aria-label={t.displayMap}>
            <button type="button" aria-pressed={showMapBars} onClick={() => void run(() => commit((c) => setShowMapBars(c, true)))}>
              {t.mapAlways}
            </button>
            <button type="button" aria-pressed={!showMapBars} onClick={() => void run(() => commit((c) => setShowMapBars(c, false)))}>
              {t.mapHidden}
            </button>
          </div>
        </div>
        <div className="setting">
          <span className="label">{t.displayPanel}</span>
          <div className="segmented" role="group" aria-label={t.displayPanel}>
            <button type="button" aria-pressed={!panelShowsAll} onClick={() => void run(() => commit((c) => setPanelShowsAll(c, false)))}>
              {t.panelSelected}
            </button>
            <button type="button" aria-pressed={panelShowsAll} onClick={() => void run(() => commit((c) => setPanelShowsAll(c, true)))}>
              {t.panelAll}
            </button>
          </div>
        </div>
        <p className="note">{t.displayHint}</p>
      </section>
      <p className="note">{t.editorHint}</p>
      <p className="note warn">{t.hiddenWarning}</p>

      {resources.map((template) => (
        <PresetRow key={template.id} template={template} onUpdate={update} onRemove={remove} />
      ))}

      <button type="button" className="primary" onClick={add} disabled={!canAddTemplate(config)}>
        {t.addPreset}
      </button>
      {error && <p className="note warn">{error}</p>}
    </div>
  );
}

interface RowProps {
  template: ResourceTemplate;
  onUpdate: (id: string, patch: Patch) => void;
  onRemove: (id: string) => void;
}

function PresetRow({ template, onUpdate, onRemove }: RowProps) {
  const [confirming, setConfirming] = useState(false);
  const id = template.id;

  return (
    <article className="card">
      <div className="row-line">
        <TextField label={t.name} value={template.name} maxLength={MAX_NAME_LENGTH} onCommit={(name) => onUpdate(id, { name })} />
        {template.builtin ? (
          <span className="badge">{t.builtinBadge}</span>
        ) : confirming ? (
          <span className="confirm">
            <button type="button" className="danger" onClick={() => onRemove(id)}>
              {t.confirmRemovePreset}
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              {t.cancel}
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirming(true)}>
            {t.remove}
          </button>
        )}
      </div>

      <TypePicker value={template.type} onPick={(type) => onUpdate(id, { type })} />
      <ColorPicker value={template.color} onPick={(color) => onUpdate(id, { color })} />

      <div className="row-line">
        <span className="label">{t.defaults}</span>
        {template.type === "checkbox" ? (
          <label className="check">
            <input
              type="checkbox"
              checked={template.defaultCurrent > 0}
              onChange={(e) => onUpdate(id, { defaultCurrent: e.target.checked ? 1 : 0 })}
            />
            {t.startsTicked}
          </label>
        ) : (
          <>
            <NumberField
              value={template.defaultCurrent}
              label={`${template.name}: ${t.defaults} ${t.current}`}
              onCommit={(n) => n !== null && onUpdate(id, { defaultCurrent: n })}
            />
            {template.type === "bar" && (
              <>
                <span className="slash">/</span>
                <NumberField
                  value={template.defaultMax}
                  label={`${template.name}: ${t.defaults} ${t.maximum}`}
                  onCommit={(n) => n !== null && onUpdate(id, { defaultMax: n })}
                />
              </>
            )}
          </>
        )}
      </div>

      <label className="check">
        <input
          type="checkbox"
          checked={template.visibleToPlayers}
          onChange={(e) => onUpdate(id, { visibleToPlayers: e.target.checked })}
        />
        {t.presetVisible}
      </label>
    </article>
  );
}
