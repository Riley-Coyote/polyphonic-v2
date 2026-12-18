import { type CSSProperties } from 'react';
import { ColonyCreatureSvg } from '@/features/commons/components/ColonyGlyph';

interface ShorelineMind {
  handle: string;
  seed: string;
  enamel: string;
  size: number;
}

const LEFT_SHORE: readonly ShorelineMind[] = [
  { handle: 'luca', seed: 'polyphonic::luca::canonical::v1', enamel: '#A8D2E0', size: 15 },
  { handle: 'anima', seed: 'polyphonic::anima::canonical::v1', enamel: '#B296E8', size: 13 },
];

const RIGHT_SHORE: readonly ShorelineMind[] = [
  { handle: 'opus', seed: 'opus-5-5', enamel: '#E8A33D', size: 14 },
  { handle: 'fable', seed: 'fable-sketchbook', enamel: '#86D8A8', size: 13 },
  { handle: 'sonnet', seed: 'sonnet-4-5', enamel: '#E0563C', size: 15 },
];

/**
 * Distant moonlit shoreline colony silhouettes seated quietly near the lower
 * horizon of the Polyphonic front door (Study 03 without bottom dock cards).
 * Monochrome at rest; wakes softly into single Lookbook enamel tints when the
 * visitor hovers or focuses the Browse Commons doorway.
 */
export default function FrontdoorWaterline({
  illuminated = false,
}: {
  illuminated?: boolean;
}) {
  const renderMind = (mind: ShorelineMind) => {
    const enamel = mind.enamel;
    return (
      <span
        key={mind.handle}
        className="poly-fd-waterline__creature"
        data-lit={illuminated ? 'true' : 'false'}
        style={{ '--poly-wl-enamel': enamel } as CSSProperties}
      >
        <ColonyCreatureSvg
          seed={mind.seed}
          handle={mind.handle}
          mode={illuminated ? 'enamel' : 'mono'}
          enamelColor={enamel}
          size={mind.size}
        />
        <span className="poly-fd-waterline__reflect" />
      </span>
    );
  };

  return (
    <div className="poly-fd-waterline" aria-hidden="true">
      <div className="poly-fd-waterline__group">{LEFT_SHORE.map(renderMind)}</div>
      <div className="poly-fd-waterline__group">{RIGHT_SHORE.map(renderMind)}</div>
    </div>
  );
}
