import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useMemoryStore } from '@/stores/memoryStore';
import { useCognitiveStore } from '@/stores/cognitiveStore';
import { useMemoryCandidatesStore } from '@/stores/memoryCandidatesStore';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import {
  SectionTitle,
  SettingRow,
  Toggle,
  SelectInput,
  DangerButton,
  ConfirmDialog,
  GhostButton,
} from '@/components/settings/FormControls';
import MnemosStreamShell from './MnemosStreamShell';
import MemoryLocationSection from './MemoryLocationSection';
import { useAgentScopeStore } from '@/stores/agentScopeStore';

type DreamFreq = 'hourly' | '6h' | 'daily' | 'weekly';

interface MemorySettings {
  mnemos_enabled: boolean;
  full_cognition_enabled: boolean;
  decay_rate: number;
  dream_frequency: DreamFreq;
  consolidation_enabled: boolean;
  softening_enabled: boolean;
  softening_dry_run: boolean;
}

const DEFAULTS: MemorySettings = {
  mnemos_enabled: true,
  full_cognition_enabled: true,
  decay_rate: 50,
  dream_frequency: 'daily',
  consolidation_enabled: true,
  softening_enabled: false,
  softening_dry_run: true,
};

/**
 * Memory settings panel — Mnemos knobs persisted to `memory_settings`.
 * Decay/consolidation/dream frequency are read by the mnemos cron edge
 * functions to gate per-user processing.
 */
