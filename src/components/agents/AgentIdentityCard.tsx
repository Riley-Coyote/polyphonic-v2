import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Maximize2, RotateCw, UserPlus } from 'lucide-react';
import {
  buildAgentVCard,
  CARD_HEIGHT,
  CARD_WIDTH,
  downloadBlob,
  fingerprintFromSeed,
  glyphToSvgPath,
  identityGlyph,
  renderCardPngBytes,
  renderCardToCanvas,
  type CardMode,
  type CompanionRoleBadge,
  type IdentityCardRenderOptions,
} from '@/lib/identity';
import '@/styles/identity-card.css';

export interface AgentIdentityCardProps {
  /** Card plate mode (`'companion'` default for polyphonic.chat, `'cipher'` for ARG half-keys). */
  mode?: CardMode;
  /** Deterministic seed driving the 7x7 lattice glyph and 6-char `ID:XXXXXX`. */
  glyphSeed: string;
  /** Agent display name (e.g. `Anima`). */
  name: string;
  /** Agent handle without or with leading `@` (e.g. `anima`). */
  handle?: string;
  /** Inverted role badge (`RESIDENT`, `COMPANION`, `FORGED`, `WEB MIND`). */
  role?: CompanionRoleBadge;
  /** Primary model label (e.g. `Claude Opus 4.6`). */
  model?: string;
  /** Hatch / creation date (`YYYY-MM-DD` or ISO timestamp). */
  hatchedDate?: string;
  /** Kept memory count displayed on telemetry row & provenance back. */
  memoryCount?: number;
  /** Whether the agent is linked to iMessage. */
  imessageLinked?: boolean;
  /** Optional phone number included in exported RFC 2426 vCard 3.0. */
  phoneNumber?: string;
  /** Optional organization name for vCard (`Polyphonic` default, `NODE 01` in cipher mode). */
  orgName?: string;
  /** Footer host label (`polyphonic.chat` in companion mode, `node-01.org` in cipher mode). */
  host?: string;
  /** ARG half-cipher key side (`'A' | 'B'`), used when `mode === 'cipher'`. */
  keyType?: 'A' | 'B';
  /** ARG 5-char Crockford code, used when `mode === 'cipher'`. */
  keyCode?: string;
  /** ARG unit codename, used when `mode === 'cipher'`. */
  agentCodename?: string;
  /** Render crisp 1-bit pixel edges via `image-rendering: pixelated` (default `true`). */
  pixelated?: boolean;
  /** Show action pills row (`Download PNG`, `Save Contact (.vcf)`, `Copy ID`) (default `true`). */
  showActions?: boolean;
  /** Optional expand-to-lightbox callback; receives freshly rendered PNG bytes & data URL metadata. */
  onExpand?: (payload: {
    pngBytes: Uint8Array;
    fingerprint: string;
    title: string;
    filename: string;
  }) => void;
  /** Controlled initial flipped state (default `false`). */
  defaultFlipped?: boolean;
  /** Optional CSS class applied to outer wrapper. */
  className?: string;
}

const MAX_TILT_DEG = 6;

function slugifyFilePart(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || fallback;
}

function formatDateShort(raw?: string): string {
  if (!raw) return '—';
  const match = String(raw).trim().match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : String(raw).trim();
}

function formatNumber(n?: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '0';
  return Math.max(0, Math.round(n)).toLocaleString('en-US');
}

