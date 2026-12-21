import { useState } from "react";
import { DicePanel } from "./components/DicePanel";
import { EnemiesPanel } from "./components/EnemiesPanel";
import { EnemyPlayerList } from "./components/EnemyPlayerList";
import { FloatingTextTest } from "./components/FloatingTextTest";
import { StatusBar } from "./components/StatusBar";
import { TemplateEditor } from "./components/TemplateEditor";
import { TokenPanel } from "./components/TokenPanel";
import { UsersPanel } from "./components/UsersPanel";
import { useDiceSync } from "./features/dice/useDiceSync";
import { useEnemiesSync } from "./features/enemies/useEnemiesSync";
import { canManageTemplates } from "./features/resources/permissions";
import { useResourceSync } from "./features/resources/useResourceSync";
import { useUsersSync } from "./features/resources/useUsersSync";
import { useObrBootstrap } from "./obr/useObrBootstrap";
import { useAppStore } from "./store/appStore";
import { t } from "./strings";

type Tab = "tokens" | "dice" | "players" | "enemies" | "resources" | "test";

const TABS: { id: Tab; label: string; gmOnly: boolean }[] = [
  { id: "tokens", label: t.tabTokens, gmOnly: false },
  { id: "dice", label: t.tabDice, gmOnly: false },
  { id: "players", label: t.tabPlayers, gmOnly: true },
  { id: "enemies", label: t.tabEnemies, gmOnly: true },
  { id: "resources", label: t.tabResources, gmOnly: true },
  { id: "test", label: t.tabTest, gmOnly: true },
];

export default function App() {
  useObrBootstrap();
  useResourceSync();
  useUsersSync(true);
  useEnemiesSync(true);
  useDiceSync();

  const status = useAppStore((s) => s.status);
  const role = useAppStore((s) => s.role);
  const [selected, setSelected] = useState<Tab>("tokens");

  const isGm = canManageTemplates(role);
  const visibleTabs = TABS.filter((entry) => isGm || !entry.gmOnly);
  const tab: Tab = visibleTabs.some((entry) => entry.id === selected) ? selected : "tokens";

  return (
    <main>
      {tab !== "dice" && (
        <header>
          <h1>{t.appName}</h1>
          <p className="note">{t.phase}</p>
        </header>
      )}
      <StatusBar />

      {status === "ready" && (
        <>
          {visibleTabs.length > 1 && (
            <div className="tabs" role="tablist">
              {visibleTabs.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === entry.id}
                  onClick={() => setSelected(entry.id)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          )}
          {tab === "tokens" && (
            <>
              <TokenPanel />
              <EnemyPlayerList />
            </>
          )}
          {tab === "dice" && <DicePanel />}
          {tab === "players" && <UsersPanel />}
          {tab === "enemies" && <EnemiesPanel />}
          {tab === "resources" && <TemplateEditor />}
          {tab === "test" && <FloatingTextTest />}
        </>
      )}
    </main>
  );
}
