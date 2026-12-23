import React, { useState } from 'react';
import { Pill } from '@/components/ui/luca';
import { resolveAgentColor } from '@/lib/agentColors';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';

const CLASSIC_AGENT_DOTS = new Set(['luca', 'vektor', 'anima']);

interface Props {
  agent: string;
  title: string;
  body: React.ReactNode;
  details?: string;
  status?: 'pending' | 'approved' | 'denied';
  busy?: boolean;
  error?: string;
  onApprove: (remember: boolean) => void;
  onDeny: () => void;
}

export default function PermissionInline({
  agent,
  title,
  body,
  details,
  status = 'pending',
  busy = false,
  error,
  onApprove,
  onDeny,
}: Props) {
  const [remember, setRemember] = useState(false);
  const [checkboxFocused, setCheckboxFocused] = useState(false);
  const avatarColor = useAgentSettingsStore(
    (s) => s.agents.find((a) => a.id === agent)?.avatar_color ?? null,
  );
  const resolved = status !== 'pending';
  const normalizedAgent = String(agent || 'luca').toLowerCase();
  const isClassicDot = CLASSIC_AGENT_DOTS.has(normalizedAgent);

  return (
    <div className="perm-inline" role="region" aria-label={title} data-status={status}>
      <header className="perm-inline-header">
        <span
          className={isClassicDot ? `perm-inline-agent-dot ${normalizedAgent}` : 'perm-inline-agent-dot'}
          style={isClassicDot ? undefined : { background: resolveAgentColor(avatarColor) }}
          aria-hidden="true"
        />
        <svg className="perm-inline-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 9v4" />
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <path d="M12 17h.01" />
        </svg>
        <span className="perm-inline-title">{title}</span>
      </header>
      <div className="perm-inline-body">{body}</div>
      {details && <div className="perm-inline-details">{details}</div>}
      {error && <div className="perm-inline-details error" role="alert">{error}</div>}
      {resolved && (
        <div className="perm-inline-resolution">
          {status === 'approved' ? 'Approved for this request.' : 'Denied for this request.'}
        </div>
      )}
      <div className="perm-inline-actions">
        {!resolved && (
          <>
            <label
              className={`perm-inline-remember${remember ? ' checked' : ''}`}
              style={{
                position: 'relative',
                opacity: busy ? 0.55 : undefined,
                cursor: busy ? 'not-allowed' : undefined,
              }}
            >
              <input
                type="checkbox"
                checked={remember}
                disabled={busy}
                onChange={(e) => setRemember(e.target.checked)}
                onFocus={() => setCheckboxFocused(true)}
                onBlur={() => setCheckboxFocused(false)}
                style={{
                  position: 'absolute',
                  opacity: 0,
                  width: 1,
                  height: 1,
                  margin: 0,
                  pointerEvents: 'none',
                }}
              />
              <span
                className="checkbox"
                aria-hidden="true"
                style={
                  checkboxFocused
                    ? { outline: '2px solid hsl(var(--mn-ink, 0 0% 90%) / 0.72)', outlineOffset: 2 }
                    : undefined
                }
              />
              <span>Remember for this thread</span>
            </label>
            <Pill variant="ghost" size="sm" onClick={onDeny} disabled={busy}>
              Deny
            </Pill>
            <Pill variant="primary" size="sm" onClick={() => onApprove(remember)} disabled={busy}>
              {busy ? 'Working…' : 'Approve'}
            </Pill>
          </>
        )}
      </div>
    </div>
  );
}
