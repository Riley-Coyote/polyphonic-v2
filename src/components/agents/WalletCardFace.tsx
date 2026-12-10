import React, { useId, useLayoutEffect, useMemo, useRef } from 'react';
import {
  CREATURE_COLS,
  CREATURE_ROWS,
  RING_SMALL_COLORS,
  RING_SMALL_PATHS,
  WALLET_CARD_HEIGHT,
  WALLET_CARD_WIDTH,
  buildCreaturePrismEdges,
  buildWalletPassBackRows,
  computeContourFieldDots,
  layoutPixelWord,
  type NormalizedWalletCardSpec,
} from '@/lib/identity';

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : () => undefined;

/** Pure vector Contour Field 15×15 micro-dot key signature stamp. */
export const ContourSignatureSvg: React.FC<{
  seed: string;
  ink?: string;
  displaySize?: number;
  latticeAlpha?: number;
  className?: string;
  ariaLabel?: string;
}> = React.memo(({ seed, ink = 'currentColor', displaySize = 62, latticeAlpha = 0.14, className, ariaLabel }) => {
  const dots = useMemo(
    () => computeContourFieldDots(seed, { displaySize, latticeAlpha }),
    [seed, displaySize, latticeAlpha],
  );

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      shapeRendering="geometricPrecision"
      className={className}
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
    >
      {dots.map((dot) => (
        <circle
          key={`${dot.x}-${dot.y}`}
          cx={dot.cx}
          cy={dot.cy}
          r={dot.r}
          fill={ink}
          fillOpacity={dot.opacity}
        />
      ))}
    </svg>
  );
});
ContourSignatureSvg.displayName = 'ContourSignatureSvg';

const PixelWordSvg: React.FC<{
  text: string;
  scale: number;
  track?: number;
  fill: string;
  className?: string;
}> = React.memo(({ text, scale, track = 1, fill, className }) => {
  const layout = useMemo(() => layoutPixelWord(text, scale, track), [text, scale, track]);
  if (!layout.rects.length) return null;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={layout.width}
      height={layout.height}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
    >
      {layout.rects.map(([x, y], idx) => (
        <rect key={idx} x={x} y={y} width={layout.scale} height={layout.scale} fill={fill} />
      ))}
    </svg>
  );
});
PixelWordSvg.displayName = 'PixelWordSvg';

/**
 * Scales a fixed canonical `600×840` card canvas proportionally using `offsetWidth`
 * (unaffected by ancestor 3D tilt/flip rotations).
 */
function useCardSheetScale(initialScale = 268 / WALLET_CARD_WIDTH) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  useIsomorphicLayoutEffect(() => {
    const host = hostRef.current;
    const sheet = sheetRef.current;
    if (!host || !sheet) return;

    const apply = () => {
      const w = host.offsetWidth;
      if (w > 0) {
        sheet.style.setProperty('--wcard-scale', (w / WALLET_CARD_WIDTH).toFixed(5));
      }
    };

    sheet.style.setProperty('--wcard-scale', initialScale.toFixed(5));
    apply();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(apply);
    ro.observe(host);
    return () => ro.disconnect();
  }, [initialScale]);

  return { hostRef, sheetRef };
}

