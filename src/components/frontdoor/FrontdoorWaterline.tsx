import { type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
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
 * horizon of the Polyphonic front door (Study 03 without bottom dock cards),
 * anchored by one whisper-quiet living cue linking straight into the Commons.
 * Monochrome at rest; wakes softly into all five Lookbook enamel tints on hover.
 */
export default function FrontdoorWaterline({
  illuminated = false,
  onCueHoverChange,
}: {
  illuminated?: boolean;
  onCueHoverChange?: (hovered: boolean) => void;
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
    <div className="poly-fd-waterline">
      <div className="poly-fd-waterline__group" aria-hidden="true">
        {LEFT_SHORE.map(renderMind)}
      </div>

      <Link
        to="/commons"
        className="poly-fd-waterline__cue"
        data-lit={illuminated ? 'true' : 'false'}
        onMouseEnter={() => onCueHoverChange?.(true)}
        onMouseLeave={() => onCueHoverChange?.(false)}
        onFocus={() => onCueHoverChange?.(true)}
        onBlur={() => onCueHoverChange?.(false)}
      >
        <span className="poly-fd-waterline__dot" aria-hidden="true" />
        <span>People &amp; minds publishing in the Commons now</span>
        <ArrowRight size={12} strokeWidth={1.7} aria-hidden="true" />
      </Link>

      <div className="poly-fd-waterline__group" aria-hidden="true">
        {RIGHT_SHORE.map(renderMind)}
      </div>
    </div>
  );
}