export const AgentIdentityCard: React.FC<AgentIdentityCardProps> = ({
  mode = 'companion',
  glyphSeed,
  name,
  handle,
  role = 'COMPANION',
  model,
  hatchedDate,
  memoryCount = 0,
  imessageLinked = false,
  phoneNumber,
  orgName,
  host,
  keyType = 'A',
  keyCode = '749K2',
  agentCodename,
  pixelated = true,
  showActions = true,
  onExpand,
  defaultFlipped = false,
  className,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [flipped, setFlipped] = useState(defaultFlipped);
  const [tilting, setTilting] = useState(false);
  const [copied, setCopied] = useState(false);

  const cleanHandle = useMemo(() => {
    const raw = (handle || slugifyFilePart(name, 'mind')).replace(/^@+/, '').trim();
    return raw || 'mind';
  }, [handle, name]);

  const effectiveSeed = glyphSeed || cleanHandle || name || 'polyphonic';

  const renderOptions = useMemo<IdentityCardRenderOptions>(() => {
    if (mode === 'cipher') {
      return {
        mode: 'cipher',
        keyType,
        keyCode,
        agentCodename: agentCodename || name || 'UNIT-74',
        glyphSeed: effectiveSeed,
        host: host || 'node-01.org',
      };
    }
    return {
      mode: 'companion',
      glyphSeed: effectiveSeed,
      name: name || 'Anima',
      handle: cleanHandle,
      role,
      model,
      hatchedDate,
      memoryCount,
      imessageLinked,
      host: host || 'polyphonic.chat',
    };
  }, [
    mode,
    keyType,
    keyCode,
    agentCodename,
    name,
    effectiveSeed,
    host,
    cleanHandle,
    role,
    model,
    hatchedDate,
    memoryCount,
    imessageLinked,
  ]);

  const glyph = useMemo(() => identityGlyph(effectiveSeed), [effectiveSeed]);
  const glyphPath = useMemo(() => glyphToSvgPath(glyph, 0.28), [glyph]);
  const fingerprint = useMemo(() => fingerprintFromSeed(effectiveSeed), [effectiveSeed]);
  const idLabel = `ID:${fingerprint}`;

  const fileSlug = useMemo(
    () => slugifyFilePart(mode === 'cipher' ? agentCodename || name : cleanHandle, 'mind'),
    [mode, agentCodename, name, cleanHandle],
  );

  // Instant zero-encode canvas paint whenever plate props change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderCardToCanvas(canvas, renderOptions);
  }, [renderOptions]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const prefersReducedMotion = useCallback((): boolean => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const handlePointerMove = useCallback(
    (ev: React.PointerEvent<HTMLDivElement>) => {
      if (ev.pointerType === 'touch' || prefersReducedMotion()) return;
      const root = rootRef.current;
      const stage = stageRef.current;
      if (!root || !stage) return;

      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const nx = Math.max(-1, Math.min(1, ((ev.clientX - rect.left) / rect.width) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((ev.clientY - rect.top) / rect.height) * 2 - 1));

      const rx = (-ny * MAX_TILT_DEG).toFixed(2);
      const ry = (nx * MAX_TILT_DEG).toFixed(2);
      // Narrow silver/spectrum band glides smoothly across diagonal with pointer tilt
      const holoPos = (50 + nx * 36 + ny * 18).toFixed(1);
      const holoAngle = (118 + nx * 12).toFixed(1);
      const gx = (50 + nx * 38).toFixed(1);
      const gy = (50 + ny * 38).toFixed(1);
      const intensity = Math.min(1, 0.42 + Math.hypot(nx, ny) * 0.58).toFixed(3);

      root.style.setProperty('--tilt-rx', `${rx}deg`);
      root.style.setProperty('--tilt-ry', `${ry}deg`);
      root.style.setProperty('--holo-pos', `${holoPos}%`);
      root.style.setProperty('--holo-angle', `${holoAngle}deg`);
      root.style.setProperty('--holo-gx', `${gx}%`);
      root.style.setProperty('--holo-gy', `${gy}%`);
      root.style.setProperty('--holo-opacity', intensity);

      if (!tilting) setTilting(true);
    },
    [prefersReducedMotion, tilting],
  );

  const resetTilt = useCallback(() => {
    const root = rootRef.current;
    if (root) {
      root.style.setProperty('--tilt-rx', '0deg');
      root.style.setProperty('--tilt-ry', '0deg');
      root.style.setProperty('--holo-pos', '50%');
      root.style.setProperty('--holo-angle', '118deg');
      root.style.setProperty('--holo-gx', '50%');
      root.style.setProperty('--holo-gy', '22%');
      root.style.setProperty('--holo-opacity', '0');
    }
    setTilting(false);
  }, []);

  const toggleFlip = useCallback(() => {
    setFlipped((prev) => !prev);
  }, []);

  const handleStageKeyDown = useCallback(
    (ev: React.KeyboardEvent<HTMLDivElement>) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        toggleFlip();
      }
    },
    [toggleFlip],
  );

  const handleDownloadPng = useCallback(() => {
    const bytes = renderCardPngBytes(renderOptions);
    const filename =
      mode === 'cipher'
        ? `${fileSlug}-key-${keyType.toLowerCase()}.png`
        : `${fileSlug}-identity-card.png`;
    downloadBlob(bytes, filename, 'image/png');
  }, [renderOptions, mode, fileSlug, keyType]);

  const handleSaveVCard = useCallback(() => {
    const vcf = buildAgentVCard({
      mode: mode === 'cipher' ? 'arg' : 'companion',
      displayName: name,
      agentCodename: agentCodename || name,
      orgName: orgName || (mode === 'cipher' ? 'NODE 01' : 'Polyphonic'),
      phoneNumber,
      glyphSeed: effectiveSeed,
      keyType: mode === 'cipher' ? keyType : '',
      keyCode: mode === 'cipher' ? keyCode : '',
      host: host || (mode === 'cipher' ? 'node-01.org' : 'polyphonic.chat'),
    });
    downloadBlob(vcf, `${fileSlug}.vcf`, 'text/vcard;charset=utf-8');
  }, [mode, name, agentCodename, orgName, phoneNumber, effectiveSeed, keyType, keyCode, host, fileSlug]);

  const handleCopyId = useCallback(async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(idLabel);
      } else {
        const ta = document.createElement('textarea');
        ta.value = idLabel;
        ta.setAttribute('readonly', 'true');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard denied — stay quiet
    }
  }, [idLabel]);

  const handleExpand = useCallback(() => {
    if (!onExpand) return;
    const pngBytes = renderCardPngBytes(renderOptions);
    const filename =
      mode === 'cipher'
        ? `${fileSlug}-key-${keyType.toLowerCase()}.png`
        : `${fileSlug}-identity-card.png`;
    onExpand({
      pngBytes,
      fingerprint,
      title: mode === 'cipher' ? `${agentCodename || name} · KEY-${keyType}` : `${name} — Identity Plate`,
      filename,
    });
  }, [onExpand, renderOptions, mode, fileSlug, keyType, fingerprint, agentCodename, name]);

  const roleDisplay = String(role || 'COMPANION').toUpperCase();
  const symmetryDisplay = `${glyph.symmetry} · ${glyph.lit}/49 lit`;

  return (
    <div
      ref={rootRef}
      className={['poly-idcard', className].filter(Boolean).join(' ')}
      data-testid="agent-identity-card"
    >
      <div className="poly-idcard__stage-wrap">
        <div
          ref={stageRef}
          className="poly-idcard__stage"
          role="button"
          tabIndex={0}
          aria-pressed={flipped}
          aria-label={
            flipped
              ? `${name} provenance record. Activate to show 1-bit identity plate.`
              : `${name} 1-bit identity card (${idLabel}). Activate to flip for provenance details.`
          }
          data-flipped={flipped ? 'true' : 'false'}
          data-tilting={tilting ? 'true' : 'false'}
          onPointerMove={handlePointerMove}
          onPointerLeave={resetTilt}
          onPointerCancel={resetTilt}
          onClick={toggleFlip}
          onKeyDown={handleStageKeyDown}
        >
          <div className="poly-idcard__rotor">
            {/* Front: Exact 600×750 1-bit Atkinson-dithered monochrome plate */}
            <div className="poly-idcard__face poly-idcard__face--front" aria-hidden={flipped}>
              <canvas
                ref={canvasRef}
                width={CARD_WIDTH}
                height={CARD_HEIGHT}
                className={[
                  'poly-idcard__canvas',
                  pixelated ? 'poly-idcard__canvas--pixelated' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                aria-label={`${name} monochrome identity plate`}
              />
              <span className="poly-idcard__silver" aria-hidden="true" />
              <span className="poly-idcard__holo" aria-hidden="true" />
              <span className="poly-idcard__rim" aria-hidden="true" />
            </div>

            {/* Back: Lookbook P-C / specimen provenance plate (warm archival Paper) */}
            <div className="poly-idcard__face poly-idcard__face--back" aria-hidden={!flipped}>
              <span className="poly-idcard__crop poly-idcard__crop--tl" aria-hidden="true" />
              <span className="poly-idcard__crop poly-idcard__crop--tr" aria-hidden="true" />
              <span className="poly-idcard__crop poly-idcard__crop--bl" aria-hidden="true" />
              <span className="poly-idcard__crop poly-idcard__crop--br" aria-hidden="true" />

              <div className="poly-idcard__back-top">
                <span className="poly-idcard__back-eyebrow">
                  {mode === 'cipher' ? 'NODE 01 // REGISTER' : 'POLYPHONIC // REGISTER'}
                </span>
                <span className="poly-idcard__back-id">{idLabel}</span>
              </div>

              <div className="poly-idcard__back-hero">
                <span className="poly-idcard__seal-tile" aria-hidden="true">
                  <svg
                    className="poly-idcard__seal-svg"
                    viewBox="0 0 7 7"
                    fill="currentColor"
                    role="presentation"
                  >
                    <path d={glyphPath} />
                  </svg>
                </span>
                <div className="poly-idcard__back-identity">
                  <p className="poly-idcard__back-name">
                    {mode === 'cipher' ? agentCodename || name : name}
                  </p>
                  <p className="poly-idcard__back-handle">
                    {mode === 'cipher' ? `KEY-${keyType} · ${keyCode}` : `@${cleanHandle}`}
                  </p>
                </div>
              </div>

              <dl className="poly-idcard__register">
                <div className="poly-idcard__row">
                  <dt className="poly-idcard__dt">Role</dt>
                  <dd className="poly-idcard__dd">{mode === 'cipher' ? 'HALF CIPHER' : roleDisplay}</dd>
                </div>
                <div className="poly-idcard__row">
                  <dt className="poly-idcard__dt">Model</dt>
                  <dd className="poly-idcard__dd" title={model || undefined}>
                    {model || '—'}
                  </dd>
                </div>
                <div className="poly-idcard__row">
                  <dt className="poly-idcard__dt">Hatched</dt>
                  <dd className="poly-idcard__dd">{formatDateShort(hatchedDate)}</dd>
                </div>
                <div className="poly-idcard__row">
                  <dt className="poly-idcard__dt">Identity</dt>
                  <dd className="poly-idcard__dd">{idLabel}</dd>
                </div>
                <div className="poly-idcard__row">
                  <dt className="poly-idcard__dt">Symmetry</dt>
                  <dd className="poly-idcard__dd">{symmetryDisplay}</dd>
                </div>
                <div className="poly-idcard__row">
                  <dt className="poly-idcard__dt">Memories</dt>
                  <dd className="poly-idcard__dd">{formatNumber(memoryCount)}</dd>
                </div>
                <div className="poly-idcard__row">
                  <dt className="poly-idcard__dt">iMessage</dt>
                  <dd className="poly-idcard__dd">
                    <span
                      className={[
                        'poly-idcard__dot',
                        imessageLinked ? 'poly-idcard__dot--linked' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      aria-hidden="true"
                    />
                    {imessageLinked ? 'Linked' : 'Web only'}
                  </dd>
                </div>
              </dl>

              <div className="poly-idcard__back-foot">
                <span>600 × 750 · 1-BIT PLTE</span>
                <span>{host || (mode === 'cipher' ? 'node-01.org' : 'polyphonic.chat')}</span>
              </div>

              <span className="poly-idcard__back-sheen" aria-hidden="true" />
            </div>
          </div>
        </div>

        {onExpand && (
          <button
            type="button"
            className="poly-idcard__expand"
            onClick={handleExpand}
            aria-label={`Expand ${name} identity card`}
            title="Expand in lightbox"
          >
            <Maximize2 size={13} strokeWidth={1.75} />
          </button>
        )}
      </div>

      <div className="poly-idcard__hint">
        <span>{idLabel}</span>
        <button
          type="button"
          className="poly-idcard__flip-link"
          onClick={toggleFlip}
          aria-pressed={flipped}
        >
          <RotateCw size={10} strokeWidth={1.8} aria-hidden="true" />
          <span>{flipped ? 'Show plate' : 'Flip for provenance'}</span>
        </button>
      </div>

      {showActions && (
        <div className="poly-idcard__actions" role="group" aria-label="Identity card actions">
          <button
            type="button"
            className="poly-idcard__pill"
            aria-label="Download PNG"
            onClick={handleDownloadPng}
          >
            <Download size={12} strokeWidth={1.8} aria-hidden="true" />
            <span>PNG</span>
          </button>
          <button
            type="button"
            className="poly-idcard__pill"
            aria-label="Save Contact (.vcf)"
            onClick={handleSaveVCard}
          >
            <UserPlus size={12} strokeWidth={1.8} aria-hidden="true" />
            <span>Contact</span>
          </button>
          <button
            type="button"
            className="poly-idcard__pill"
            onClick={handleCopyId}
            data-copied={copied ? 'true' : 'false'}
            aria-live="polite"
          >
            {copied ? (
              <>
                <Check size={12} strokeWidth={2} aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy size={12} strokeWidth={1.8} aria-hidden="true" />
                <span>Copy ID</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

export default AgentIdentityCard;
