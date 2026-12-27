import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { ProviderConnections } from '@/components/settings/ProviderConnections';
import { providerConnectionClient } from '@/lib/providerConnections';
import { OpenRouterConnection } from '@/components/settings/OpenRouterConnection';
import { openRouterSettingsClient } from '@/lib/openrouterSettings';
import { useSettingsStore } from '@/stores/settingsStore';
import { Toggle, SelectInput } from '@/components/settings/FormControls';
import { Section, InlinePill, Kbd } from '@/components/settings/Section';
import {
  ModelCard,
  ModelListControls,
} from '@/components/settings/ModelCard';
import {
  SettingsPage,
  AgentDot,
} from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import { CHAT_MODEL_OPTIONS, normalizeChatModelId } from '@/lib/chatRuntime';
import { formatModelDisplay } from '@/lib/agentRoomData';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import '@/styles/shell-secondary.css';

const SYNTHESIS_MODEL_OPTIONS = Array.from(
  new Map(CHAT_MODEL_OPTIONS.map((model) => [model.id, { value: model.id, label: model.name }])).values(),
);

export default function ModelsSettings() {
  const user = useAuthStore(s => s.user);
  const userId = user?.id;
  const defaultModel = useSettingsStore(s => s.default_model);
  const navigate = useNavigate();
  const connections = useMemo(() => userId ? providerConnectionClient(userId) : null, [userId]);
  const openRouter = useMemo(() => userId ? openRouterSettingsClient(userId) : null, [userId]);
  const [connectionRevision, setConnectionRevision] = useState(0);
  const [connectionNotice, setConnectionNotice] = useState<{ text: string; isError: boolean } | null>(null);
  const finishing = useRef(false);
  useEffect(() => {
    if (!connections || finishing.current) return;
    const parameters = new URLSearchParams(window.location.hash.slice(1));
    const ticket = parameters.get('provider_complete'), failure = parameters.get('provider_error');
    if (!ticket && !failure) return;
    // Completion tickets never remain in browser history, referers, or persistent browser storage.
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
    if (failure || !ticket?.match(/^[A-Za-z0-9_-]{43}$/)) {
      setConnectionNotice({ text: 'ChatGPT could not be connected. Please try sign-in again.', isError: true });
      return;
    }
    finishing.current = true;
    setConnectionNotice({ text: 'Finishing ChatGPT connection…', isError: false });
    connections.finishChatGPT(ticket)
      .then(() => {
        setConnectionNotice({ text: 'ChatGPT account connected. Choose an available model below.', isError: false });
        setConnectionRevision(x => x + 1);
      })
      .catch(error => setConnectionNotice({
        text: error instanceof Error ? error.message : 'Could not finish the ChatGPT connection.',
        isError: true,
      }))
      .finally(() => { finishing.current = false; });
  }, [connections]);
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
              settings · <span className="v">models</span>
            </span>
          </>
        ),
        right: (
          <>
            <span>{formatModelDisplay(defaultModel)}</span>
            <span>{time}</span>
          </>
        ),
      }}
    >
      <div className="poly-sec poly-sec--models">
      <div className="set-head">
        <div className="set-head-eye">
          <span className="num">§ 09 / 02</span>
          <span>·</span>
          <span className="v">Reasoning &amp; ensemble</span>
        </div>
        <h1 className="set-head-title">Models</h1>
        <p className="set-head-sub">
          Your connected model accounts, API keys, and reasoning models.
        </p>
      </div>

      <div className="set-body">
        <Section
          number="01"
          name="Billing & keys"
          title="How billing & keys work"
          desc="Polyphonic Plan Credits and bring-your-own-key (BYOK) accounts stay clearly separated."
        >
          <div className="poly-sec-plate poly-sec-plate--rows">
            <div className="set-row">
              <div className="set-row-copy">
                <div className="set-row-label">Polyphonic Plan Credits</div>
                <div className="set-row-desc">
                  Monthly plan allowances and top-ups (managed in{' '}
                  <Link to="/settings/account" className="connected-link">
                    Settings → Account
                  </Link>
                  ) cover frontier models across web and iMessage with no API key required.
                </div>
              </div>
            </div>
            <div className="set-row">
              <div className="set-row-copy">
                <div className="set-row-label">Bring your own key (BYOK)</div>
                <div className="set-row-desc">
                  Connect OpenRouter or Claude API below to bill your own provider directly. Threads stay pinned to the connection you choose and never silently fall back to another paid provider.
                </div>
              </div>
            </div>
          </div>
        </Section>

        {openRouter && <div className="set-section"><OpenRouterConnection key={userId} client={openRouter} onConversation={id => navigate(`/chat/${id}`)} onModelSaved={model => useSettingsStore.setState({ default_model: model })} /></div>}
        {connections && <div className="set-section">
          {connectionNotice && (
            <p
              role={connectionNotice.isError ? 'alert' : 'status'}
              className="poly-sec-notice"
              style={{
                marginBottom: 20,
                color: connectionNotice.isError
                  ? 'var(--red-accent, hsl(var(--destructive, 0 62% 48%)))'
                  : 'var(--text-secondary)',
              }}
            >
              {connectionNotice.text}
            </p>
          )}
          <ProviderConnections key={`${user?.id}:${connectionRevision}`} title="Other AI connections" description="Connect a provider directly, or use an available subscription connection." client={connections} onConversation={id => navigate(`/chat/${id}`)} />
        </div>}

        <ImageModelSection />
        <EnsembleSection />
      </div>
      </div>
    </SettingsPage>
  );
}

