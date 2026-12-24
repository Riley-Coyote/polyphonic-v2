import { useEffect, useState } from 'react';
import { Toggle } from '@/components/settings/FormControls';
import { Section } from '@/components/settings/Section';
import { SettingsPage, AgentDot } from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import { useSettingsStore } from '@/stores/settingsStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { VoicePicker, ELEVENLABS_VOICES } from '@/components/voice/VoicePicker';
import { formatModelDisplay } from '@/lib/agentRoomData';
import '@/styles/shell-secondary.css';

export default function VoiceSettings() {
  const time = useClock();
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const {
    default_model,
    default_voice_id,
    elevenlabs_agent_id,
    voice_autospeak,
    updateSetting,
  } = useSettingsStore();

  const [agentIdDraft, setAgentIdDraft] = useState(elevenlabs_agent_id ?? '');
  const [agentIdDirty, setAgentIdDirty] = useState(false);
  const [savingAgent, setSavingAgent] = useState(false);

  useEffect(() => {
    if (!agentIdDirty) {
      setAgentIdDraft(elevenlabs_agent_id ?? '');
    }
  }, [elevenlabs_agent_id, agentIdDirty]);

  const currentVoiceName = ELEVENLABS_VOICES.find((v) => v.id === default_voice_id)?.name ?? 'Custom';

  const saveAgentId = async () => {
    setSavingAgent(true);
    try {
      await updateSetting('elevenlabs_agent_id', agentIdDraft.trim() || null);
      setAgentIdDirty(false);
    } finally {
      setSavingAgent(false);
    }
  };

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span><AgentDot /> luca</span>
            <span>settings · <span className="v">voice & security</span></span>
          </>
        ),
        right: (
          <>
            <span>{formatModelDisplay(default_model)}</span>
            <span>{time}</span>
          </>
        ),
      }}
    >
      <div className="poly-sec poly-sec--voice">
      <div className="set-head">
        <div className="set-head-eye">
          <span className="num">§ 09 / 06</span>
          <span>·</span>
          <span className="v">Voice & security</span>
        </div>
        <h1 className="set-head-title">Voice</h1>
        <p className="set-head-sub">
          Choose a voice for Luca's replies, and connect an ElevenLabs Agent for true
          speech-to-speech conversations. Powered by ElevenLabs.
        </p>
      </div>

      <div className="set-body">
        <Section
          number="01"
          name="Voice-over"
          title="Default voice"
          desc="Used when Luca speaks their replies aloud. Each agent in Settings → Agents can override this with their own voice."
        >
          <div className="poly-sec-plate poly-sec-plate--rows">
            <div className="set-row">
              <div className="set-row-copy">
                <div className="set-row-label">Auto-speak replies</div>
                <div className="set-row-desc">
                  When on, finished assistant messages are read aloud automatically using the
                  voice below. Tools, memory, and your full agent config remain in effect.
                </div>
              </div>
              <div className="set-row-control">
                <Toggle
                  on={voice_autospeak}
                  ariaLabel="Auto-speak replies"
                  onChange={() => updateSetting('voice_autospeak', !voice_autospeak)}
                />
              </div>
            </div>

            <div className={isDesktopShell ? 'set-row poly-sec-row-stack' : 'set-row'} style={isDesktopShell ? undefined : { display: 'block' }}>
              <div className="set-row-copy" style={isDesktopShell ? undefined : { marginBottom: 16 }}>
                <div className="set-row-label">Voice — currently {currentVoiceName}</div>
                <div className="set-row-desc">Click a row to select, or Test to hear a sample.</div>
              </div>
              <VoicePicker
                value={default_voice_id}
                onChange={(id) => updateSetting('default_voice_id', id)}
              />
            </div>
          </div>
        </Section>

        <Section
          number="02"
          name="Live voice"
          title="ElevenLabs Conversational Agent"
          desc="For true real-time speech-to-speech with interruption and natural turn-taking. Create an Agent in your ElevenLabs dashboard, then paste the agent ID below. Note: live-mode calls run inside ElevenLabs and don't use your model config, Mnemos memory, Guardian, or tool calls — but transcripts are saved back to the conversation."
        >
          <div className="poly-sec-plate poly-sec-plate--rows">
            <div className={isDesktopShell ? 'set-row poly-sec-row-stack' : 'set-row'} style={isDesktopShell ? undefined : { display: 'block' }}>
              <div className="set-row-copy" style={isDesktopShell ? undefined : { marginBottom: 12 }}>
                <div className="set-row-label">Default Agent ID</div>
                <div className="set-row-desc">
                  Optional. Used when starting Live voice from any chat. Find this in your
                  ElevenLabs dashboard under Conversational AI → Agents.
                </div>
              </div>
              <div className={isDesktopShell ? 'poly-sec-inline-form' : undefined} style={isDesktopShell ? undefined : { display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  aria-label="Default ElevenLabs Agent ID"
                  value={agentIdDraft}
                  onChange={(e) => {
                    setAgentIdDraft(e.target.value);
                    setAgentIdDirty(true);
                  }}
                  placeholder="agent_xxxxxxxxxxxxxxxxxxxxxxxx"
                  spellCheck={false}
                  className={isDesktopShell ? 'poly-sec-input poly-sec-input--mono' : undefined}
                  style={
                    isDesktopShell
                      ? undefined
                      : {
                          flex: 1,
                          background: 'hsl(var(--background))',
                          border: '1px solid var(--border)',
                          borderRadius: 999,
                          padding: '8px 14px',
                          fontFamily: 'var(--font-mono)',
                          fontSize: 12,
                          color: 'hsl(var(--foreground))',
                          outline: 'none',
                        }
                  }
                />
                {(() => {
                  const saveDisabled = savingAgent || agentIdDraft.trim() === (elevenlabs_agent_id ?? '');
                  return (
                    <button
                      type="button"
                      className={isDesktopShell ? (saveDisabled ? 'set-btn' : 'set-btn primary') : 'voice-picker-test'}
                      onClick={saveAgentId}
                      disabled={saveDisabled}
                      style={
                        saveDisabled
                          ? {
                              opacity: 1,
                              background: 'hsl(var(--mn-hover, 0 0% 13%))',
                              color: 'hsl(var(--mn-ink-faint, 0 0% 56%))',
                              borderColor: 'transparent',
                              boxShadow: 'inset 0 0 0 1px hsl(var(--mn-ink, 0 0% 94%) / 0.12)',
                              cursor: 'default',
                            }
                          : undefined
                      }
                    >
                      {savingAgent ? 'Saving…' : 'Save'}
                    </button>
                  );
                })()}
              </div>
            </div>
          </div>
        </Section>

        <Section
          number="03"
          name="Connection"
          title="ElevenLabs"
          desc="Managed server-side by Polyphonic. Your key never leaves the server."
        >
          <div className="poly-sec-plate poly-sec-plate--rows">
            <div className="set-row">
              <div className="set-row-copy">
                <div className="set-row-label">Provisioning</div>
                <div className="set-row-desc">Voice synthesis is managed server-side for this workspace; no personal ElevenLabs key is required here.</div>
              </div>
              <div className="set-row-control">
                {isDesktopShell ? (
                  <span className="poly-sec-status">
                    Workspace-managed
                  </span>
                ) : (
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: 6,
                    padding: '4px 10px', borderRadius: 999,
                    background: 'hsl(var(--muted) / 0.4)',
                    fontSize: 11, letterSpacing: '0.04em', textTransform: 'uppercase',
                    color: 'hsl(var(--foreground))',
                  }}>
                    Workspace-managed
                  </span>
                )}
              </div>
            </div>
          </div>
        </Section>
      </div>
      </div>
    </SettingsPage>
  );
}
