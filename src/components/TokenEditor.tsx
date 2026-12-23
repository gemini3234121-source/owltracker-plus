import { useState, type CSSProperties, type ReactNode } from "react";
import { MAX_NAME_LENGTH, FACTIONS, PALETTE, type TokenOp } from "../features/resources/logic";
import { canClaimToken, canEditToken, canSetActive, visibleResources } from "../features/resources/permissions";
import type { ResourceType, TokenResource, TokenResources, TokenView } from "../features/resources/types";
import type { UserOp, UserView } from "../features/resources/users";
import type { EnemyGroup } from "../features/enemies/enemies";
import { useAppStore, type PlayerRole } from "../store/appStore";
import { useEnemiesStore } from "../store/enemiesStore";
import { useResourceStore } from "../store/resourceStore";
import { useUsersStore } from "../store/usersStore";
import { t } from "../strings";
import { ColorPicker } from "./ColorPicker";
import { ResourceLine } from "./ResourceLine";
import { TextField } from "./TextField";
import { TypePicker } from "./TypePicker";
import { useTokenActions } from "./useTokenActions";
import { useUserViews, userNameOf } from "./useUserViews";

type View =
  | { kind: "list" }
  | { kind: "add" }
  | { kind: "custom" }
  | { kind: "settings" }
  | { kind: "edit"; resourceId: string };
type Send = (op: TokenOp) => Promise<boolean>;
type SendUser = (op: UserOp) => Promise<boolean>;

interface Props {
  token: TokenView;
  /** Show the token's name on top (the popover does; the token menu does not). */
  showName?: boolean;
  /** A control shown beside the name (the popover's favorite star). */
  headerAction?: ReactNode;
}

/**
 * Everything you can do with one token, as small views inside one narrow panel:
 * the list of values, the "+" list of presets, the "create your own" form, the edit form for
 * one value, and (DM only) the token's settings. Used by both the popover and the token's
 * right-click menu.
 */
export function TokenEditor({ token, showName = false, headerAction }: Props) {
  const role = useAppStore((s) => s.role);
  const playerId = useAppStore((s) => s.playerId);
  const gmOnline = useAppStore((s) => s.gmOnline);
  const allowClaim = useUsersStore((s) => s.users.allowPlayerClaim);
  const activeEntries = useUsersStore((s) => s.users.active);
  const userViews = useUserViews();
  const groups = useEnemiesStore((s) => s.config.groups);
  const { send, sendUser, error } = useTokenActions(token.id);
  const [view, setView] = useState<View>({ kind: "list" });
  const data = token.data;
  const back = () => setView({ kind: "list" });

  const title = showName ? (
    <div className="te-head">
      <h3 className="te-name">{token.name || t.unnamed}</h3>
      {data && headerAction}
    </div>
  ) : null;
  const warnings = (
    <>
      {role === "PLAYER" && !gmOnline && <p className="note warn">{t.noGmWarning}</p>}
      {error && <p className="note warn">{error}</p>}
    </>
  );

  if (!data) {
    if (!canClaimToken(role, token, allowClaim)) return <p className="note">{t.notRegistered}</p>;
    return (
      <div className="te">
        {title}
        <button type="button" className="wide primary" onClick={() => void send({ kind: "register" })}>
          {t.register}
        </button>
        {role === "PLAYER" && <p className="note">{t.registerHint}</p>}
        {warnings}
      </div>
    );
  }

  const editable = canEditToken(role, data);
  const isActive = data.userId !== null && activeEntries.some((a) => a.userId === data.userId && a.tokenId === token.id);

  if (view.kind === "add" && editable) {
    return (
      <div className="te">
        <AddView data={data} role={role} send={send} onBack={back} onCustom={() => setView({ kind: "custom" })} />
        {warnings}
      </div>
    );
  }

  if (view.kind === "custom" && editable) {
    return (
      <div className="te">
        <CustomView send={send} onBack={back} />
        {warnings}
      </div>
    );
  }

  if (view.kind === "settings" && role === "GM") {
    return (
      <div className="te">
        <SettingsView data={data} tokenId={token.id} isActive={isActive} users={userViews} groups={groups} send={send} sendUser={sendUser} onBack={back} />
        {warnings}
      </div>
    );
  }

  if (view.kind === "edit" && editable) {
    const resource = data.resources.find((r) => r.id === view.resourceId);
    if (resource) {
      return (
        <div className="te">
          <EditView resource={resource} role={role} send={send} onBack={back} />
          {warnings}
        </div>
      );
    }
  }

  const resources = visibleResources(role, data);
  return (
    <div className="te">
      {title}
      {data.userId !== null && (
        <p className="note bound">
          👤 {userNameOf(userViews, data.userId, playerId, t.you, t.unknownUser)}
          {isActive ? " ★" : ""}
        </p>
      )}
      {role === "GM" && data.faction === "enemy" && (
        <p className="note bound">{t.enemyBadge(data.inEncounter, groups.find((g) => g.id === data.groupId)?.name ?? null)}</p>
      )}
      {resources.map((resource) => (
        <ResourceLine
          key={resource.id}
          resource={resource}
          editable={editable}
          send={send}
          onEdit={() => setView({ kind: "edit", resourceId: resource.id })}
        />
      ))}
      {resources.length === 0 && <p className="note">{editable ? t.emptyOwn : t.emptyViewer}</p>}

      <ListFooter
        data={data}
        tokenId={token.id}
        role={role}
        editable={editable}
        canActivate={canSetActive(role, playerId, data) && role === "PLAYER"}
        isActive={isActive}
        playerId={playerId}
        send={send}
        sendUser={sendUser}
        onAdd={() => setView({ kind: "add" })}
        onSettings={() => setView({ kind: "settings" })}
      />
      {warnings}
    </div>
  );
}