const OPENROUTER_IMAGE_MODELS = [
  { value: 'google/gemini-2.5-flash-image', label: 'Nano Banana (Gemini 2.5 Flash Image) · Fast, high quality' },
  { value: 'google/gemini-3.1-flash-image', label: 'Gemini 3.1 Flash Image · Fast, next generation' },
  { value: 'google/gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image (Preview) · Highest quality' },
];

const OPENAI_IMAGE_MODELS = [
  { value: 'gpt-image-1', label: 'OpenAI gpt-image-1 · Medium quality' },
  { value: 'gpt-image-2', label: 'OpenAI gpt-image-2 · High quality (slow, expensive)' },
];

function ImageModelSection() {
  const { image_provider, image_model, updateSetting } = useSettingsStore();
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const options = image_provider === 'openai' ? OPENAI_IMAGE_MODELS : OPENROUTER_IMAGE_MODELS;
  const setProvider = (next: 'openrouter' | 'openai') => {
    if (next === image_provider) return;
    updateSetting('image_provider', next);
    const defaultModel = next === 'openai' ? 'gpt-image-1' : 'google/gemini-2.5-flash-image';
    updateSetting('image_model', defaultModel);
  };

  return (
    <Section
      number="02"
      name="Image generation"
      title="Image model"
      desc="Default routes through OpenRouter (uses your connected OpenRouter key when set, otherwise Polyphonic credits). OpenAI image models use the workspace's managed OpenAI image route."
    >
      <div className="poly-sec-plate poly-sec-plate--rows">
        <div className="set-row">
          <div className="set-row-copy">
            <div className="set-row-label">Provider</div>
            <div className="set-row-desc">
              OpenRouter is the default. Choose OpenAI to use GPT Image models when available on your workspace.
            </div>
          </div>
          <div
            className={isDesktopShell ? 'set-row-control poly-seg-track' : 'set-row-control'}
            style={isDesktopShell ? undefined : { display: 'flex', gap: 6 }}
            role={isDesktopShell ? 'group' : undefined}
            aria-label={isDesktopShell ? 'Image provider' : undefined}
          >
            {(['openrouter', 'openai'] as const).map((p) => {
              const active = image_provider === p;
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setProvider(p)}
                  className={
                    isDesktopShell
                      ? 'poly-seg-btn'
                      : `set-btn compact${active ? ' primary' : ''}`
                  }
                >
                  {p === 'openrouter' ? 'OpenRouter' : 'OpenAI'}
                </button>
              );
            })}
          </div>
        </div>

        <div className={isDesktopShell ? 'set-row poly-sec-row-stack' : undefined} style={isDesktopShell ? undefined : { marginTop: 16 }}>
          <div
            className={isDesktopShell ? 'poly-sec-field-label' : undefined}
            style={
              isDesktopShell
                ? undefined
                : {
                    fontSize: 'var(--settings-mono-size)',
                    fontWeight: 'var(--weight-medium)',
                    color: 'var(--text-soft)',
                    letterSpacing: 'var(--track-folio)',
                    textTransform: 'uppercase',
                    marginBottom: 10,
                    fontFamily: 'var(--font-mono)',
                  }
            }
          >
            Model
          </div>
          <SelectInput
            value={image_model}
            onChange={(v) => updateSetting('image_model', v)}
            options={options}
            width="100%"
          />
          <div
            className={isDesktopShell ? 'poly-sec-caption' : undefined}
            style={
              isDesktopShell
                ? { marginTop: 0 }
                : {
                    fontSize: 'var(--settings-caption-size)',
                    fontWeight: 'var(--weight-book)',
                    color: 'var(--text-tertiary)',
                    marginTop: 8,
                    lineHeight: 1.55,
                    letterSpacing: 'var(--track-body-tight)',
                    fontFamily: 'var(--font-sans)',
                  }
            }
          >
            Used whenever the assistant calls the generate_image or edit_image tool.
          </div>
        </div>
      </div>
    </Section>
  );
}

