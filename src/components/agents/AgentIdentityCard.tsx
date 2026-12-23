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
  normalizeWalletCardSpec,
  renderCardPngBytes,
  renderCardToCanvas,
  renderWalletCardPngBytes,
  type CardMode,
  type CompanionRoleBadge,
  type IdentityCardRenderOptions,
  type WalletCardEdition,
} from '@/lib/identity';
import { WalletCardFrontFace, WalletPassBackFace } from './WalletCardFace';
import '@/styles/identity-card.css';

export interface AgentIdentityCardProps {
  /** Card mode (`'companion'` uses the canonical Apple Wallet Lid/Tag edition; `'cipher'` keeps 1-bit ARG plates). */
  mode?: CardMode;
  /** Deterministic seed / Nostr public key driving creature enamel, seal, and Contour Field signature. */
  glyphSeed: string;
  /** Stable agent identifier for canonical Ledger ID derivation. */
  agentId?: string;
  /** Agent display name (e.g. `Luca`). */
  name: string;
  /** Agent handle without or with leading `@` (e.g. `luca`). */
  handle?: string;
  /** Optional explicit series unit number (defaults to `0001..0004` for core residents). */
  unitNumber?: number;
  /** Role badge (`RESIDENT`, `COMPANION`, `FORGED`, `WEB MIND`). */
  role?: CompanionRoleBadge;
  /** Primary model label (e.g. `Claude Opus 4.7`). */
  model?: string;
  /** Optional short first-words / opening line shown on the Tag & Pass Details back. */
  firstWords?: string;
  /** Hatch / wake date (`YYYY-MM-DD` or ISO timestamp). */
  hatchedDate?: string;
  /** Kept memory count displayed on ticket metadata and Pass Details back. */
  memoryCount?: number;
  /** Whether the agent is linked to iMessage. */
  imessageLinked?: boolean;
  /** Whether the human steward verified this ID Card over iMessage. */
  imessageVerified?: boolean;
  /** Real 64-char hex secp256k1 public key matching Polyphonic Desktop. */
  publicKey?: string;
  /** Whether the private key is in self-custody locally or encrypted in Mnemos vault. */
  keyCustody?: 'vault' | 'self_custody';
  /** BIP-340 Schnorr birth signature from the human steward. */
  birthSignature?: string;
  /** Human steward's 64-char hex public key. */
  stewardPublicKey?: string;
  /** Optional phone number included on the pass and exported RFC 2426 vCard 3.0. */
  phoneNumber?: string;
  /** Optional organization name for vCard (`Polyphonic` default, `NODE 01` in cipher mode). */
  orgName?: string;
  /** Verification host label (`polyphonic.chat` default, `node-01.org` in cipher mode). */
  host?: string;
  /** ARG half-cipher key side (`'A' | 'B'`), used when `mode === 'cipher'`. */
  keyType?: 'A' | 'B';
  /** ARG 5-char Crockford code, used when `mode === 'cipher'`. */
  keyCode?: string;
  /** ARG unit codename, used when `mode === 'cipher'`. */
  agentCodename?: string;
  /** Render crisp 1-bit pixel edges in `'cipher'` mode (default `true`). */
  pixelated?: boolean;
  /** Force a specific Apple Wallet edition on the front face (`'auto'` switches Lid in dark, Tag in Paper). */
  edition?: 'auto' | WalletCardEdition;
  /** Show action pills row (`Download PNG`, `Save Contact (.vcf)`, `Copy ID`) (default `true`). */
  showActions?: boolean;
  /** Optional expand-to-lightbox callback; receives freshly rendered PNG bytes and metadata. */
  onExpand?: (payload: {
    pngBytes: Uint8Array;
    fingerprint: string;
    title: string;
    filename: string;
    edition: WalletCardEdition | 'cipher';
  }) => void;
  /** Controlled initial flipped state (default `false`). */
  defaultFlipped?: boolean;
  /** Optional CSS class applied to outer wrapper. */
  className?: string;
}

const MAX_TILT_DEG = 4.5;

function slugifyFilePart(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || fallback;
}

function resolveActiveEdition(edition: 'auto' | WalletCardEdition): WalletCardEdition {
  if (edition === 'lid' || edition === 'tag') return edition;
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (!root.classList.contains('dark')) {
      return 'tag';
    }
  }
  return 'lid';
}