function ViewHead({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="view-head">
      <button type="button" className="step ghost" onClick={onBack} aria-label={t.back}>
        ←
      </button>
      <strong>{title}</strong>
    </div>
  );
}

/**
 * One row under the list:
 *  - everyone who can edit: "+ add"
 *  - the DM: a "players can see" tick (only on DM-controlled tokens, since player-side tokens are always visible) and the settings button
 *  - a player on a token linked to them: "make this my active token"
 */
function ListFooter({
  data,
  tokenId,
  role,
  editable,
  canActivate,
  isActive,
  playerId,
  send,
  sendUser,
  onAdd,
  onSettings,
}: {
  data: TokenResources;
  tokenId: string;
  role: PlayerRole | null;
  editable: boolean;
  canActivate: boolean;
  isActive: boolean;
  playerId: string | null;
  send: Send;
  sendUser: SendUser;
  onAdd: () => void;
  onSettings: () => void;
}) {
  return (
    <div className="footer">
      {editable && (
        <button type="button" className="add" onClick={onAdd}>
          {t.addValue}
        </button>
      )}
      {canActivate && playerId !== null && (
        <button
          type="button"
          className="icon-btn"
          aria-pressed={isActive}
          title={isActive ? t.activeOn : t.activeOff}
          onClick={() => void sendUser({ kind: "setActive", userId: playerId, tokenId: isActive ? null : tokenId })}
        >
          {isActive ? t.activeShort : t.activeShortOff}
        </button>
      )}
      {role === "GM" && (
        <>
          {data.controller === "dm" && (
            <label className="check mini" title={t.shareWithPlayers}>
              <input
                type="checkbox"
                checked={data.sharedWithPlayers}
                onChange={(e) => void send({ kind: "setShared", shared: e.target.checked })}
              />
              {t.shareShort}
            </label>
          )}
          <button type="button" className="icon-btn" title={t.settings} aria-label={t.settings} onClick={onSettings}>
            ⚙
          </button>
        </>
      )}
    </div>
  );
}

/** DM only: who the token is linked to, which side it is on, its active status, and removing its data. */
function SettingsView({
  data,
  tokenId,
  isActive,
  users,
  groups,
  send,
  sendUser,
  onBack,
}: {
  data: TokenResources;
  tokenId: string;
  isActive: boolean;
  users: UserView[];
  groups: readonly EnemyGroup[];
  send: Send;
  sendUser: SendUser;
  onBack: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const known = data.userId === null || users.some((u) => u.id === data.userId);
  const optionLabel = (u: UserView) => `${u.name}${u.kind === "virtual" ? ` ${t.virtualSuffix}` : u.online ? "" : ` ${t.offlineSuffix}`}`;

  return (
    <>
      <ViewHead title={t.settings} onBack={onBack} />

      <label className="setting">
        <span className="label">{t.userLabel}</span>
        <select
          className="field"
          value={data.userId ?? ""}
          onChange={(e) => void send({ kind: "assignUser", userId: e.target.value === "" ? null : e.target.value })}
        >
          <option value="">{t.noUser}</option>
          {!known && data.userId !== null && <option value={data.userId}>{t.unknownUser}</option>}
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {optionLabel(u)}
            </option>
          ))}
        </select>
      </label>

      <div className="setting">
        <span className="label">{t.sideLabel}</span>
        <div className="segmented" role="group" title={t.sideHint}>
          <button type="button" aria-pressed={data.controller === "players"} onClick={() => void send({ kind: "setController", controller: "players" })}>
            {t.sidePlayers}
          </button>
          <button type="button" aria-pressed={data.controller === "dm"} onClick={() => void send({ kind: "setController", controller: "dm" })}>
            {t.sideDm}
          </button>
        </div>
      </div>

      <div className="setting">
        <span className="label">{t.factionLabel}</span>
        <div className="segmented" role="group" title={t.factionHint}>
          {FACTIONS.map((faction) => (
            <button key={faction} type="button" aria-pressed={data.faction === faction} onClick={() => void send({ kind: "setFaction", faction })}>
              {t.factionName[faction]}
            </button>
          ))}
        </div>
      </div>

      {data.faction === "enemy" && (
        <>
          <label className="check">
            <input type="checkbox" checked={data.inEncounter} onChange={(e) => void send({ kind: "setInEncounter", inEncounter: e.target.checked })} />
            {t.inEncounterLabel}
          </label>
          <label className="setting">
            <span className="label">{t.groupLabel}</span>
            <select
              className="field"
              value={groups.some((g) => g.id === data.groupId) ? (data.groupId as string) : ""}
              onChange={(e) => void send({ kind: "setGroup", groupId: e.target.value === "" ? null : e.target.value })}
            >
              <option value="">{t.noGroup}</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}

      {data.userId !== null && (
        <button
          type="button"
          className="wide"
          aria-pressed={isActive}
          onClick={() => void sendUser({ kind: "setActive", userId: data.userId as string, tokenId: isActive ? null : tokenId })}
        >
          {isActive ? t.activeOn : t.activeOff}
        </button>
      )}

      <div className="row-line">
        {confirming ? (
          <>
            <span className="note footer-text">{t.confirmUnregisterShort}</span>
            <button type="button" className="danger" onClick={() => void send({ kind: "unregister" })}>
              {t.confirmRemove}
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              {t.cancel}
            </button>
          </>
        ) : (
          <button type="button" className="link" onClick={() => setConfirming(true)}>
            🗑 {t.unregister}
          </button>
        )}
      </div>
    </>
  );
}

