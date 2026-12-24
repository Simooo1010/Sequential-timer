import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DraftActivity } from '../../domain/schema';
import { formatFocusTotal } from '../format';
import {
  DEFAULT_PROVIDER,
  DEFAULT_PROVIDER_INFO,
  PROVIDERS,
  AiError,
  detectProvider,
  providerInfo,
  type AiBackend,
  type AiPlan,
  type ProviderId,
} from './aiPlanner';

/**
 * Dialog flow: key (once) -> describe -> review -> Add or Replace.
 * Nothing is sent to the provider until the user presses Generate.
 */
export function AiPlanDialog({
  backend,
  hasSteps,
  onApply,
  onClose,
}: {
  backend: AiBackend;
  hasSteps: boolean;
  onApply: (plan: AiPlan, mode: 'add' | 'replace') => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  /** null while loading. */
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [provider, setProvider] = useState<ProviderId>(() => backend.selection()?.provider ?? DEFAULT_PROVIDER);
  const [model, setModel] = useState('');
  /** After the user picks a provider by hand, typing a key no longer changes it. */
  const [chosen, setChosen] = useState(false);
  const info = providerInfo(provider) ?? DEFAULT_PROVIDER_INFO;
  const saved = hasKey ? backend.selection() : null;
  const savedInfo = saved ? providerInfo(saved.provider) : undefined;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<AiPlan | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    backend.hasKey().then(setHasKey, () => {
      setHasKey(false);
    });
  }, [backend]);

  const close = () => ref.current?.close();
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(t(`ui.planning.ai.error.${e instanceof AiError ? e.code : 'network'}`));
    } finally {
      setBusy(false);
    }
  };

  const storeKey = () =>
    run(async () => {
      if (!keyInput.trim()) return;
      await backend.saveKey({
        provider: info.id,
        model: model.trim() || info.defaultModel,
        key: keyInput,
      });
      setHasKey(true);
      setKeyInput('');
    });
  const generate = () =>
    run(async () => {
      if (!text.trim()) return;
      setPlan(await backend.generate(text.trim(), () => crypto.randomUUID()));
    });

  const row = (a: DraftActivity) => (
    <li key={a.id}>
      <strong>{a.name}</strong> · {t(a.kind === 'break' ? 'ui.planning.ai.break' : 'ui.planning.ai.work')} · {formatFocusTotal(a.durationSeconds * 1000)}
    </li>
  );

  return (
    <dialog ref={ref} className="dlg" aria-labelledby={`${id}-title`} onClose={onClose}>
      <form
        noValidate
        className="stack lg"
        onSubmit={(e) => {
          e.preventDefault();
          if (hasKey === false) void storeKey();
          else if (hasKey && !plan) void generate();
        }}
      >
        <h2 className="h2" id={`${id}-title`}>
          {t('ui.planning.ai.label')}
        </h2>
        <p className="small muted">
          {savedInfo && saved
            ? t('ui.planning.ai.privacy', {
                provider: savedInfo.name,
                model: saved.model,
              })
            : hasKey
              ? t('ui.planning.ai.privacyUnknown')
              : t('ui.planning.ai.privacyChoose')}{' '}
          {t(backend.kind === 'account' ? 'ui.planning.ai.keyAccount' : 'ui.planning.ai.keyDevice')}
        </p>

        {hasKey === false && (
          <>
            <div className="fld">
              <label className="lbl" htmlFor={`${id}-provider`}>
                {t('ui.planning.ai.providerLabel')}
              </label>
              <select
                id={`${id}-provider`}
                className="inp"
                value={provider}
                onChange={(e) => {
                  setProvider(e.target.value as ProviderId);
                  setChosen(true);
                }}
              >
                {PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="fld">
              <label className="lbl" htmlFor={`${id}-key`}>
                {t('ui.planning.ai.keyLabel')}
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
                  const guess = detectProvider(e.target.value);
                  if (guess && !chosen) setProvider(guess);
                }}
              />
              <div className="hint" id={`${id}-key-hint`}>
                {t('ui.planning.ai.keyHint')}{' '}
                <a href={info.keysUrl} target="_blank" rel="noreferrer">
                  {info.keysHost}
                </a>
              </div>
            </div>
            <div className="fld">
              <label className="lbl" htmlFor={`${id}-model`}>
                {t('ui.planning.ai.modelLabel')}
              </label>
              <input
                id={`${id}-model`}
                className="inp"
                type="text"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={80}
                value={model}
                placeholder={info.defaultModel}
                onChange={(e) => {
                  setModel(e.target.value);
                }}
              />
              <div className="hint">{t('ui.planning.ai.modelHint')}</div>
            </div>
            {info.id === 'gemini' && backend.kind === 'device' && <p className="small muted">{t('ui.planning.ai.geminiBrowserNote')}</p>}
          </>
        )}

        {hasKey && !plan && (
          <div className="fld">
            <label className="lbl" htmlFor={`${id}-text`}>
              {t('ui.planning.ai.describe')}
            </label>
            <textarea
              id={`${id}-text`}
              className="inp"
              rows={4}
              maxLength={2000}
              value={text}
              placeholder={t('ui.planning.ai.placeholder')}
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
          </div>
        )}

        {plan && (
          <div className="stack">
            <p className="lbl">{t('ui.planning.ai.review')}</p>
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
          {hasKey && !plan && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                void run(async () => {
                  await backend.removeKey();
                  setHasKey(false);
                });
              }}
            >
              {t('ui.planning.ai.removeKey')}
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={close}>
            {t('ui.history.save.cancel')}
          </button>
          {hasKey === false && (
            <button type="submit" className="btn btn-primary" disabled={busy || !keyInput.trim()}>
              {t('ui.planning.ai.saveKey')}
            </button>
          )}
          {hasKey && !plan && (
            <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()}>
              {busy ? t('ui.planning.ai.generating') : t('ui.planning.ai.generate')}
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
                {t('ui.planning.ai.back')}
              </button>
              {hasSteps && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    onApply(plan, 'replace');
                    close();
                  }}
                >
                  {t('ui.planning.ai.replace')}
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onApply(plan, 'add');
                  close();
                }}
              >
                {t('ui.planning.ai.add')}
              </button>
            </>
          )}
        </div>
      </form>
    </dialog>
  );
}