export const AgentIdentityCard: React.FC<AgentIdentityCardProps> = ({
  mode = 'companion',
  glyphSeed,
  agentId,
  name,
  handle,
  unitNumber,
  role = 'COMPANION',
  model,
  firstWords,
  hatchedDate,
  memoryCount = 0,
  imessageLinked = false,
  imessageVerified = false,
  publicKey,
  keyCustody,
  birthSignature,
  stewardPublicKey,
  phoneNumber,
  orgName,
  host,
  keyType = 'A',
  keyCode = '749K2',
  agentCodename,
  pixelated = true,
  edition = 'auto',
  showActions = true,
  onExpand,
  defaultFlipped = false,
  className,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const cipherCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const tiltRafRef = useRef<number | null>(null);
  const pendingPointerRef = useRef<{ x: number; y: number } | null>(null);

  const [flipped, setFlipped] = useState(defaultFlipped);
  const [tilting, setTilting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  const isCipher = mode === 'cipher';

  const cleanHandle = useMemo(() => {
    const raw = (handle || slugifyFilePart(name, 'mind')).replace(/^@+/, '').trim();
    return raw || 'mind';
  }, [handle, name]);

  const effectiveSeed = (publicKey && /^[a-f0-9]{64}$/i.test(publicKey) ? publicKey.toLowerCase() : '') || glyphSeed || cleanHandle || name || 'polyphonic';

  const walletSpec = useMemo(
    () =>
      normalizeWalletCardSpec({
        agentId: agentId || effectiveSeed,
        handle: cleanHandle,
        displayName: name || 'Luca',
        glyphSeed: effectiveSeed,
        publicKey,
        keyCustody,
        birthSignature,
        stewardPublicKey,
        unitNumber,
        sealedMemories: memoryCount,
        firstWords,
        role,
        model,
        createdAt: hatchedDate,
        imessageLinked,
        imessageVerified,
        phoneNumber,
        host: host || 'polyphonic.chat',
      }),
    [
      agentId,
      effectiveSeed,
      cleanHandle,
      name,
      publicKey,
      keyCustody,
      birthSignature,
      stewardPublicKey,
      unitNumber,
      memoryCount,
      firstWords,
      role,
      model,
      hatchedDate,
      imessageLinked,
      imessageVerified,
      phoneNumber,
      host,
    ],
  );

  const cipherOptions = useMemo<IdentityCardRenderOptions | null>(() => {
    if (!isCipher) return null;
    return {
      mode: 'cipher',
      keyType,
      keyCode,
      agentCodename: agentCodename || name || 'UNIT-74',
      glyphSeed: effectiveSeed,
      host: host || 'node-01.org',
    };
  }, [isCipher, keyType, keyCode, agentCodename, name, effectiveSeed, host]);

  const cipherGlyph = useMemo(() => (isCipher ? identityGlyph(effectiveSeed) : null), [isCipher, effectiveSeed]);
  const cipherGlyphPath = useMemo(() => (cipherGlyph ? glyphToSvgPath(cipherGlyph, 0.28) : ''), [cipherGlyph]);

  const fingerprint = useMemo(() => fingerprintFromSeed(effectiveSeed), [effectiveSeed]);
  const idLabel = `ID:${fingerprint}`;

  const fileSlug = useMemo(
    () => slugifyFilePart(isCipher ? agentCodename || name : cleanHandle, 'mind'),
    [isCipher, agentCodename, name, cleanHandle],
  );

  useEffect(() => {
    if (!isCipher || !cipherOptions || !cipherCanvasRef.current) return;
    renderCardToCanvas(cipherCanvasRef.current, cipherOptions);
  }, [isCipher, cipherOptions]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (tiltRafRef.current !== null) {
        window.cancelAnimationFrame(tiltRafRef.current);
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
      pendingPointerRef.current = { x: ev.clientX, y: ev.clientY };
      if (tiltRafRef.current !== null) return;

      tiltRafRef.current = window.requestAnimationFrame(() => {
        tiltRafRef.current = null;
        const pt = pendingPointerRef.current;
        const root = rootRef.current;
        const stage = stageRef.current;
        if (!pt || !root || !stage) return;

        const rect = stage.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        const nx = Math.max(-1, Math.min(1, ((pt.x - rect.left) / rect.width) * 2 - 1));
        const ny = Math.max(-1, Math.min(1, ((pt.y - rect.top) / rect.height) * 2 - 1));

        const rx = (-ny * MAX_TILT_DEG).toFixed(2);
        const ry = (nx * MAX_TILT_DEG).toFixed(2);
        const holoPos = (50 + nx * 36 + ny * 18).toFixed(1);
        const holoAngle = (118 + nx * 12).toFixed(1);
        const gx = (50 + nx * 38).toFixed(1);
        const gy = (50 + ny * 38).toFixed(1);
        const intensity = Math.min(1, 0.36 + Math.hypot(nx, ny) * 0.56).toFixed(3);

        root.style.setProperty('--tilt-rx', `${rx}deg`);
        root.style.setProperty('--tilt-ry', `${ry}deg`);
        root.style.setProperty('--holo-pos', `${holoPos}%`);
        root.style.setProperty('--holo-angle', `${holoAngle}deg`);
        root.style.setProperty('--holo-gx', `${gx}%`);
        root.style.setProperty('--holo-gy', `${gy}%`);
        root.style.setProperty('--holo-opacity', intensity);

        setTilting((prev) => (prev ? prev : true));
      });
    },
    [prefersReducedMotion],
  );

  const resetTilt = useCallback(() => {
    pendingPointerRef.current = null;
    if (tiltRafRef.current !== null) {
      window.cancelAnimationFrame(tiltRafRef.current);
      tiltRafRef.current = null;
    }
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

  const buildCurrentPng = useCallback((): { bytes: Uint8Array; filename: string; active: WalletCardEdition | 'cipher' } | null => {
    if (isCipher && cipherOptions) {
      return {
        bytes: renderCardPngBytes(cipherOptions),
        filename: `${fileSlug}-key-${keyType.toLowerCase()}.png`,
        active: 'cipher',
      };
    }
    const active = resolveActiveEdition(edition);
    const bytes = renderWalletCardPngBytes(walletSpec, active, 2);
    if (!bytes) return null;
    return {
      bytes,
      filename: `${fileSlug}-${active === 'tag' ? 'tag' : 'lid'}-card.png`,
      active,
    };
  }, [isCipher, cipherOptions, fileSlug, keyType, edition, walletSpec]);

  const handleDownloadPng = useCallback(() => {
    const result = buildCurrentPng();
    if (!result) return;
    downloadBlob(result.bytes, result.filename, 'image/png');
  }, [buildCurrentPng]);

  const handleSaveVCard = useCallback(() => {
    const vcf = buildAgentVCard({
      mode: isCipher ? 'arg' : 'companion',
      displayName: name,
      agentCodename: agentCodename || name,
      orgName: orgName || (isCipher ? 'NODE 01' : 'Polyphonic'),
      phoneNumber,
      glyphSeed: effectiveSeed,
      keyType: isCipher ? keyType : '',
      keyCode: isCipher ? keyCode : '',
      host: host || (isCipher ? 'node-01.org' : 'polyphonic.chat'),
    });
    downloadBlob(vcf, `${fileSlug}.vcf`, 'text/vcard;charset=utf-8');
  }, [isCipher, name, agentCodename, orgName, phoneNumber, effectiveSeed, keyType, keyCode, host, fileSlug]);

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
        const ok = document.execCommand('copy');
        ta.remove();
        if (!ok) throw new Error('Copy command failed');
      }
      setCopyError(false);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
      setCopyError(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopyError(false), 2200);
    }
  }, [idLabel]);

  const handleExpand = useCallback(() => {
    if (!onExpand) return;
    const result = buildCurrentPng();
    if (!result) return;
    onExpand({
      pngBytes: result.bytes,
      fingerprint,
      title: isCipher ? `${agentCodename || name} · KEY-${keyType}` : `${name} — No. ${walletSpec.unitStr}`,
      filename: result.filename,
      edition: result.active,
    });
  }, [onExpand, buildCurrentPng, fingerprint, isCipher, agentCodename, name, keyType, walletSpec.unitStr]);

  return (
    <div
      ref={rootRef}
      className={['poly-idcard', isCipher ? 'poly-idcard--cipher' : 'poly-idcard--wallet', className]
        .filter(Boolean)
        .join(' ')}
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
              ? `${name} pass details. Activate to show identity card front.`
              : `${name} identity card (${idLabel}). Activate to flip for pass details.`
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
            <div className="poly-idcard__face poly-idcard__face--front" aria-hidden={flipped}>
              {isCipher ? (
                <canvas
                  ref={cipherCanvasRef}
                  width={CARD_WIDTH}
                  height={CARD_HEIGHT}
                  className={[
                    'poly-idcard__canvas',
                    pixelated ? 'poly-idcard__canvas--pixelated' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-label={`${name} cipher plate`}
                />
              ) : (
                <WalletCardFrontFace spec={walletSpec} edition={edition} />
              )}
              <span className="poly-idcard__silver" aria-hidden="true" />
              <span className="poly-idcard__holo" aria-hidden="true" />
              <span className="poly-idcard__rim" aria-hidden="true" />
            </div>

            <div
              className={[
                'poly-idcard__face',
                'poly-idcard__face--back',
                isCipher ? 'poly-idcard__face--back-paper' : 'poly-idcard__face--back-wallet',
              ].join(' ')}
              aria-hidden={!flipped}
            >
              {isCipher && cipherGlyph ? (
                <>
                  <div className="poly-idcard__back-top">
                    <span className="poly-idcard__back-eyebrow">NODE 01 // REGISTER</span>
                    <span className="poly-idcard__back-id">{idLabel}</span>
                  </div>
                  <div className="poly-idcard__back-hero">
                    <span className="poly-idcard__seal-tile" aria-hidden="true">
                      <svg className="poly-idcard__seal-svg" viewBox="0 0 7 7" fill="currentColor">
                        <path d={cipherGlyphPath} />
                      </svg>
                    </span>
                    <div className="poly-idcard__back-identity">
                      <p className="poly-idcard__back-name">{agentCodename || name}</p>
                      <p className="poly-idcard__back-handle">
                        KEY-{keyType} · {keyCode}
                      </p>
                    </div>
                  </div>
                  <div className="poly-idcard__back-foot">
                    <span>{cipherGlyph.symmetry} · {cipherGlyph.lit}/49 lit</span>
                    <span>{host || 'node-01.org'}</span>
                  </div>
                </>
              ) : (
                <WalletPassBackFace spec={walletSpec} />
              )}
              <span className="poly-idcard__back-sheen" aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>

      <div className="poly-idcard__hint">
        <span>{idLabel}</span>
        <span className="poly-idcard__hint-actions">
          <button
            type="button"
            className="poly-idcard__flip-link"
            onClick={toggleFlip}
            aria-pressed={flipped}
          >
            <RotateCw size={10} strokeWidth={1.8} aria-hidden="true" />
            <span>{flipped ? 'Show front' : 'Flip for details'}</span>
          </button>
          {onExpand && (
            <button
              type="button"
              className="poly-idcard__expand-inline"
              onClick={handleExpand}
              aria-label={`Expand ${name} identity card`}
              title="Expand card"
            >
              <Maximize2 size={10.5} strokeWidth={1.8} aria-hidden="true" />
            </button>
          )}
        </span>
      </div>

      {showActions && (
        <div className="poly-idcard__actions" role="group" aria-label="Identity card actions">
          <button
            type="button"
            className="poly-idcard__pill poly-agent-room__card-action"
            aria-label="Save image (Download PNG)"
            onClick={handleDownloadPng}
          >
            <Download size={12} strokeWidth={1.75} aria-hidden="true" />
            <span>Save image</span>
          </button>
          <button
            type="button"
            className="poly-idcard__pill poly-agent-room__card-action"
            aria-label="Add contact — Save Contact (.vcf)"
            onClick={handleSaveVCard}
          >
            <UserPlus size={12} strokeWidth={1.75} aria-hidden="true" />
            <span>Add contact</span>
          </button>
          <button
            type="button"
            className="poly-idcard__pill poly-agent-room__card-action"
            onClick={handleCopyId}
            data-copied={copied ? 'true' : 'false'}
            aria-live="polite"
          >
            {copied ? (
              <>
                <Check size={12} strokeWidth={2} aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : copyError ? (
              <>
                <Copy size={12} strokeWidth={1.75} aria-hidden="true" />
                <span>Copy failed</span>
              </>
            ) : (
              <>
                <Copy size={12} strokeWidth={1.75} aria-hidden="true" />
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
