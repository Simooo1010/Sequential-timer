import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DraftActivity } from "../../domain/schema";
import { formatFocusTotal } from "../format";
import {
  AI_MODEL,
  AI_PROVIDER,
  AiError,
  generatePlan,
  loadKey,
  removeKey,
  saveKey,
  type AiPlan,
} from "./aiPlanner";

/**
 * Dialog flow: key (once per device) -> describe -> review -> Add or Replace.
 * Nothing is sent until the user presses Generate.
 */
export function AiPlanDialog({
  hasSteps,
  onApply,
  onClose,
}: {
  hasSteps: boolean;
  onApply: (plan: AiPlan, mode: "add" | "replace") => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [key, setKey] = useState<string | null>(() => loadKey());
  const [keyInput, setKeyInput] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<AiPlan | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const close = () => ref.current?.close();

  const generate = async () => {
    if (!key || !text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setPlan(await generatePlan(text.trim(), key, () => crypto.randomUUID()));
    } catch (e) {
      setError(
        t(`ui.planning.ai.error.${e instanceof AiError ? e.code : "network"}`),
      );
    } finally {
      setBusy(false);
    }
  };

  const row = (a: DraftActivity) => (
    <li key={a.id}>
      <strong>{a.name}</strong> ·{" "}
      {t(a.kind === "break" ? "ui.planning.ai.break" : "ui.planning.ai.work")} ·{" "}
      {formatFocusTotal(a.durationSeconds * 1000)}
    </li>
  );

  return (
    <dialog
      ref={ref}
      className="dlg"
      aria-labelledby={`${id}-title`}
      onClose={onClose}
    >
      <form
        noValidate
        className="stack lg"
        onSubmit={(e) => {
          e.preventDefault();
          if (!key) {
            if (!keyInput.trim()) return;
            saveKey(keyInput);
            setKey(loadKey());
            setKeyInput("");
          } else if (!plan) void generate();
        }}
      >
        <h2 className="h2" id={`${id}-title`}>
          {t("ui.planning.ai.label")}
        </h2>
        <p className="small muted">
          {t("ui.planning.ai.privacy", {
            provider: AI_PROVIDER,
            model: AI_MODEL,
          })}
        </p>

        {!key && (
          <div className="fld">
            <label className="lbl" htmlFor={`${id}-key`}>
              {t("ui.planning.ai.keyLabel")}
            </label>
            <input
              id={`${id}-key`}
              className="inp"
              type="password"
              autoComplete="off"
              value={keyInput}
              aria-describedby={`${id}-key-hint`}
              onChange={(e) => {
                setKeyInput(e.target.value);
              }}
            />
            <div className="hint" id={`${id}-key-hint`}>
              {t("ui.planning.ai.keyHint")}{" "}
              <a
                href="https://console.groq.com/keys"
                target="_blank"
                rel="noreferrer"
              >
                console.groq.com
              </a>
            </div>
          </div>
        )}

        {key && !plan && (
          <div className="fld">
            <label className="lbl" htmlFor={`${id}-text`}>
              {t("ui.planning.ai.describe")}
            </label>
            <textarea
              id={`${id}-text`}
              className="inp"
              rows={4}
              maxLength={2000}
              value={text}
              placeholder={t("ui.planning.ai.placeholder")}
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
          </div>
        )}

        {plan && (
          <div className="stack">
            <p className="lbl">{t("ui.planning.ai.review")}</p>
            {plan.title && <p>{plan.title}</p>}
            <ol className="small">{plan.activities.map(row)}</ol>
          </div>
        )}

        {error && (
          <div className="err" role="alert">
            {error}
          </div>
        )}

        <div className="acts">
          {key && !plan && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                removeKey();
                setKey(null);
              }}
            >
              {t("ui.planning.ai.removeKey")}
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={close}>
            {t("ui.history.save.cancel")}
          </button>
          {!key && (
            <button type="submit" className="btn btn-primary">
              {t("ui.planning.ai.saveKey")}
            </button>
          )}
          {key && !plan && (
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !text.trim()}
            >
              {busy
                ? t("ui.planning.ai.generating")
                : t("ui.planning.ai.generate")}
            </button>
          )}
          {plan && (
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setPlan(null);
                }}
              >
                {t("ui.planning.ai.back")}
              </button>
              {hasSteps && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    onApply(plan, "replace");
                    close();
                  }}
                >
                  {t("ui.planning.ai.replace")}
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onApply(plan, "add");
                  close();
                }}
              >
                {t("ui.planning.ai.add")}
              </button>
            </>
          )}
        </div>
      </form>
    </dialog>
  );
}
