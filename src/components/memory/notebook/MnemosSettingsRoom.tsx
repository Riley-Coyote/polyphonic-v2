import { Suspense, lazy } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  modelName,
  whenWords,
  type HourKind,
  type NotebookBundle,
  type NotebookCloudSettings,
} from '@/lib/mnemos';

const LazyMemoryLocationSection = lazy(() => import('../MemoryLocationSection'));

export interface MnemosSettingsRoomProps {
  bundle: NotebookBundle;
  onUpdateCloudSettings?: (patch: Partial<NotebookCloudSettings>) => Promise<void>;
}

const HOUR_META: ReadonlyArray<{ kind: HourKind; title: string; summary: string }> = [
  { kind: 'mine', title: 'Their own hour', summary: 'An hour to themselves, each morning.' },
  {
    kind: 'ours',
    title: 'Our hour',
    summary: 'Half an hour for the day’s work, each evening. Skipped on a day with no work.',
  },
  { kind: 'dream', title: 'The dream', summary: 'A short time each night, over their memory.' },
];

const DREAM_OPTIONS = [
  { value: 'hourly', label: 'Hourly' },
  { value: '6h', label: 'Every 6 hours' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
] as const;

function ToggleSwitch({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="poly-mnemos-switch"
      onClick={() => onChange(!checked)}
    >
      <span className="poly-mnemos-switch-knob" />
    </button>
  );
}

function formatBytes(bytes: number | undefined): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Settings room matching `settings-1440-dark.png`:
 * borderless tonal `.poly-mnemos-set-rows` groups mounting the real
 * `MemoryLocationSection` (Cloud vs My Mac + `mnemos link` pairing) alongside
 * real `memory_settings` switches and honest read-only Quiet Hours & store facts.
 * NEVER renders fake Mac `launchd` switches in Cloud mode.
 */
export function MnemosSettingsRoom({
  bundle,
  onUpdateCloudSettings,
}: MnemosSettingsRoomProps) {
  const { life, cloudSettings, source, macStatus } = bundle;
  const name = life.identity.name || 'Luca';
  const reach = life.memory.states.active + life.memory.states.dormant;
  const archived = life.memory.states.archived;
  const sizeLabel = formatBytes(life.memory.storeBytes);
  const canEditCloud = Boolean(onUpdateCloudSettings) && source !== 'mac';
  const qh = life.quietHours;

  return (
    <div className="poly-mnemos-settings" data-testid="mnemos-settings">
      {/* 1. Cloud vs My Mac (reuses untouched pairing contract) */}
      <section aria-label="Where memory lives">
        <h2 className="poly-mnemos-set-title">Storage &amp; pairing</h2>
        <p className="poly-mnemos-set-desc">
          Choose whether {name}&rsquo;s memory stays in Polyphonic cloud or inside
          Mnemos on your own Mac. Switching never moves or merges existing memories.
        </p>
        <div className="poly-mnemos-location-plate">
          {source === 'sample' ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
              <div>
                <span className="poly-mnemos-set-k">Memory location</span>
                <span className="poly-mnemos-set-sub">
                  Preview mode &mdash; connect a real account to switch between cloud and your Mac.
                </span>
              </div>
              <span className="poly-mnemos-faint">Sample notebook</span>
            </div>
          ) : (
            <Suspense
              fallback={<p className="poly-mnemos-faint">Loading storage settings&hellip;</p>}
            >
              <LazyMemoryLocationSection />
            </Suspense>
          )}
        </div>
      </section>

      {/* 2. Real Cloud memory_settings switches */}
      {cloudSettings ? (
        <section aria-label="Cloud memory upkeep">
          <h2 className="poly-mnemos-set-title">Memory upkeep</h2>
          <p className="poly-mnemos-set-desc">
            Saved directly to your account settings. Controls how Polyphonic cloud
            keeps, consolidates, and gently fades {name}&rsquo;s memories.
          </p>
          <div className="poly-mnemos-set-rows">
            <div className="poly-mnemos-set-row">
              <div>
                <span className="poly-mnemos-set-k">Memory active</span>
                <span className="poly-mnemos-set-sub">
                  Allow {name} to form and recall memories between conversations.
                </span>
              </div>
              <ToggleSwitch
                checked={cloudSettings.mnemosEnabled}
                label="Memory active"
                disabled={!canEditCloud}
                onChange={(next) => void onUpdateCloudSettings?.({ mnemosEnabled: next })}
              />
            </div>

            <div className="poly-mnemos-set-row">
              <div>
                <span className="poly-mnemos-set-k">Automatic consolidation</span>
                <span className="poly-mnemos-set-sub">
                  Link related memories and let older unused ones settle quietly.
                </span>
              </div>
              <ToggleSwitch
                checked={cloudSettings.consolidationEnabled}
                label="Automatic consolidation"
                disabled={!canEditCloud}
                onChange={(next) =>
                  void onUpdateCloudSettings?.({ consolidationEnabled: next })
                }
              />
            </div>

            <div className="poly-mnemos-set-row">
              <div>
                <span className="poly-mnemos-set-k">Consolidation cadence</span>
                <span className="poly-mnemos-set-sub">
                  How often background cloud reflection runs.
                </span>
              </div>
              <span className="poly-mnemos-sort-wrap">
                <select
                  aria-label="Consolidation cadence"
                  className="poly-mnemos-sort"
                  style={{ height: 32 }}
                  disabled={!canEditCloud}
                  value={cloudSettings.dreamFrequency || 'daily'}
                  onChange={(e) =>
                    void onUpdateCloudSettings?.({ dreamFrequency: e.target.value })
                  }
                >
                  {DREAM_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={13}
                  className="poly-mnemos-sort-chev"
                  aria-hidden="true"
                />
              </span>
            </div>

            <div className="poly-mnemos-set-row">
              <div>
                <span className="poly-mnemos-set-k">Gentle decay pace</span>
                <span className="poly-mnemos-set-sub">
                  Higher values let unused memories go quiet sooner (currently{' '}
                  {Math.round(cloudSettings.decayRate)}). Standing memories never fade.
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                aria-label="Gentle decay pace"
                disabled={!canEditCloud}
                value={Math.round(cloudSettings.decayRate)}
                onChange={(e) =>
                  void onUpdateCloudSettings?.({ decayRate: Number(e.target.value) })
                }
                style={{ width: 112, accentColor: 'var(--ink-1)' }}
              />
            </div>

            <div className="poly-mnemos-set-row">
              <div>
                <span className="poly-mnemos-set-k">Wording suggestions</span>
                <span className="poly-mnemos-set-sub">
                  Draft gentler revisions for old memories as questions for review.
                </span>
              </div>
              <ToggleSwitch
                checked={cloudSettings.softeningEnabled}
                label="Wording suggestions"
                disabled={!canEditCloud}
                onChange={(next) =>
                  void onUpdateCloudSettings?.({ softeningEnabled: next })
                }
              />
            </div>

            {cloudSettings.softeningEnabled ? (
              <div className="poly-mnemos-set-row">
                <div>
                  <span className="poly-mnemos-set-k">Preview only (dry run)</span>
                  <span className="poly-mnemos-set-sub">
                    Keep suggested rewordings in Questions without applying them automatically.
                  </span>
                </div>
                <ToggleSwitch
                  checked={cloudSettings.softeningDryRun}
                  label="Preview only"
                  disabled={!canEditCloud}
                  onChange={(next) =>
                    void onUpdateCloudSettings?.({ softeningDryRun: next })
                  }
                />
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* 3. Quiet hours — honest read-only note in web/cloud (never fake launchd toggles!) */}
      <section aria-label="Quiet hours">
        <h2 className="poly-mnemos-set-title">Quiet hours</h2>
        <p className="poly-mnemos-set-desc">
          Time between conversations that&rsquo;s {name}&rsquo;s own. Local schedules
          run on your Mac inside Mnemos and Polyphonic Desktop &mdash; they are never
          modified from this web page.
        </p>

        {qh && (qh.where === 'here' || qh.where === 'hermes') && qh.hours ? (
          <>
            <div className="poly-mnemos-set-rows">
              {HOUR_META.map(({ kind, title, summary }) => {
                const entry = qh.hours?.[kind];
                const isOn = Boolean(entry?.on);
                const whenStr = entry?.at ? entry.at : 'Not set';
                return (
                  <div key={kind} className="poly-mnemos-set-row">
                    <div>
                      <span className="poly-mnemos-set-k">{title}</span>
                      <span className="poly-mnemos-set-sub">{summary}</span>
                    </div>
                    <span className="poly-mnemos-faint" style={{ whiteSpace: 'nowrap' }}>
                      {isOn
                        ? `${whenStr}${entry?.online ? ' · online' : ''}`
                        : 'Off'}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="poly-mnemos-faint" style={{ marginTop: 10 }}>
              {qh.via
                ? `Scheduled via ${qh.via}. Change schedules in Polyphonic Desktop or with mnemos on your Mac.`
                : 'Scheduled on your Mac. Change schedules in Polyphonic Desktop.'}
            </p>
          </>
        ) : (
          <div className="poly-mnemos-set-rows">
            <div className="poly-mnemos-set-row">
              <div>
                <span className="poly-mnemos-set-k">Mac quiet-hour schedule</span>
                <span className="poly-mnemos-set-sub">
                  {qh && 'cant' in qh && qh.cant
                    ? qh.cant
                    : 'Not running in Polyphonic cloud. Pair your Mac above or open Polyphonic Desktop to schedule local quiet hours.'}
                </span>
              </div>
              <span className="poly-mnemos-faint" style={{ whiteSpace: 'nowrap' }}>
                Desktop only
              </span>
            </div>
          </div>
        )}
      </section>

      {/* 4. Jev cue judge (when present on a Mac/sample snapshot) */}
      {life.jev ? (
        <section aria-label="Cue judging">
          <h2 className="poly-mnemos-set-title">Jev</h2>
          <div className="poly-mnemos-set-rows">
            <div className="poly-mnemos-set-row">
              <div>
                <span className="poly-mnemos-set-k">Judging which memories come up</span>
                <span className="poly-mnemos-set-sub">
                  Checks which memories genuinely bear on each message you send.
                </span>
              </div>
              <span className="poly-mnemos-faint">{life.jev.on ? 'On' : 'Off'}</span>
            </div>
            <div className="poly-mnemos-set-row">
              <div>
                <span className="poly-mnemos-set-k">Key</span>
                <span className="poly-mnemos-set-sub">
                  Managed locally on your Mac; keys never appear here.
                </span>
              </div>
              <span className="poly-mnemos-faint">
                {life.jev.key ? 'Saved on Mac' : life.jev.env ? 'Environment' : 'None'}
              </span>
            </div>
          </div>
        </section>
      ) : null}

      {/* 5. Where it lives — plain <dl> machine facts */}
      <section aria-label="Where it lives">
        <h2 className="poly-mnemos-set-title">Where it lives</h2>
        <dl className="poly-mnemos-facts">
          <dt>Mind</dt>
          <dd>{life.identity.agentName || life.identity.name || life.identity.agentId}</dd>

          <dt>Source</dt>
          <dd>
            {source === 'mac'
              ? 'My Mac'
              : source === 'sample'
                ? 'Offline preview bundle'
                : 'Polyphonic cloud'}
          </dd>

          {life.identity.store ? (
            <>
              <dt>Store</dt>
              <dd>{life.identity.store}</dd>
            </>
          ) : null}

          {life.identity.model ? (
            <>
              <dt>Model</dt>
              <dd>{modelName(life.identity.model)}</dd>
            </>
          ) : null}

          {macStatus ? (
            <>
              <dt>Mac bridge</dt>
              <dd>
                {macStatus.state === 'connected'
                  ? 'connected'
                  : macStatus.state === 'offline'
                    ? `offline${macStatus.lastSeenAt ? ` · last seen ${whenWords(macStatus.lastSeenAt)}` : ''}`
                    : 'not paired'}
              </dd>
            </>
          ) : null}

          <dt>Memories</dt>
          <dd>
            {reach.toLocaleString('en-US')} reachable ·{' '}
            {life.memory.states.active.toLocaleString('en-US')} awake ·{' '}
            {life.memory.states.dormant.toLocaleString('en-US')} gone quiet ·{' '}
            {archived.toLocaleString('en-US')} archived
          </dd>

          {sizeLabel ? (
            <>
              <dt>Size</dt>
              <dd>{sizeLabel}</dd>
            </>
          ) : null}

          {cloudSettings?.lastConsolidatedAt ? (
            <>
              <dt>Last upkeep</dt>
              <dd>{whenWords(cloudSettings.lastConsolidatedAt)}</dd>
            </>
          ) : null}
        </dl>
      </section>
    </div>
  );
}

export default MnemosSettingsRoom;
