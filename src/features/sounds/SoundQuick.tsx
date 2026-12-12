import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../app/Icon';
import { channelFor, setSoundPrefs, withChannel, type ActivityKind } from './soundPrefs';
import { useSoundPrefs } from './useSessionSound';
import './sounds.css';

/** Compact control for the Focus screen: on/off and a quick volume for the current activity kind. */
export function SoundQuick({ kind }: { kind: ActivityKind }) {
  const { t } = useTranslation();
  const prefs = useSoundPrefs();
  const id = useId();
  const channel = channelFor(prefs, kind);
  const name = channel.sound === 'off' ? t('ui.sounds.silence') : t(`ui.sounds.names.${channel.sound}`);
  return (
    <div className="snd-quick" role="group" aria-labelledby={id}>
      <button
        type="button"
        className="ibtn ibtn-o"
        aria-pressed={prefs.enabled}
        aria-label={t('ui.sounds.toggle')}
        title={t('ui.sounds.toggle')}
        onClick={() => { setSoundPrefs({ ...prefs, enabled: !prefs.enabled }); }}
      >
        <Icon name={prefs.enabled ? 'volume' : 'mute'} />
      </button>
      <span className="lab" id={id}>{prefs.enabled ? name : t('ui.sounds.off')}</span>
      <input
        type="range"
        className="snd-range"
        min={0}
        max={100}
        step={1}
        value={channel.volume}
        disabled={!prefs.enabled}
        aria-label={t('ui.sounds.volume')}
        onChange={(e) => { setSoundPrefs(withChannel(prefs, kind, { volume: Number(e.target.value) })); }}
      />
    </div>
  );
}
