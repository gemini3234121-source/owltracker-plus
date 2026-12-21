import { useState } from "react";
import { broadcastFloatingText } from "../features/floating-text/broadcast";
import type { FloatingTextKind } from "../obr/messages";
import { useAppStore } from "../store/appStore";
import { t } from "../strings";

interface TestCase {
  kind: FloatingTextKind;
  text: string;
}

// The buttons show exactly what will float beside the token.
const TEST_CASES: TestCase[] = [
  { kind: "damage", text: "-17" },
  { kind: "heal", text: "+8" },
  { kind: "blocked", text: "0" },
];

export function FloatingTextTest() {
  const status = useAppStore((s) => s.status);
  const sceneReady = useAppStore((s) => s.sceneReady);
  const selection = useAppStore((s) => s.selection);
  const [error, setError] = useState<string | null>(null);

  const canSend = status === "ready" && sceneReady && selection.length > 0;

  async function send({ kind, text }: TestCase) {
    setError(null);
    try {
      await Promise.all(
        selection.map((tokenId) => broadcastFloatingText({ tokenId, kind, text })),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <section>
      <h2>{t.testTitle}</h2>
      <p className="note">{t.testHint}</p>
      <p className="count">
        {status === "ready" && !sceneReady
          ? t.sceneWarning
          : selection.length === 0
            ? t.noSelection
            : t.selected(selection.length)}
      </p>
      <div className="tests">
        {TEST_CASES.map((testCase) => (
          <button
            key={testCase.kind}
            type="button"
            className={`test ${testCase.kind}`}
            disabled={!canSend}
            onClick={() => void send(testCase)}
          >
            <span className="num">{testCase.text}</span>
          </button>
        ))}
      </div>
      {error && <p className="note warn">{error}</p>}
    </section>
  );
}
