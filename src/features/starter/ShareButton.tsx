import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Draft } from '../../domain/schema';
import { shareUrl } from './shareLink';

/** Copies a link that contains the plan. Nothing is uploaded: the plan lives in the link itself. */
export function ShareButton({ draft, disabled }: { draft: Draft; disabled: boolean }) {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const onClick = () => {
    const url = shareUrl(window.location.href, draft);
    navigator.clipboard.writeText(url).then(
      () => {
        setState('copied');
      },
      () => {
        setState('failed');
      },
    );
  };
  return (
    <>
      <button type="button" className="btn btn-ghost" disabled={disabled} onClick={onClick}>
        {t('ui.share.button')}
      </button>
      <span className="sr-only" role="status">
        {state === 'copied' ? t('ui.share.copied') : state === 'failed' ? t('ui.share.copyFailed') : ''}
      </span>
      {state !== 'idle' && (
        <span className="small muted" aria-hidden="true">
          {state === 'copied' ? t('ui.share.copied') : t('ui.share.copyFailed')}
        </span>
      )}
    </>
  );
}
