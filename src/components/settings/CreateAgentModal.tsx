import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal, Pill } from '@/components/ui/luca';
import { TextInput, TextArea } from '@/components/settings/FormControls';
import { useAgentSettingsStore, type AvatarColor } from '@/stores/agentSettingsStore';
import { useAuthStore } from '@/stores/authStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useToast } from '@/hooks/use-toast';
import { AVATAR_COLOR_OPTIONS, resolveAgentColor } from '@/lib/agentColors';

interface Props {
  open: boolean;
  onClose: () => void;
}

const MODELS = [
  { value: 'moonshotai/kimi-k3', label: 'Kimi K3' },
  { value: 'moonshotai/kimi-k2.7-code', label: 'Kimi K2.7 Code' },
  { value: 'anthropic/claude-opus-4.8', label: 'Claude Opus 4.8' },
  { value: 'anthropic/claude-opus-4-7', label: 'Claude Opus 4.7' },
  { value: 'anthropic/claude-opus-4.6', label: 'Claude Opus 4.6' },
  { value: 'anthropic/claude-opus-4.5', label: 'Claude Opus 4.5' },
  { value: 'anthropic/claude-opus-4.1', label: 'Claude Opus 4.1' },
  { value: 'anthropic/claude-sonnet-4.6', label: 'Claude Sonnet 4.6' },
  { value: 'anthropic/claude-sonnet-4.5', label: 'Claude Sonnet 4.5' },
  { value: 'anthropic/claude-haiku-4.5', label: 'Claude Haiku 4.5' },
  { value: 'openai/gpt-5.5', label: 'GPT-5.5' },
  { value: 'openai/gpt-5.4', label: 'GPT-5.4' },
  { value: 'openai/gpt-5.4-mini', label: 'GPT-5.4 Mini' },
  { value: 'openai/gpt-5.1', label: 'GPT-5.1' },
  { value: 'google/gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro' },
  { value: 'google/gemini-3-flash-preview', label: 'Gemini 3 Flash' },
  { value: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  { value: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { value: 'x-ai/grok-4.20', label: 'Grok 4.20' },
  { value: 'deepseek/deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
  { value: 'deepseek/deepseek-v4-flash', label: 'DeepSeek V4 Flash' },
  { value: 'moonshotai/kimi-k2.6', label: 'Kimi K2.6' },
  { value: 'moonshotai/kimi-k2.5', label: 'Kimi K2.5' },
];

const DEFAULT_NEW_AGENT_MODEL = 'anthropic/claude-opus-4-7';

const ROLE_HINTS = ['custom', 'analyst', 'researcher', 'writer', 'coach', 'planner'];

const desktopFieldLabelStyle = {
  fontSize: '0.78125rem',
  fontWeight: 550,
  color: 'hsl(var(--mn-ink-muted))',
  textTransform: 'none',
  letterSpacing: '-0.004em',
  marginBottom: 6,
  fontFamily: 'var(--font-ui)',
} as const;

const fieldLabelStyle = {
  fontSize: 'var(--settings-mono-size)',
  fontWeight: 'var(--weight-medium)',
  color: 'var(--text-ghost)',
  textTransform: 'uppercase',
  letterSpacing: 'var(--track-folio)',
  marginBottom: 6,
  fontFamily: 'var(--font-mono)',
} as const;

export default function CreateAgentModal({ open, onClose }: Props) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const labelStyle = isDesktopShell ? desktopFieldLabelStyle : fieldLabelStyle;
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const { toast } = useToast();
  const createAgent = useAgentSettingsStore((s) => s.createAgent);

  const [name, setName] = useState('');
  const [role, setRole] = useState('custom');
  const [color, setColor] = useState<AvatarColor>('cream');
  const [model, setModel] = useState(DEFAULT_NEW_AGENT_MODEL);
  const [prompt, setPrompt] = useState('');
  const [voiceDescription, setVoiceDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const reset = () => {
    setName('');
    setRole('custom');
    setColor('cream');
    setModel(DEFAULT_NEW_AGENT_MODEL);
    setPrompt('');
    setVoiceDescription('');
  };

  const handleSubmit = async () => {
    if (!user) return;
    const trimmed = name.trim();
    if (!trimmed) {
      toast({ title: 'Name required', description: 'Give your agent a name.', variant: 'destructive' });
      return;
    }
    if (trimmed.length > 40) {
      toast({ title: 'Name too long', description: 'Keep it under 40 characters.', variant: 'destructive' });
      return;
    }
    if (prompt.length > 8000) {
      toast({ title: 'Prompt too long', description: 'Keep the system prompt under 8000 characters.', variant: 'destructive' });
      return;
    }

    setSubmitting(true);
    const res = await createAgent(user.id, {
      name: trimmed,
      role: role.trim() || 'custom',
      avatar_color: color,
      model,
      prompt,
      personality: { voice_description: voiceDescription },
    });
    setSubmitting(false);

    if (!res.ok || !res.id) {
      toast({ title: 'Could not create agent', description: res.error ?? 'Unknown error', variant: 'destructive' });
      return;
    }

    toast({ title: 'Agent created', description: `${trimmed} is ready.` });
    reset();
    onClose();
    navigate(`/settings/agents/${res.id}`);
  };

  return (
    <Modal open={open} onClose={onClose} title="New agent" width={560}>
      <div className="flex flex-col gap-5">
        {/* Name */}
        <div>
          <div style={labelStyle}>
            Name
          </div>
          <TextInput value={name} onChange={setName} placeholder="e.g. Atlas, Compass, Mira…" />
        </div>

        {/* Role + color */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 16 }}>
          <div>
            <div style={labelStyle}>
              Role
            </div>
            <input
              list="role-hints"
              type="text"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              style={{
                height: 40,
                width: '100%',
                background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--bg-surface)',
                border: isDesktopShell ? 'none' : '1px solid var(--border)',
                borderRadius: isDesktopShell ? 'var(--radius-md)' : 'var(--radius-sm)',
                padding: '0 12px',
                fontSize: 'var(--settings-body-size)',
                color: 'var(--text-primary)',
                fontFamily: 'var(--font-sans)',
                letterSpacing: 'var(--track-body)',
                outline: 'none',
                transition: isDesktopShell ? 'background 120ms ease, box-shadow 120ms ease' : undefined,
              }}
              onFocus={isDesktopShell ? (e) => {
                e.currentTarget.style.background = 'hsl(var(--mn-hover))';
                e.currentTarget.style.boxShadow = '0 0 0 1.5px hsl(var(--mn-ink) / 0.28)';
              } : undefined}
              onBlur={isDesktopShell ? (e) => {
                e.currentTarget.style.background = 'hsl(var(--mn-raised))';
                e.currentTarget.style.boxShadow = 'none';
              } : undefined}
            />
            <datalist id="role-hints">
              {ROLE_HINTS.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </div>
          <div>
            <div style={labelStyle}>
              Color
            </div>
            <div className="flex gap-2 items-center" style={{ height: 40 }}>
              {AVATAR_COLOR_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setColor(opt.value)}
                  aria-label={opt.label}
                  aria-pressed={color === opt.value}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    background: resolveAgentColor(opt.value),
                    border: isDesktopShell
                      ? 'none'
                      : (color === opt.value ? '2px solid var(--text-primary)' : '1px solid var(--border)'),
                    boxShadow: isDesktopShell && color === opt.value
                      ? '0 0 0 2px hsl(var(--mn-surface)), 0 0 0 3.5px hsl(var(--mn-ink) / 0.72)'
                      : undefined,
                    cursor: 'pointer',
                    transition: 'transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out)',
                    transform: color === opt.value ? 'scale(1.1)' : 'scale(1)',
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Model */}
        <div>
          <div style={labelStyle}>
            Model
          </div>
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            style={{
              height: 40,
              width: '100%',
              background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--bg-surface)',
              border: isDesktopShell ? 'none' : '1px solid var(--border)',
              borderRadius: isDesktopShell ? 'var(--radius-md)' : 'var(--radius-sm)',
              padding: '0 12px',
              fontSize: 'var(--settings-body-size)',
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-sans)',
              letterSpacing: 'var(--track-body)',
              cursor: 'pointer',
              outline: 'none',
              transition: isDesktopShell ? 'background 120ms ease, box-shadow 120ms ease' : undefined,
            }}
            onFocus={isDesktopShell ? (e) => {
              e.currentTarget.style.background = 'hsl(var(--mn-hover))';
              e.currentTarget.style.boxShadow = '0 0 0 1.5px hsl(var(--mn-ink) / 0.28)';
            } : undefined}
            onBlur={isDesktopShell ? (e) => {
              e.currentTarget.style.background = 'hsl(var(--mn-raised))';
              e.currentTarget.style.boxShadow = 'none';
            } : undefined}
          >
            {MODELS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        {/* System prompt */}
        <div>
          <div style={labelStyle}>
            System prompt
          </div>
          <TextArea
            value={prompt}
            onChange={setPrompt}
            placeholder="Describe how this agent thinks and responds. This becomes the system message at the top of every turn."
            rows={6}
          />
        </div>

        {/* Voice description (personality) */}
        <div>
          <div style={labelStyle}>
            Voice
          </div>
          <TextArea
            value={voiceDescription}
            onChange={setVoiceDescription}
            placeholder="Optional — describe tone, cadence, vocabulary."
            rows={3}
          />
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2" style={{ marginTop: 8 }}>
          <Pill variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Pill>
          <Pill variant="primary" size="sm" onClick={handleSubmit} disabled={submitting || !name.trim()}>
            {submitting ? 'Creating…' : 'Create agent'}
          </Pill>
        </div>
      </div>
    </Modal>
  );
}
