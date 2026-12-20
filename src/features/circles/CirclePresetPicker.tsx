import { useId, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { CIRCLE_UI_PRESETS, type CircleUiPreset } from './presets';
import './CirclePanels.css';

export interface CirclePresetPickerProps {
  creating?: boolean;
  onCreateCircle: (preset: CircleUiPreset, customTitle: string) => Promise<void>;
}

export default function CirclePresetPicker({
  creating = false,
  onCreateCircle,
}: CirclePresetPickerProps) {
  const [selectedId, setSelectedId] = useState<CircleUiPreset['id']>('creative_studio');
  const [customTitle, setCustomTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const pickerVoiceId = useId();

  const selectedPreset =
    CIRCLE_UI_PRESETS.find((preset) => preset.id === selectedId) ?? CIRCLE_UI_PRESETS[0];

  async function handleLaunch() {
    if (busy || creating) return;
    setBusy(true);
    try {
      await onCreateCircle(selectedPreset, customTitle.trim() || selectedPreset.defaultTitle);
      setCustomTitle('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="circle-picker" aria-label="New Creative Circle">
      <div className="circle-picker__head">
        <h3 className="circle-picker__title">New Creative Circle</h3>
        <p className="circle-picker__sub">Persistent multi-mind studio</p>
      </div>

      <div className="circle-picker__grid" role="group" aria-label="Circle studio presets">
        {CIRCLE_UI_PRESETS.map((preset) => {
          const active = preset.id === selectedId;
          return (
            <button
              key={preset.id}
              type="button"
              className="circle-picker__card"
              aria-pressed={active}
              onClick={() => setSelectedId(preset.id)}
            >
              <span className="circle-picker__card-name">{preset.label}</span>
              <span className="circle-picker__card-desc">{preset.tagline}</span>
              <span className="circle-picker__card-roles">{preset.roleLabels.join(' · ')}</span>
            </button>
          );
        })}
      </div>

      <div className="circle-picker__launch-wrap">
        <p id={pickerVoiceId} className="circle-panel__voice ch-consent">
          <span className="circle-panel__voice-self">Circle room</span>
          <span className="circle-panel__voice-part">Only circle members</span>
          <span className="circle-panel__voice-part">private multi-mind studio</span>
        </p>
        <div className="circle-picker__launch">
          <input
            className="circle-panel__input"
            aria-describedby={pickerVoiceId}
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder={`${selectedPreset.defaultTitle} title…`}
            aria-label="Creative circle title"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleLaunch();
              }
            }}
          />
          <button
            type="button"
            className="circle-panel__btn circle-panel__btn--primary"
            disabled={busy || creating}
            onClick={() => void handleLaunch()}
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>{busy || creating ? 'Creating…' : 'Create circle'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
