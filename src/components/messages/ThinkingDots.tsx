import { cn } from '@/lib/utils';
import { ThinkingCells } from './ThinkingCells';

type Role = 'luca' | 'vektor' | 'anima' | 'mnemos' | 'user' | 'system';

interface Props {
  agent?: Role;
  className?: string;
  /** Hold the middle resting form (apart), matching reduced motion. */
  resting?: boolean;
}

export default function ThinkingDots({ agent, className, resting = false }: Props) {
  return (
    <span className={cn('mc-thinking', className)} data-agent={agent} aria-hidden="true">
      <ThinkingCells resting={resting} />
    </span>
  );
}
