import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { SettingsPage, AgentDot } from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { BusyMark, LOADING_REVEAL_DELAY_MS } from '@/components/shell/LoadingLanguage';
import '@/styles/shell-secondary.css';

/**
 * Cron health surface — read-only view of public.cron_health.
 *
 * Shows one row per cron job: status pip, name, last run (relative),
 * run/error counts, last duration, last success, expandable last error.
 * Auto-refreshes every 30s while mounted.
 *
 * Closes PRODUCTION_LAUNCH_CHECKLIST.md Operations#cron-health-surface.
 */

interface CronHealthRow {
  job_name: string;
  last_run_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  last_duration_ms: number | null;
  run_count: number;
  error_count: number;
  updated_at: string;
}

const REFRESH_MS = 30_000;
const STALE_AFTER_MS = 4 * 60 * 60 * 1000;

function relativeTime(iso: string | null): string {
  if (!iso) return 'never';
  const t = new Date(iso).getTime();
  const delta = Date.now() - t;
  if (delta < 0) return 'in the future';
  const sec = Math.floor(delta / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 48) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  return `${day}d ago`;
}

function statusFor(row: CronHealthRow): 'green' | 'amber' | 'red' | 'idle' {
  if (!row.last_run_at) return 'idle';
  const lastRunMs = Date.parse(row.last_run_at);
  if (!Number.isFinite(lastRunMs)) return 'idle';
  const lastRunAge = Date.now() - lastRunMs;
  if (row.error_count > 0 && row.last_success_at) {
    const lastSuccessMs = Date.parse(row.last_success_at);
    if (Number.isFinite(lastSuccessMs)) {
      const lastSuccessAge = Date.now() - lastSuccessMs;
      if (lastRunMs > lastSuccessMs && lastSuccessAge > STALE_AFTER_MS) return 'red';
      if (lastRunMs > lastSuccessMs) return 'amber';
    }
  }
  if (row.error_count > 0 && !row.last_success_at) return 'red';
  if (lastRunAge > STALE_AFTER_MS) return 'amber';
  return 'green';
}

const STATUS_COLOR: Record<'green' | 'amber' | 'red' | 'idle', string> = {
  green: '#82b484',
  amber: 'var(--amber-accent, #d97706)',
  red: '#e15873',
  idle: 'rgba(178, 176, 172, 0.4)',
};

const STATUS_LABEL: Record<'green' | 'amber' | 'red' | 'idle', string> = {
  green: 'Healthy',
  amber: 'Attention',
  red: 'Failed',
  idle: 'Idle',
};

