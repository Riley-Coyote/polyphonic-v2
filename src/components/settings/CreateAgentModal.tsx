import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal, Pill } from '@/components/ui/luca';
import { TextInput, TextArea } from '@/components/settings/FormControls';
import { useAgentSettingsStore, type AvatarColor } from '@/stores/agentSettingsStore';
import { useAuthStore } from '@/stores/authStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useToast } from '@/hooks/use-toast';
import { AVATAR_COLOR_OPTIONS, resolveAgentColor } from '@/lib/agentColors';
import { CHAT_MODEL_SELECT_OPTIONS } from '@/lib/chatRuntime';

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated?: (agentId: string) => void;
}

const MODELS = [...CHAT_MODEL_SELECT_OPTIONS];

const DEFAULT_NEW_AGENT_MODEL = 'anthropic/claude-opus-5.5';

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

export default function CreateAgentModal({ open, onClose, onCreated }: Props) {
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

  useEffect(() => {
    if (!open) reset();
  }, [open]);

  const handleClose = () => {
    reset();
    onClose();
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
    if (onCreated) {
      onCreated(res.id);
    } else {
      navigate(isDesktopShell ? `/agents/${res.id}` : `/settings/agents/${res.id}`);
    }
  };

  return (
    <Modal open={open} onClose={handleClose} title="New agent" width={560}>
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
          <Pill variant="ghost" size="sm" onClick={handleClose} disabled={submitting}>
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