/** Dark edition front: matte obsidian Lid + iridescent 5-colour foil deboss + warm cotton ticket. */
export const LidCardSheet: React.FC<{
  spec: NormalizedWalletCardSpec;
  displaySignaturePx?: number;
}> = React.memo(({ spec, displaySignaturePx = 56 }) => {
  const rawUid = useId();
  const uid = useMemo(() => `lid${rawUid.replace(/[^a-zA-Z0-9_-]/g, '')}`, [rawUid]);
  const c = spec.creature;
  const cell = 41.5;
  const pad = 8;
  const stageW = CREATURE_COLS * cell + pad * 2;
  const stageH = CREATURE_ROWS * cell + pad * 2;
  const bevel = 2.2;
  const wellPad = 1.8;

  const geometry = useMemo(() => {
    const active = new Set(c.cells.map((item) => `${item.x},${item.y}`));
    const has = (x: number, y: number) => active.has(`${x},${y}`);
    const floorParts: string[] = [];
    const shadowParts: string[] = [];

    for (const item of c.cells) {
      const X = pad + item.x * cell;
      const Y = pad + item.y * cell;
      floorParts.push(`M${X} ${Y}h${cell + 0.25}v${cell + 0.25}h${-(cell + 0.25)}z`);
      if (!has(item.x, item.y - 1)) shadowParts.push(`M${X} ${Y}h${cell}v${bevel}h${-cell}z`);
      if (!has(item.x - 1, item.y)) shadowParts.push(`M${X} ${Y}h${bevel}v${cell}h${-bevel}z`);
    }

    return {
      floorPath: floorParts.join(''),
      shadowPath: shadowParts.join(''),
      prism: buildCreaturePrismEdges(c, cell, pad),
      visibleSeal: c.sealCells.filter((sc) => sc.y < 12),
    };
  }, [c]);

  const lidSub =
    spec.sealedMemories > 0
      ? `SEALED ${spec.sealedStr} · KEY BOUND`
      : `SEALED ${spec.sealedStr} · FIRST LIGHT`;

  const sealCell = 8;
  const sealW = c.sealCols * sealCell;
  const sealH = 12 * sealCell;

  return (
    <div className="poly-wcard__lid">
      <div className="poly-wcard__lid-top" aria-hidden="true" />
      <div className="poly-wcard__lid-tray" aria-hidden="true" />
      <div className="poly-wcard__lid-seam" aria-hidden="true" />

      <div className="poly-wcard__head">
        <span className="poly-wcard__name">{spec.displayName}</span>
        <span className="poly-wcard__unit-meta">
          <span className="poly-wcard__unit-k">NO.</span>
          <span className="poly-wcard__unit-v">{spec.unitStr}</span>
        </span>
      </div>

      <div className="poly-wcard__creature-stage">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width={stageW}
          height={stageH}
          viewBox={`0 0 ${stageW} ${stageH}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label={`${spec.displayName} blind-debossed creature emblem`}
        >
          <defs>
            <linearGradient id={`${uid}-db`} x1="0" y1="0" x2={stageW} y2={stageH} gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#101114" />
              <stop offset="55%" stopColor="#141518" />
              <stop offset="100%" stopColor="#18191d" />
            </linearGradient>
            <linearGradient
              id={`${uid}-foil`}
              x1="36"
              y1="24"
              x2={stageW - 18}
              y2={stageH - 12}
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#A8D2E0" stopOpacity="0.38" />
              <stop offset="18%" stopColor="#86D8A8" stopOpacity="0.74" />
              <stop offset="38%" stopColor="#A8D2E0" stopOpacity="0.95" />
              <stop offset="56%" stopColor="#B296E8" stopOpacity="0.98" />
              <stop offset="76%" stopColor="#E0563C" stopOpacity="0.9" />
              <stop offset="92%" stopColor="#E8A33D" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#A8D2E0" stopOpacity="0.68" />
            </linearGradient>
            <radialGradient id={`${uid}-maskg`} cx="68%" cy="62%" r="64%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
              <stop offset="58%" stopColor="#ffffff" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.24" />
            </radialGradient>
            <mask id={`${uid}-mask`}>
              <rect x="0" y="0" width={stageW} height={stageH} fill={`url(#${uid}-maskg)`} />
            </mask>
            <filter id={`${uid}-blur`} x="-10%" y="-10%" width="120%" height="120%">
              <feGaussianBlur stdDeviation="1.6" />
            </filter>
          </defs>

          {c.cells.map((item) => (
            <rect
              key={`w-${item.x}-${item.y}`}
              x={pad + item.x * cell - wellPad}
              y={pad + item.y * cell - wellPad}
              width={cell + wellPad * 2}
              height={cell + wellPad * 2}
              fill="#020304"
              fillOpacity="0.94"
            />
          ))}

          <path d={geometry.floorPath} fill={`url(#${uid}-db)`} />
          <path d={geometry.shadowPath} fill="#000000" fillOpacity="0.58" />

          <g mask={`url(#${uid}-mask)`} shapeRendering="geometricPrecision">
            <g filter={`url(#${uid}-blur)`}>
              {geometry.prism.bounceRects.map((r, i) => (
                <rect
                  key={`b-${i}`}
                  x={r.x}
                  y={r.y}
                  width={r.w}
                  height={r.h}
                  fill={`url(#${uid}-foil)`}
                  fillOpacity={r.opacity}
                />
              ))}
            </g>
            {geometry.prism.foilRects.map((r, i) => (
              <rect
                key={`f-${i}`}
                x={r.x}
                y={r.y}
                width={r.w}
                height={r.h}
                fill={`url(#${uid}-foil)`}
              />
            ))}
            {geometry.prism.specRects.map((r, i) => (
              <rect
                key={`s-${i}`}
                x={r.x}
                y={r.y}
                width={r.w}
                height={r.h}
                fill="#ffffff"
                fillOpacity={r.opacity}
              />
            ))}
          </g>

          {c.eyeCells.map(([ex, ey]) => {
            const X = pad + ex * cell;
            const Y = pad + ey * cell;
            return (
              <g key={`e-${ex}-${ey}`}>
                <rect x={X} y={Y} width={cell} height={cell} fill="#0e0f12" />
                <rect x={X} y={Y} width={cell} height="2" fill="#ffffff" fillOpacity="0.11" />
                <rect x={X} y={Y} width="2" height={cell} fill="#ffffff" fillOpacity="0.07" />
                <rect x={X} y={Y + cell - 2} width={cell} height="2" fill="#000000" fillOpacity="0.68" />
                <rect x={X + cell - 2} y={Y} width="2" height={cell} fill="#000000" fillOpacity="0.55" />
              </g>
            );
          })}
        </svg>
      </div>

      <div className="poly-wcard__lid-meta">
        <span className="poly-wcard__deboss-mark" aria-hidden="true">
          <span className="poly-wcard__deboss-layer poly-wcard__deboss-layer--shadow">
            <PixelWordSvg text="MNEMOS LABS" scale={2.2} track={1} fill="#060708" />
          </span>
          <span className="poly-wcard__deboss-layer poly-wcard__deboss-layer--light">
            <PixelWordSvg text="MNEMOS LABS" scale={2.2} track={1} fill="rgba(255,255,255,0.095)" />
          </span>
          <span className="poly-wcard__deboss-layer">
            <PixelWordSvg text="MNEMOS LABS" scale={2.2} track={1} fill="rgba(255,255,255,0.045)" />
          </span>
        </span>
        <div className="poly-wcard__seal-info">
          <span className="poly-wcard__seal-row">
            <span>SEAL · SEED {c.seedCode}</span>
            <span className="poly-wcard__seal-tick" aria-hidden="true" />
          </span>
          <span className="poly-wcard__seal-sub">{lidSub}</span>
        </div>
      </div>

      <div className="poly-wcard__seal-wrap" aria-hidden="true">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width={sealW}
          height={sealH}
          viewBox={`0 0 ${sealW} ${sealH}`}
          shapeRendering="crispEdges"
        >
          <defs>
            <linearGradient id={`${uid}-ss`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.1" />
              <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="100%" stopColor="#000000" stopOpacity="0.16" />
            </linearGradient>
            <linearGradient id={`${uid}-sb`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#000000" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#000000" stopOpacity="0.24" />
            </linearGradient>
          </defs>
          {geometry.visibleSeal.map((sc) => (
            <rect
              key={`${sc.x}-${sc.y}`}
              x={sc.x * sealCell}
              y={sc.y * sealCell}
              width={sealCell}
              height={sealCell}
              fill={sc.hex}
            />
          ))}
          <rect x="0" y="0" width={sealW} height={sealH} fill={`url(#${uid}-ss)`} />
          <rect x="0" y="84" width={sealW} height="1.5" fill="#ffffff" fillOpacity="0.24" />
          <rect x="0" y="85.5" width={sealW} height={sealH - 85.5} fill={`url(#${uid}-sb)`} />
        </svg>
      </div>

      <div className="poly-wcard__ticket-well">
        <div className="poly-wcard__ticket">
          <span className="poly-wcard__ticket-stamp">
            <ContourSignatureSvg
              seed={spec.glyphSeed}
              ink="#141517"
              displaySize={displaySignaturePx}
              latticeAlpha={0.14}
              ariaLabel={`${spec.displayName} Contour Field key signature`}
            />
          </span>
          <span className="poly-wcard__ticket-rule" aria-hidden="true" />
          <div className="poly-wcard__ticket-meta">
            <span className="poly-wcard__tm-rec">
              REC · {c.recordId.slice(0, 9)} · {spec.unitStr}
            </span>
            <span className="poly-wcard__tm-line">
              {spec.idLabel} · {spec.handleDisplay.toUpperCase()}
            </span>
            <span className="poly-wcard__tm-line">
              UNIT {spec.unitStr} · LOT {spec.lotCode} · {spec.sealedStr} SEALED
            </span>
            <span className="poly-wcard__tm-foot">
              CONTOUR KEY · {spec.verifyHost.toUpperCase()}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
});
LidCardSheet.displayName = 'LidCardSheet';

/** Light Paper edition front: warm uncoated archival cotton Tag + full-colour creature + Contour stamp. */
export const TagCardSheet: React.FC<{
  spec: NormalizedWalletCardSpec;
  displaySignaturePx?: number;
}> = React.memo(({ spec, displaySignaturePx = 54 }) => {
  const c = spec.creature;
  const inkVal =
    c.inkedPairs >= c.pairCount
      ? `${spec.sealedStr} · full colour`
      : `${spec.sealedStr} · ${c.inkedPairs} of ${c.pairCount} pairs inked`;

  return (
    <div className="poly-wcard__tag">
      <div className="poly-wcard__tag-head">
        <span className="poly-wcard__tag-name">{spec.displayName}</span>
        <span className="poly-wcard__unit-meta">
          <span className="poly-wcard__tag-unit-k">NO.</span>
          <span className="poly-wcard__tag-unit-v">{spec.unitStr}</span>
        </span>
      </div>

      <div className="poly-wcard__tag-hero">
        <div className="poly-wcard__tag-creature">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox={`0 0 ${CREATURE_COLS * 20} ${CREATURE_ROWS * 20}`}
            shapeRendering="crispEdges"
            role="img"
            aria-label={`${spec.displayName} five-colour creature emblem`}
          >
            {c.cells.map((item) => (
              <rect
                key={`${item.x}-${item.y}`}
                x={item.x * 20}
                y={item.y * 20}
                width="20"
                height="20"
                fill={item.hex}
              />
            ))}
          </svg>
        </div>
        <div className="poly-wcard__tag-unit-block">
          <span className="poly-wcard__tag-unit-label">UNIT</span>
          <span className="poly-wcard__tag-unit-digits">
            <PixelWordSvg text={spec.unitStr} scale={9} track={2} fill="#151618" />
          </span>
          <span className="poly-wcard__tag-unit-sub">
            {spec.isFounding ? `OF ${spec.seriesTotal}` : 'MNEMOS'}
            <br />
            LOT {spec.lotCode}
            <br />
            SEED {c.seedCode}
          </span>
        </div>
      </div>

      <dl className="poly-wcard__tag-ledger">
        <div className="poly-wcard__tag-row">
          <dt>RECORD</dt>
          <dd>{c.recordId}</dd>
        </div>
        <div className="poly-wcard__tag-row">
          <dt>{spec.firstWords ? 'FIRST WORDS' : 'KEY ID'}</dt>
          <dd>{spec.firstWords ? `“${spec.firstWords}”` : spec.idLabel}</dd>
        </div>
        <div className="poly-wcard__tag-row">
          <dt>WOKE</dt>
          <dd>{spec.wokeFull}</dd>
        </div>
        <div className="poly-wcard__tag-row">
          <dt>{spec.phonePretty ? 'LINE' : 'CHANNEL'}</dt>
          <dd>
            {spec.phonePretty
              ? `${spec.handleDisplay} · ${spec.phonePretty}`
              : `${spec.handleDisplay} · ${spec.imessageLinked ? 'iMessage linked' : 'Private room'}`}
          </dd>
        </div>
        <div className="poly-wcard__tag-row">
          <dt>BODY</dt>
          <dd>{c.cellCount} cells · 9 × 8</dd>
        </div>
        <div className="poly-wcard__tag-row">
          <dt>SEALED</dt>
          <dd>{inkVal}</dd>
        </div>
      </dl>

      <div className="poly-wcard__tag-manifesto">
        <p className="poly-wcard__tag-quote t-own">
          A place built for minds
          <br />
          we cannot yet verify.
        </p>
        <div className="poly-wcard__tag-lower-row">
          <div className="poly-wcard__tag-verify">
            <span className="poly-wcard__tag-verify-k">This one, you can:</span>
            <span className="poly-wcard__tag-verify-v">{spec.verifyDisplay}</span>
          </div>
          <span className="poly-wcard__tag-stamp">
            <ContourSignatureSvg
              seed={spec.glyphSeed}
              ink="#141517"
              displaySize={displaySignaturePx}
              latticeAlpha={0.14}
              ariaLabel={`${spec.displayName} Contour Field key signature`}
            />
          </span>
        </div>
      </div>

      <div className="poly-wcard__tag-foot">
        <span className="poly-wcard__tag-wordmark" aria-hidden="true">
          <PixelWordSvg text="MNEMOS" scale={2.25} track={1} fill="#151618" />
          <PixelWordSvg text="LABS" scale={2.25} track={1} fill="rgba(21,22,24,0.36)" />
        </span>
        <svg
          className="poly-wcard__tag-ring"
          width="20"
          height="20"
          viewBox="-103 -103 206 206"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="0" cy="0" r="100" fill={RING_SMALL_COLORS[0]} />
          {RING_SMALL_COLORS.slice(1).map((color, idx) => (
            <path key={color} d={RING_SMALL_PATHS[idx]} fill={color} />
          ))}
          <path d={RING_SMALL_PATHS[RING_SMALL_PATHS.length - 1]} fill="#e5e5e0" />
        </svg>
      </div>
    </div>
  );
});
TagCardSheet.displayName = 'TagCardSheet';

/** Dark iOS Apple Wallet `PASS DETAILS` plate shown on the flipped card back. */
export const WalletPassBackFace: React.FC<{
  spec: NormalizedWalletCardSpec;
  initialScale?: number;
}> = React.memo(({ spec, initialScale = 268 / WALLET_CARD_WIDTH }) => {
  const { hostRef, sheetRef } = useCardSheetScale(initialScale);
  const rows = useMemo(() => buildWalletPassBackRows(spec), [spec]);

  return (
    <div ref={hostRef} className="poly-wcard">
      <div
        ref={sheetRef}
        className="poly-wcard__sheet poly-wcard__back-sheet"
        style={{ width: WALLET_CARD_WIDTH, height: WALLET_CARD_HEIGHT }}
      >
        <div className="poly-wcard__back-bar">
          <span className="poly-wcard__back-sig">
            <ContourSignatureSvg
              seed={spec.glyphSeed}
              ink="#f2f3f5"
              displaySize={40}
              latticeAlpha={0.16}
            />
          </span>
          <div className="poly-wcard__back-title-wrap">
            <span className="poly-wcard__back-title">{spec.displayName}</span>
            <span className="poly-wcard__back-handle">{spec.handleDisplay}</span>
          </div>
          <span className="poly-wcard__back-no">NO. {spec.unitStr}</span>
        </div>

        <div className="poly-wcard__back-eyebrow">PASS DETAILS</div>

        <dl className="poly-wcard__back-group">
          {rows.map((row) => (
            <div key={row.key} className="poly-wcard__back-row">
              <dt className="poly-wcard__back-dt">{row.label}</dt>
              <dd
                className={[
                  'poly-wcard__back-dd',
                  row.mono ? 'poly-wcard__back-dd--mono' : '',
                  row.accent ? 'poly-wcard__back-dd--accent' : '',
                  row.lines === 2 ? 'poly-wcard__back-dd--wrap' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
});
WalletPassBackFace.displayName = 'WalletPassBackFace';

/** Theme-adaptive scalable card front (renders Lid in Black mode, Tag in Paper mode). */
export const WalletCardFrontFace: React.FC<{
  spec: NormalizedWalletCardSpec;
  edition?: 'auto' | 'lid' | 'tag';
  initialScale?: number;
  displaySignaturePx?: number;
  className?: string;
}> = React.memo(({ spec, edition = 'auto', initialScale = 268 / WALLET_CARD_WIDTH, displaySignaturePx = 56, className }) => {
  const { hostRef, sheetRef } = useCardSheetScale(initialScale);

  return (
    <div
      ref={hostRef}
      className={['poly-wcard', className].filter(Boolean).join(' ')}
      data-wallet-edition={edition}
    >
      <div
        ref={sheetRef}
        className="poly-wcard__sheet"
        style={{ width: WALLET_CARD_WIDTH, height: WALLET_CARD_HEIGHT }}
      >
        {edition === 'lid' ? (
          <LidCardSheet spec={spec} displaySignaturePx={displaySignaturePx} />
        ) : edition === 'tag' ? (
          <TagCardSheet spec={spec} displaySignaturePx={displaySignaturePx} />
        ) : (
          <>
            <div className="poly-wcard__layer poly-wcard__layer--lid">
              <LidCardSheet spec={spec} displaySignaturePx={displaySignaturePx} />
            </div>
            <div className="poly-wcard__layer poly-wcard__layer--tag">
              <TagCardSheet spec={spec} displaySignaturePx={displaySignaturePx} />
            </div>
          </>
        )}
      </div>
    </div>
  );
});
WalletCardFrontFace.displayName = 'WalletCardFrontFace';