export default function CronHealthSettings() {
  const [rows, setRows] = useState<CronHealthRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const time = useClock();
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const fetchRows = async (): Promise<void> => {
      const { data, error } = await supabase
        .from('cron_health')
        .select('*')
        .order('job_name', { ascending: true });
      if (!mountedRef.current) return;
      if (error) {
        setLoadError(error.message);
        return;
      }
      setLoadError(null);
      setRows(data as CronHealthRow[]);
    };
    void fetchRows();
    const timer = window.setInterval(() => {
      void fetchRows();
    }, REFRESH_MS);
    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
    };
  }, []);

  const summary = useMemo(() => {
    if (!rows) return null;
    return rows.reduce(
      (acc, r) => {
        acc[statusFor(r)] += 1;
        return acc;
      },
      { green: 0, amber: 0, red: 0, idle: 0 } as Record<'green' | 'amber' | 'red' | 'idle', number>,
    );
  }, [rows]);

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span>
              <AgentDot /> luca
            </span>
            <span>
              settings · <span className="v">cron health</span>
            </span>
          </>
        ),
        right: (
          <>
            <span>{rows ? `${rows.length} jobs` : '…'}</span>
            <span>{time}</span>
          </>
        ),
      }}
    >
      <div className="poly-sec poly-sec--checks">
      <div className="set-head">
        <div className="set-head-eye">
          <span className="num">§ 09 / 04</span>
          <span>·</span>
          <span className="v">Operations</span>
        </div>
        <h1 className="set-head-title">{isDesktopShell ? 'Background checks' : 'Cron health'}</h1>
        <p className="set-head-sub">
          {isDesktopShell
            ? `Scheduled agent tasks and background runs, refreshed every ${Math.round(REFRESH_MS / 1000)} seconds.`
            : `Background loops powering memory consolidation, autonomous thought, and scheduled tasks. Refreshes every ${Math.round(REFRESH_MS / 1000)}s.`}
        </p>
      </div>

      <div className="set-body">
        {summary && (
          isDesktopShell ? (
            <div className="poly-sec-plate poly-sec-checks-summary">
              {(['green', 'amber', 'red', 'idle'] as const).map((k) => (
                <div key={k} className="poly-sec-checks-metric">
                  <div className="poly-sec-checks-metric-head">
                    <span className={`poly-sec-dot poly-sec-dot--${k}`} aria-hidden="true" />
                    <span>{STATUS_LABEL[k]}</span>
                  </div>
                  <div className="poly-sec-checks-metric-val">{summary[k]}</div>
                </div>
              ))}
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                gap: 24,
                padding: '14px 18px',
                background: 'var(--surface-1)',
                border: '1px solid var(--border-faint)',
                borderRadius: 12,
                boxShadow: 'var(--shadow-inset-highlight)',
                marginBottom: 22,
              }}
            >
              {(['green', 'amber', 'red', 'idle'] as const).map((k) => (
                <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background: STATUS_COLOR[k],
                      display: 'inline-block',
                    }}
                  />
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 11,
                      letterSpacing: 'var(--track-meta)',
                      color: 'var(--text-secondary)',
                      textTransform: 'uppercase',
                    }}
                  >
                    {STATUS_LABEL[k]}
                  </span>
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 13,
                      color: 'var(--text-primary)',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {summary[k]}
                  </span>
                </div>
              ))}
            </div>
          )
        )}

        {loadError && (
          <div
            role="alert"
            className={isDesktopShell ? 'poly-sec-alert' : undefined}
            style={
              isDesktopShell
                ? undefined
                : {
                    padding: '14px 18px',
                    background: 'rgba(225, 88, 115, 0.08)',
                    border: '1px solid rgba(225, 88, 115, 0.32)',
                    borderRadius: 12,
                    color: 'var(--rose-accent)',
                    fontSize: 13,
                    marginBottom: 22,
                  }
            }
          >
            {isDesktopShell
              ? `Could not load background checks: ${loadError}`
              : `Failed to load cron health: ${loadError}`}
          </div>
        )}

        {!rows && !loadError && (
          isDesktopShell ? (
            <BusyMark label="Loading…" delayMs={LOADING_REVEAL_DELAY_MS} />
          ) : (
            <div style={{ color: 'var(--text-ghost)', fontSize: 13 }}>Loading…</div>
          )
        )}

        {rows && rows.length === 0 && (
          <div
            className={isDesktopShell ? 'poly-sec-empty' : undefined}
            style={
              isDesktopShell
                ? undefined
                : {
                    padding: '32px 18px',
                    textAlign: 'center',
                    color: 'var(--text-ghost)',
                    fontSize: 13,
                    background: 'var(--surface-1)',
                    border: '1px solid var(--border-faint)',
                    borderRadius: 12,
                  }
            }
          >
            {isDesktopShell ? 'No background runs recorded yet.' : 'No cron runs recorded yet.'}
          </div>
        )}

        {rows && rows.length > 0 && (
          <div
            className={isDesktopShell ? 'poly-sec-plate poly-sec-plate--rows' : undefined}
            style={
              isDesktopShell
                ? undefined
                : {
                    background: 'var(--surface-1)',
                    border: '1px solid var(--border-faint)',
                    borderRadius: 12,
                    boxShadow: 'var(--shadow-inset-highlight)',
                    overflow: 'hidden',
                  }
            }
          >
            {rows.map((row, i) => {
              const status = statusFor(row);
              const open = expanded[row.job_name];
              if (isDesktopShell) {
                return (
                  <div key={row.job_name} className="poly-sec-check-row">
                    <div className="poly-sec-check-head">
                      <span
                        role="img"
                        aria-label={STATUS_LABEL[status]}
                        className={`poly-sec-dot poly-sec-dot--${status}`}
                      />
                      <span className="poly-sec-check-name">{row.job_name}</span>
                      <span className="poly-sec-check-time">{relativeTime(row.last_run_at)}</span>
                    </div>
                    <div className="poly-sec-check-meta">
                      <span>{row.run_count} {row.run_count === 1 ? 'run' : 'runs'}</span>
                      <span className={row.error_count > 0 ? 'poly-sec-check-err-count' : undefined}>
                        {row.error_count} {row.error_count === 1 ? 'error' : 'errors'}
                      </span>
                      {row.last_duration_ms != null && (
                        <span>Last duration {row.last_duration_ms}ms</span>
                      )}
                      <span>Last succeeded {relativeTime(row.last_success_at)}</span>
                    </div>
                    {row.last_error && (
                      <div className="poly-sec-check-err-wrap">
                        <button
                          type="button"
                          aria-expanded={Boolean(open)}
                          className="poly-sec-check-err-btn"
                          onClick={() =>
                            setExpanded((e) => ({ ...e, [row.job_name]: !e[row.job_name] }))
                          }
                        >
                          {open ? 'Hide last error' : 'Show last error'}
                        </button>
                        {open && (
                          <pre className="poly-sec-check-error">{row.last_error}</pre>
                        )}
                      </div>
                    )}
                  </div>
                );
              }
              return (
                <div
                  key={row.job_name}
                  style={{
                    padding: '12px 18px',
                    borderTop: i === 0 ? 'none' : '1px solid var(--border-faint)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      marginBottom: 4,
                    }}
                  >
                    <span
                      role="img"
                      aria-label={STATUS_LABEL[status]}
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: STATUS_COLOR[status],
                        flexShrink: 0,
                      }}
                    />
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 13,
                        color: 'var(--text-primary)',
                        flex: 1,
                        minWidth: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {row.job_name}
                    </span>
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 11,
                        color: 'var(--text-tertiary)',
                        letterSpacing: 'var(--track-meta)',
                        textTransform: 'uppercase',
                        fontVariantNumeric: 'tabular-nums',
                        flexShrink: 0,
                      }}
                    >
                      {relativeTime(row.last_run_at)}
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      gap: 18,
                      paddingLeft: 20,
                      fontSize: 12,
                      color: 'var(--text-secondary)',
                      fontFamily: 'var(--font-mono)',
                      fontVariantNumeric: 'tabular-nums',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>runs {row.run_count}</span>
                    <span style={{ color: row.error_count > 0 ? 'var(--rose-accent)' : 'inherit' }}>
                      errors {row.error_count}
                    </span>
                    {row.last_duration_ms != null && (
                      <span>last {row.last_duration_ms}ms</span>
                    )}
                    <span>success {relativeTime(row.last_success_at)}</span>
                  </div>
                  {row.last_error && (
                    <div style={{ paddingLeft: 20, marginTop: 6 }}>
                      <button
                        type="button"
                        aria-expanded={Boolean(open)}
                        onClick={() =>
                          setExpanded((e) => ({ ...e, [row.job_name]: !e[row.job_name] }))
                        }
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: 0,
                          cursor: 'pointer',
                          fontFamily: 'var(--font-mono)',
                          fontSize: 11,
                          letterSpacing: 'var(--track-meta)',
                          textTransform: 'uppercase',
                          color: 'var(--rose-accent)',
                        }}
                      >
                        {open ? 'Hide last error' : 'Show last error'}
                      </button>
                      {open && (
                        <pre
                          style={{
                            marginTop: 8,
                            padding: 12,
                            background: 'var(--floor)',
                            border: '1px solid var(--border-faint)',
                            borderRadius: 8,
                            fontSize: 11,
                            fontFamily: 'var(--font-mono)',
                            color: 'var(--text-secondary)',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                            maxHeight: 200,
                            overflow: 'auto',
                          }}
                        >
                          {row.last_error}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      </div>
    </SettingsPage>
  );
}
