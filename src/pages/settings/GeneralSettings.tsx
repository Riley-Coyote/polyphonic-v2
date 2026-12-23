import { Link } from 'react-router-dom';
import { useSettingsStore } from '@/stores/settingsStore';
import {
  SelectInput,
  Toggle,
} from '@/components/settings/FormControls';
import { Section } from '@/components/settings/Section';
import {
  SettingsPage,
  AgentDot,
} from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import { RadioGroup } from '@/components/settings/FormControls';
import { CHAT_MODEL_SELECT_OPTIONS } from '@/lib/chatRuntime';
import '@/styles/shell-secondary.css';

const MODEL_OPTIONS = [...CHAT_MODEL_SELECT_OPTIONS];

const SYNTHESIS_OPTIONS = [
  {
    value: 'conversational',
    label: 'Conversational',
    hint: 'Warm, plain-language replies. The default.',
  },
  {
    value: 'technical',
    label: 'Technical',
    hint: 'Precise, code-fluent. Skips small talk.',
  },
  {
    value: 'creative',
    label: 'Creative',
    hint: 'Reaches for metaphor, plays with structure.',
  },
  {
    value: 'minimal',
    label: 'Minimal',
    hint: 'Shortest path to a useful answer.',
  },
];

export default function GeneralSettings() {
  const {
    stream_responses,
    show_thinking,
    auto_title,
    default_model,
    synthesis_style,
    updateSetting,
  } = useSettingsStore();

  const time = useClock();

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span>
              <AgentDot /> luca
            </span>
            <span>
              settings · <span className="v">general</span>
            </span>
          </>
        ),
        right: (
          <>
            <span>{default_model.split('/').pop() ?? default_model}</span>
            <span>{time}</span>
          </>
        ),
      }}
    >
      <div className="poly-sec poly-sec--general">
      <div className="set-head">
        <div className="set-head-eye">
          <span className="num">§ 09 / 01</span>
          <span>·</span>
          <span className="v">Default behavior</span>
        </div>
        <h1 className="set-head-title">General</h1>
        <p className="set-head-sub">
          Default model selection, synthesis style, and how responses are
          streamed back to you. New here? The guide explains the full app map.
        </p>
      </div>

      <div className="set-body">
        <Section
          number="01"
          name="Default model"
          title="Reasoning model"
          desc="The model used for new threads when no agent-specific override exists."
        >
          <SelectInput
            value={default_model}
            onChange={(v) => updateSetting('default_model', v)}
            options={MODEL_OPTIONS}
            width="100%"
          />
        </Section>

        <Section
          number="02"
          name="Synthesis style"
          title="Voice & register"
          desc="How responses sound. Affects tone, length, and structure across all agents."
        >
          <div className="poly-sec-radio-group">
            <RadioGroup
              ariaLabel="Synthesis style"
              options={SYNTHESIS_OPTIONS}
              value={synthesis_style}
              onChange={(v) => updateSetting('synthesis_style', v)}
            />
          </div>
        </Section>

        <Section
          number="03"
          name="Response behavior"
          title="Streaming & display"
          desc="How tokens render and threads are titled."
        >
          <div className="poly-sec-plate poly-sec-plate--rows">
            <div className="set-row">
              <div className="set-row-copy">
                <div className="set-row-label">Stream responses</div>
                <div className="set-row-desc">
                  Show tokens as they arrive rather than waiting for the full
                  response.
                </div>
              </div>
              <div className="set-row-control">
                <Toggle
                  on={stream_responses}
                  ariaLabel="Stream responses"
                  onChange={() => updateSetting('stream_responses', !stream_responses)}
                />
              </div>
            </div>
            <div className="set-row">
              <div className="set-row-copy">
                <div className="set-row-label">Show thinking</div>
                <div className="set-row-desc">
                  Display the model's internal reasoning when available.
                </div>
              </div>
              <div className="set-row-control">
                <Toggle
                  on={show_thinking}
                  ariaLabel="Show thinking"
                  onChange={() => updateSetting('show_thinking', !show_thinking)}
                />
              </div>
            </div>
            <div className="set-row">
              <div className="set-row-copy">
                <div className="set-row-label">Auto-title threads</div>
                <div className="set-row-desc">
                  Generate thread titles from the first message.
                </div>
              </div>
              <div className="set-row-control">
                <Toggle
                  on={auto_title}
                  ariaLabel="Auto-title threads"
                  onChange={() => updateSetting('auto_title', !auto_title)}
                />
              </div>
            </div>
          </div>
        </Section>

        <Section
          number="04"
          name="Guide"
          title="Need orientation?"
          desc="A practical map of Polyphonic, including API keys, agents, memory, Journal, Mind, Observer, import, and troubleshooting."
        >
          <Link className="set-btn" to="/settings/help">
            Open guide
          </Link>
        </Section>
      </div>
      </div>
    </SettingsPage>
  );
}
