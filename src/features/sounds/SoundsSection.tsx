import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { sharedSoundEngine } from './engine';
import {
  SOUND_IDS,
  getSoundPrefsSaved,
  setSoundPrefs,
  type ActivityKind,
  type SoundChoice,
  type SoundPrefs,
} from './soundPrefs';
import { useSoundPrefs } from './useSessionSound';
import './sounds.css';

/** "Sounds" section of Settings: background noise for work and for breaks. */
export function SoundsSection() {
  const { t } = useTranslation();
  const prefs = useSoundPrefs();
  const enabledLabel = useId();
  const sameLabel = useId();
  const [preview, setPreview] = useState<ActivityKind | null>(null);
  const change = (next: SoundPrefs) => { setSoundPrefs(next); };

  // The preview plays the chosen sound and volume even when the master switch is off. It stops when you leave.
  const previewChannel = preview ? (prefs.same ? prefs.work : prefs[preview]) : null;
  const previewSound = previewChannel?.sound ?? 'off';
  const previewVolume = previewChannel?.volume ?? 0;
  useEffect(() => {
    const engine = sharedSoundEngine();
    if (previewSound === 'off' || previewVolume === 0) engine.apply(null);
    else engine.apply({ sound: previewSound, volume: previewVolume });
  }, [previewSound, previewVolume]);
  useEffect(() => () => { sharedSoundEngine().apply(null); }, []);

  const kinds: ActivityKind[] = prefs.same ? ['work'] : ['work', 'break'];
  return (
    <section className="card" aria-labelledby={`${enabledLabel}-h`}>
      <h2 className="h2" id={`${enabledLabel}-h`}>{t('ui.sounds.title')}</h2>
      <p className="muted">{t('ui.sounds.lead')}</p>
      {!getSoundPrefsSaved() && <p className="small muted" role="status">{t('ui.settings.storageError')}</p>}
      <div className="sw">
        <div>
          <div className="t" id={enabledLabel}>{t('ui.sounds.enabled')}</div>
          <div className="d">{t('ui.sounds.enabledHint')}</div>
        </div>
        <button type="button" className="tg" role="switch" aria-checked={prefs.enabled} aria-labelledby={enabledLabel} onClick={() => { change({ ...prefs, enabled: !prefs.enabled }); }} />
      </div>
      <div className="sw">
        <div>
          <div className="t" id={sameLabel}>{t('ui.sounds.same')}</div>
          <div className="d">{t('ui.sounds.sameHint')}</div>
        </div>
        <button type="button" className="tg" role="switch" aria-checked={prefs.same} aria-labelledby={sameLabel} onClick={() => { change({ ...prefs, same: !prefs.same }); }} />
      </div>
      {kinds.map((kind) => {
        const channel = prefs[kind];
        const heading = prefs.same ? t('ui.sounds.everywhere') : t(kind === 'work' ? 'ui.sounds.work' : 'ui.sounds.break');
        const choices: SoundChoice[] = [...SOUND_IDS, 'off'];
        return (
          <div key={kind} className="snd-channel stack" role="group" aria-label={heading}>
            <h3 className="lab">{heading}</h3>
            <div className="chips">
              {choices.map((c) => (
                <button
                  key={c}
                  type="button"
                  className="chip"
                  aria-pressed={channel.sound === c}
                  onClick={() => { change({ ...prefs, [kind]: { ...channel, sound: c } }); }}
                >
                  {c === 'off' ? t('ui.sounds.silence') : t(`ui.sounds.names.${c}`)}
                </button>
              ))}
            </div>
            <div className="row snd-vol">
              <label className="small muted" htmlFor={`${enabledLabel}-${kind}`}>{t('ui.sounds.volume')}</label>
              <input
                id={`${enabledLabel}-${kind}`}
                type="range"
                className="snd-range"
                min={0}
                max={100}
                step={1}
                value={channel.volume}
                disabled={channel.sound === 'off'}
                onChange={(e) => { change({ ...prefs, [kind]: { ...channel, volume: Number(e.target.value) } }); }}
              />
              <span className="small muted snd-num">{channel.volume}</span>
              <button
                type="button"
                className="btn btn-link"
                aria-pressed={preview === kind}
                disabled={channel.sound === 'off'}
                onClick={() => { setPreview(preview === kind ? null : kind); }}
              >
                {t(preview === kind ? 'ui.sounds.stopPreview' : 'ui.sounds.preview')}
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