function EnsembleSection() {
  const {
    multi_model_enabled,
    ensemble_models,
    synthesis_model,
    reasoning_effort,
    updateSetting,
  } = useSettingsStore();
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';

  const [query, setQuery] = useState('');

  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return CHAT_MODEL_OPTIONS;
    return CHAT_MODEL_OPTIONS.filter(
      (m) =>
        m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q),
    );
  }, [query]);

  const selectedSet = useMemo(
    () => new Set(ensemble_models.map((id) => normalizeChatModelId(id))),
    [ensemble_models],
  );

  // Selection is currently frozen — the codebase uses `ensemble_models` as a
  // fixed list of 3 slots. Until the new rotation system ships, we render
  // selection as read-only (clicking does not mutate state).
  const isSelected = (id: string) => selectedSet.has(id);
  const toggleSelected = (_id: string) => {
    // No-op until rotation system ships.
  };

  return (
    <>
      <Section
        number="03"
        name="Default behavior"
        title="When ensemble is armed"
        desc={
          <>
            The ensemble pill on the composer can be pre-armed by default or
            left for you to toggle per-message.
          </>
        }
      >
        <div className="poly-sec-plate poly-sec-plate--rows">
          <div className="set-row">
            <div className="set-row-copy">
              <div className="set-row-label">Default ensemble to on</div>
              <div className="set-row-desc">
                When on, every new message runs through the ensemble. Override
                per-message with <Kbd>⌘E</Kbd>.
              </div>
            </div>
            <div className="set-row-control">
              <Toggle
                on={multi_model_enabled}
                ariaLabel="Default ensemble to on"
                onChange={() =>
                  updateSetting('multi_model_enabled', !multi_model_enabled)
                }
              />
            </div>
          </div>
        </div>
      </Section>

      <Section
        number="04"
        name="Ensemble"
        title="Models in rotation"
        desc="The signature ensemble (Luca · Anima · Vektor) runs in the meantime. A richer model-rotation system with custom slots and persona presets is on the way."
        pill={<InlinePill variant="amber">Under construction</InlinePill>}
      >
        <div className="poly-sec-model-controls">
          <ModelListControls
            query={query}
            onQueryChange={setQuery}
            selectedCount={selectedSet.size}
            totalCount={CHAT_MODEL_OPTIONS.length}
          />
        </div>

        <div
          className="poly-sec-plate poly-sec-model-list"
          style={
            isDesktopShell
              ? undefined
              : {
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  opacity: 0.85,
                  pointerEvents: 'none',
                }
          }
        >
          {filteredModels.map((m) => (
            <ModelCard
              key={m.id}
              name={m.name}
              id={m.id}
              flags={m.flags}
              active={isSelected(m.id)}
              disabled
              onToggle={() => toggleSelected(m.id)}
            />
          ))}
        </div>

        <div
          className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--rows' : undefined}
          style={isDesktopShell ? { marginTop: 14 } : undefined}
        >
          <div className={isDesktopShell ? 'set-row poly-sec-row-stack' : undefined} style={isDesktopShell ? undefined : { marginTop: 24 }}>
            <div
              className={isDesktopShell ? 'poly-sec-field-label' : undefined}
              style={
                isDesktopShell
                  ? undefined
                  : {
                      fontSize: 'var(--settings-mono-size)',
                      fontWeight: 'var(--weight-medium)',
                      color: 'var(--text-soft)',
                      letterSpacing: 'var(--track-folio)',
                      textTransform: 'uppercase',
                      marginBottom: 10,
                      fontFamily: 'var(--font-mono)',
                    }
              }
            >
              Synthesis model
            </div>
            <SelectInput
              value={synthesis_model}
              onChange={(v) => updateSetting('synthesis_model', v)}
              options={SYNTHESIS_MODEL_OPTIONS}
              width="100%"
            />
            <div
              className={isDesktopShell ? 'poly-sec-caption' : undefined}
              style={
                isDesktopShell
                  ? { marginTop: 0 }
                  : {
                      fontSize: 'var(--settings-caption-size)',
                      fontWeight: 'var(--weight-book)',
                      color: 'var(--text-tertiary)',
                      marginTop: 8,
                      lineHeight: 1.55,
                      letterSpacing: 'var(--track-body-tight)',
                      fontFamily: 'var(--font-sans)',
                    }
              }
            >
              The model that synthesizes the final response from all ensemble
              outputs.
            </div>
          </div>

          <div className={isDesktopShell ? 'set-row' : undefined} style={isDesktopShell ? undefined : { marginTop: 24 }}>
            <div className={isDesktopShell ? 'set-row-copy' : undefined}>
              <div
                className={isDesktopShell ? 'set-row-label' : undefined}
                style={
                  isDesktopShell
                    ? undefined
                    : {
                        fontSize: 'var(--settings-mono-size)',
                        fontWeight: 'var(--weight-medium)',
                        color: 'var(--text-soft)',
                        letterSpacing: 'var(--track-folio)',
                        textTransform: 'uppercase',
                        marginBottom: 10,
                        fontFamily: 'var(--font-mono)',
                      }
                }
              >
                Default thinking effort
              </div>
              {isDesktopShell && (
                <div className="set-row-desc">
                  Controls how deeply reasoning models think before responding. Can
                  be overridden per-message in the chat input.
                </div>
              )}
            </div>
            <div
              className={isDesktopShell ? 'set-row-control poly-seg-track' : undefined}
              style={isDesktopShell ? undefined : { display: 'flex', gap: 6 }}
              role={isDesktopShell ? 'group' : undefined}
              aria-label={isDesktopShell ? 'Default thinking effort' : undefined}
            >
              {(['low', 'medium', 'high'] as const).map((level) => {
                const active = reasoning_effort === level;
                return (
                  <button
                    type="button"
                    key={level}
                    aria-pressed={active}
                    onClick={() => updateSetting('reasoning_effort', level)}
                    className={
                      isDesktopShell
                        ? 'poly-seg-btn'
                        : `set-btn compact${active ? ' primary' : ''}`
                    }
                  >
                    {level === 'low' ? 'Light' : level === 'medium' ? 'Medium' : 'Deep'}
                  </button>
                );
              })}
            </div>
            {!isDesktopShell && (
              <div
                style={{
                  fontSize: 'var(--settings-caption-size)',
                  fontWeight: 'var(--weight-book)',
                  color: 'var(--text-tertiary)',
                  marginTop: 8,
                  lineHeight: 1.55,
                  letterSpacing: 'var(--track-body-tight)',
                  fontFamily: 'var(--font-sans)',
                }}
              >
                Controls how deeply reasoning models think before responding. Can
                be overridden per-message in the chat input.
              </div>
            )}
          </div>
        </div>
      </Section>
    </>
  );
}
