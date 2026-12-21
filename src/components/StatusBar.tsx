import { useAppStore } from "../store/appStore";
import { t } from "../strings";

export function StatusBar() {
  const status = useAppStore((s) => s.status);
  const role = useAppStore((s) => s.role);
  const sceneReady = useAppStore((s) => s.sceneReady);

  if (status === "connecting") return <p className="note">{t.connecting}</p>;
  if (status === "unavailable") return <p className="note warn">{t.unavailable}</p>;

  return (
    <dl className="status">
      <div>
        <dt>{t.role}</dt>
        <dd>{role === "GM" ? t.roleGm : t.rolePlayer}</dd>
      </div>
      <div>
        <dt>{t.scene}</dt>
        <dd className={sceneReady ? "ok" : "warn"}>
          {sceneReady ? t.sceneReady : t.sceneNotReady}
        </dd>
      </div>
    </dl>
  );
}