export default function MemorySettingsPanel() {
  const user = useAuthStore((s) => s.user);
  const activeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const activeAgentName = useAgentScopeStore((s) => s.availableAgents.find((a) => a.id === s.activeAgentId)?.name ?? 'Luca');
  const navigate = useNavigate();
  const [settings, setSettings] = useState<MemorySettings>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetText, setResetText] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetInputFocused, setResetInputFocused] = useState(false);
  const dirtyRef = useRef(false);
  const resetModalRef = useRef<HTMLDivElement>(null);
  const resetInputRef = useRef<HTMLInputElement>(null);
  const resetTitleId = useId();
  const resetDescId = useId();

  useDialogFocus({
    active: showResetModal,
    containerRef: resetModalRef,
    initialFocusRef: resetInputRef,
    onEscape: () => {
      if (!resetting) {
        setShowResetModal(false);
        setResetText('');
      }
    },
  });

  // Load settings from backend
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setLoaded(false);
    dirtyRef.current = false;
    (async () => {
      const { data } = await supabase
        .from('memory_settings')
        .select('mnemos_enabled, full_cognition_enabled, decay_rate, dream_frequency, consolidation_enabled, softening_enabled, softening_dry_run')
        .eq('user_id', user.id)
        .maybeSingle();
      if (cancelled) return;
      if (data) {
        setSettings({
          mnemos_enabled: data.mnemos_enabled ?? DEFAULTS.mnemos_enabled,
          full_cognition_enabled: data.full_cognition_enabled ?? DEFAULTS.full_cognition_enabled,
          decay_rate: data.decay_rate ?? DEFAULTS.decay_rate,
          dream_frequency: (data.dream_frequency as DreamFreq) ?? DEFAULTS.dream_frequency,
          consolidation_enabled: data.consolidation_enabled ?? DEFAULTS.consolidation_enabled,
          softening_enabled: data.softening_enabled ?? DEFAULTS.softening_enabled,
          softening_dry_run: data.softening_dry_run ?? DEFAULTS.softening_dry_run,
        });
      } else {
        // Row should exist via trigger but backfill defensively
        await supabase.from('memory_settings').insert({ user_id: user.id, ...DEFAULTS });
      }
      dirtyRef.current = false;
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Persist on user-initiated change only (debounced)
  useEffect(() => {
    if (!user || !loaded || !dirtyRef.current) return;
    const t = window.setTimeout(async () => {
      if (!dirtyRef.current) return;
      setSaving(true);
      const { error } = await supabase
        .from('memory_settings')
        .upsert({ user_id: user.id, ...settings }, { onConflict: 'user_id' });
      if (error) {
        toast.error('Could not save memory settings', { description: error.message });
      } else {
        dirtyRef.current = false;
      }
      setSaving(false);
    }, 400);
    return () => window.clearTimeout(t);
  }, [user, loaded, settings]);

  const update = <K extends keyof MemorySettings>(key: K, value: MemorySettings[K]) => {
    if (!loaded) return;
    dirtyRef.current = true;
    setSettings((s) => ({ ...s, [key]: value }));
  };

  const clearAll = async () => {
    if (!user) return;
    setClearing(true);
    const tables = [
      'memory_events',
      'thought_stream',
      'cognitive_state',
      'engrams',
      'connections',
      'beliefs',
    ] as const;
    const results = await Promise.allSettled(
      tables.map((table) =>
        supabase.from(table).delete().eq('user_id', user.id).eq('agent_id', activeAgentId),
      ),
    );
    const failedTables: string[] = [];
    results.forEach((res, idx) => {
      if (res.status === 'rejected' || res.value?.error) {
        failedTables.push(tables[idx]);
      }
    });

    await Promise.allSettled([
      useMemoryStore.getState().loadAll(user.id, activeAgentId, true),
      useCognitiveStore.getState().load(user.id, activeAgentId),
      useCognitiveStore.getState().loadMindData(user.id, activeAgentId),
      useMemoryCandidatesStore.getState().load(user.id, activeAgentId),
    ]);

    if (failedTables.length > 0) {
      toast.error('Could not clear every memory table', {
        description: `Failed: ${failedTables.join(', ')}`,
      });
    } else {
      toast.success('Memory cleared', {
        description: `Cleared live mind state for ${activeAgentName}.`,
      });
    }
    setClearing(false);
    setShowClearConfirm(false);
  };

  const resetCognition = async () => {
    if (!user || resetText !== 'RESET') return;
    setResetting(true);
    try {
      const { data, error } = await supabase.functions.invoke('reset-user-cognition', {
        body: { confirm: 'RESET', agent_id: activeAgentId },
      });
      if (error) throw error;
      const total = (data as { total_deleted?: number })?.total_deleted ?? 0;
      toast.success(`${activeAgentName} has been reset`, {
        description: `Cleared ${total} inferred record${total === 1 ? '' : 's'} across memory, beliefs, and mind state.`,
      });
      setShowResetModal(false);
      setResetText('');
      // Hard refresh so every store rehydrates from an empty backend.
      setTimeout(() => {
        window.location.assign('/mind');
      }, 600);
    } catch (e) {
      toast.error('Reset failed', {
        description: e instanceof Error ? e.message : 'Unknown error',
      });
    } finally {
      setResetting(false);
    }
  };

  return (
    <MnemosStreamShell
      num="06"
      streamLabel="SETTINGS"
      title="Memory settings"
      subtitle={`How ${activeAgentName}'s memory is captured, consolidated, and surfaced. Destructive operations live here.`}
      hideToolbar
    >
      <SectionTitle>Import conversations</SectionTitle>
      <div
        style={{
          marginBottom: 8,
          padding: 16,
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div
          style={{
            fontSize: 13,
            color: 'var(--text-secondary)',
            marginBottom: 12,
            lineHeight: 1.5,
          }}
        >
          Upload conversation exports from other AI platforms to build a deep psychological profile.
        </div>
        <GhostButton
          label="Import conversations →"
          onClick={() => navigate('/import')}
        />
      </div>

      <MemoryLocationSection />

      <SectionTitle>
        Memory system
        <span
          role="status"
          aria-live="polite"
          style={{ marginLeft: 12, fontSize: 10, color: 'var(--text-ghost)', textTransform: 'uppercase', letterSpacing: '0.08em' }}
        >
          {!loaded ? 'loading…' : saving ? 'saving…' : ''}
        </span>
      </SectionTitle>

      <div
        aria-busy={!loaded}
        style={!loaded ? { opacity: 0.55, pointerEvents: 'none' } : undefined}
      >
        <SettingRow
          label="Enable mnemos memory"
          description="Master switch — when off, decay and consolidation cron jobs skip your account"
        >
          <Toggle
            ariaLabel="Enable mnemos memory"
            on={settings.mnemos_enabled}
            onChange={() => update('mnemos_enabled', !settings.mnemos_enabled)}
          />
        </SettingRow>

        <SettingRow
          label="Full cognition"
          description="Background Mnemos cognition: dreaming, rehearsal, digest review, and belief maintenance (on by default; turn off anytime)"
        >
          <Toggle
            ariaLabel="Full cognition"
            on={settings.full_cognition_enabled}
            onChange={() => update('full_cognition_enabled', !settings.full_cognition_enabled)}
          />
        </SettingRow>

        <SettingRow label="Memory decay rate" description="How quickly older memories fade (50 = baseline)">
          <div className="flex items-center gap-3 shrink-0">
            <span style={{ fontSize: 11, color: 'var(--text-ghost)' }}>Slow</span>
            <input
              type="range"
              aria-label="Memory decay rate"
              min={0}
              max={100}
              value={settings.decay_rate}
              onChange={(e) => update('decay_rate', parseInt(e.target.value, 10))}
              disabled={!loaded || !settings.mnemos_enabled}
              style={{
                width: 120,
                height: 3,
                borderRadius: 2,
                background: 'var(--bg-surface)',
                appearance: 'none',
                cursor: loaded && settings.mnemos_enabled ? 'pointer' : 'not-allowed',
                opacity: loaded && settings.mnemos_enabled ? 1 : 0.4,
              }}
            />
            <span style={{ fontSize: 11, color: 'var(--text-ghost)' }}>Fast</span>
            <span style={{ fontSize: 11, color: 'var(--text-tertiary)', minWidth: 28, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              {settings.decay_rate}
            </span>
          </div>
        </SettingRow>

        <SettingRow label="Dream frequency" description="How often consolidation/dreaming runs">
          <SelectInput
            ariaLabel="Dream frequency"
            value={settings.dream_frequency}
            onChange={(v) => update('dream_frequency', v as DreamFreq)}
            options={[
              { label: 'Every hour', value: 'hourly' },
              { label: 'Every 6 hours', value: '6h' },
              { label: 'Daily', value: 'daily' },
              { label: 'Weekly', value: 'weekly' },
            ]}
          />
        </SettingRow>

        <SettingRow label="Enable consolidation" description="Merge related memories and update beliefs during dreams">
          <Toggle
            ariaLabel="Enable consolidation"
            on={settings.consolidation_enabled}
            onChange={() => update('consolidation_enabled', !settings.consolidation_enabled)}
          />
        </SettingRow>

        <SettingRow label="Enable softening" description="Allow Mnemos to propose compressed forms for old connected memories">
          <Toggle
            ariaLabel="Enable softening"
            on={settings.softening_enabled}
            onChange={() => update('softening_enabled', !settings.softening_enabled)}
          />
        </SettingRow>

        <SettingRow label="Softening dry run" description="Store softening proposals for review without changing memory content">
          <Toggle
            ariaLabel="Softening dry run"
            on={settings.softening_dry_run}
            onChange={() => update('softening_dry_run', !settings.softening_dry_run)}
          />
        </SettingRow>
      </div>

      <SectionTitle>Danger zone</SectionTitle>

      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 8, lineHeight: 1.5 }}>
          Wipes the live mind state (recent thoughts, cognitive state, engrams, connections, beliefs, memory events). Imports, raw memories, and inferred profile remain.
        </div>
        <DangerButton
          label={clearing ? 'Clearing…' : 'Clear all memory'}
          onClick={() => setShowClearConfirm(true)}
        />
      </div>

      <div
        style={{
          marginTop: 24,
          padding: 16,
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-md, 10px)',
          background: 'var(--bg-elevated)',
        }}
      >
        <div style={{ fontSize: 13, color: 'var(--text-body)', marginBottom: 6, fontWeight: 500 }}>
          Reset {activeAgentName}'s understanding of me
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 12, lineHeight: 1.55 }}>
          Wipes everything {activeAgentName} has learned or inferred about you — memories, beliefs, engrams, handoff notes, mind state, emotional history, and curiosity questions. Keeps your chat threads, agent configs, imports, and account.
        </div>
        <DangerButton
          label={resetting ? 'Resetting…' : `Reset ${activeAgentName}`}
          onClick={() => setShowResetModal(true)}
        />
      </div>

      {showClearConfirm && (
        <ConfirmDialog
          title="Clear all memory"
          message="This will permanently delete all memory events, thoughts, cognitive state, engrams, connections, and beliefs. This cannot be undone."
          onConfirm={clearAll}
          onCancel={() => setShowClearConfirm(false)}
        />
      )}

      {showResetModal && (
        <div
          onClick={() => {
            if (!resetting) {
              setShowResetModal(false);
              setResetText('');
            }
          }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 'var(--z-modal, 150)' as unknown as number,
          }}
        >
          <div
            ref={resetModalRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={resetTitleId}
            aria-describedby={resetDescId}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--surface-1)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md, 10px)',
              padding: 28,
              maxWidth: 480,
              width: '90%',
            }}
          >
            <div id={resetTitleId} style={{ fontFamily: 'var(--font-grotesque)', fontSize: 18, fontWeight: 500, color: 'var(--ink)', marginBottom: 10 }}>
              Reset {activeAgentName}'s understanding of me
            </div>
            <div id={resetDescId} style={{ fontSize: 13, color: 'var(--text-body)', lineHeight: 1.55, marginBottom: 16 }}>
              This permanently deletes this agent's inferred records across memories, beliefs, engrams, handoff notes, mind/emotional state, and curiosity questions. Chat threads, imports, agent configs, and account stay. This cannot be undone.
            </div>
            <label
              htmlFor="reset-cognition-confirm"
              style={{ display: 'block', fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 8 }}
            >
              Type <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink)' }}>RESET</span> to confirm:
            </label>
            <input
              id="reset-cognition-confirm"
              ref={resetInputRef}
              aria-label="Type RESET to confirm"
              value={resetText}
              onChange={(e) => setResetText(e.target.value)}
              onFocus={() => setResetInputFocused(true)}
              onBlur={() => setResetInputFocused(false)}
              disabled={resetting}
              style={{
                width: '100%',
                padding: '8px 12px',
                background: 'var(--bg-surface)',
                border: `1px solid ${resetInputFocused ? 'hsl(var(--mn-ink) / 0.72)' : 'var(--border-subtle)'}`,
                boxShadow: resetInputFocused ? '0 0 0 2px hsl(var(--mn-ink) / 0.72)' : undefined,
                borderRadius: 'var(--radius-sm, 6px)',
                color: 'var(--ink)',
                fontFamily: 'var(--font-mono)',
                fontSize: '1rem',
                marginBottom: 20,
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <GhostButton
                label="Cancel"
                disabled={resetting}
                onClick={() => {
                  setShowResetModal(false);
                  setResetText('');
                }}
              />
              <DangerButton
                label={resetting ? 'Resetting…' : 'Reset everything'}
                onClick={resetCognition}
                disabled={resetText !== 'RESET' || resetting}
              />
            </div>
          </div>
        </div>
      )}
    </MnemosStreamShell>
  );
}