/** The "+" list: presets the DM defined (that this token does not have yet), then "create your own". */
function AddView({
  data,
  role,
  send,
  onBack,
  onCustom,
}: {
  data: TokenResources;
  role: PlayerRole | null;
  send: Send;
  onBack: () => void;
  onCustom: () => void;
}) {
  const templates = useResourceStore((s) => s.config.resources);
  const presets = templates.filter(
    (tpl) => (role === "GM" || tpl.visibleToPlayers) && !data.resources.some((r) => r.templateId === tpl.id),
  );

  return (
    <>
      <ViewHead title={t.addTitle} onBack={onBack} />
      {presets.map((tpl) => (
        <button
          key={tpl.id}
          type="button"
          className="preset"
          style={{ "--c": tpl.color } as CSSProperties}
          onClick={async () => {
            if (await send({ kind: "addFromTemplate", templateId: tpl.id })) onBack();
          }}
        >
          <span className="dot" aria-hidden="true" />
          <span className="line-name">{tpl.name}</span>
          <span className="tag">{t.typeLabel[tpl.type]}</span>
        </button>
      ))}
      {presets.length === 0 && <p className="note">{t.noPresets}</p>}
      <button type="button" className="preset" onClick={onCustom}>
        {t.createOwn}
      </button>
    </>
  );
}

/** Make a value of your own: a name, a type (bar / number counter / checkbox) and a color. */
function CustomView({ send, onBack }: { send: Send; onBack: () => void }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<ResourceType>("bar");
  const [color, setColor] = useState<string>(PALETTE[8]);

  return (
    <>
      <ViewHead title={t.customTitle} onBack={onBack} />
      <input
        className="field"
        type="text"
        aria-label={t.name}
        placeholder={t.namePlaceholder}
        maxLength={MAX_NAME_LENGTH}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <TypePicker value={type} onPick={setType} />
      <ColorPicker value={color} onPick={setColor} />
      <button
        type="button"
        className="wide primary"
        disabled={name.trim() === ""}
        onClick={async () => {
          if (await send({ kind: "addCustom", name, type, color })) onBack();
        }}
      >
        {t.confirmAdd}
      </button>
    </>
  );
}

/** Rename, recolor or delete one value. The DM can also hide it from players. */
function EditView({
  resource,
  role,
  send,
  onBack,
}: {
  resource: TokenResource;
  role: PlayerRole | null;
  send: Send;
  onBack: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const id = resource.id;

  return (
    <>
      <ViewHead title={`${t.editTitle} (${t.typeLabel[resource.type]})`} onBack={onBack} />
      <TextField
        value={resource.name}
        label={t.name}
        maxLength={MAX_NAME_LENGTH}
        onCommit={(name) => void send({ kind: "rename", resourceId: id, name })}
      />
      <ColorPicker value={resource.color} onPick={(color) => void send({ kind: "recolor", resourceId: id, color })} />
      {role === "GM" && (
        <label className="check">
          <input
            type="checkbox"
            checked={resource.visibleToPlayers}
            onChange={(e) => void send({ kind: "setResourceVisible", resourceId: id, visible: e.target.checked })}
          />
          {t.visibleToPlayersOne}
        </label>
      )}
      <div className="row-line">
        {confirming ? (
          <>
            <button
              type="button"
              className="danger"
              onClick={async () => {
                if (await send({ kind: "remove", resourceId: id })) onBack();
              }}
            >
              {t.confirmRemove}
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              {t.cancel}
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)}>
            {t.remove}
          </button>
        )}
      </div>
    </>
  );
}
