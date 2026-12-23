import { Eye } from 'lucide-react';
import { useObserverStore } from '@/stores/observerStore';
import { formatShortcut } from '@/stores/shellStore';

interface ObserverEyeChipProps {
  threadId: string | null;
  open: boolean;
  onToggle: () => void;
}

/**
 * Composer chip that toggles the Observer well (the floor beneath the
 * composer recesses). The Observer is NOT a selectable agent — it lives
 * behind this dedicated button and watches the conversation in the
 * background.
 */
export function ObserverEyeChip({ threadId, open, onToggle }: ObserverEyeChipProps) {
  const notes = useObserverStore((s) =>
    threadId ? s.notesByThread[threadId] : undefined
  );
  const count = notes?.length ?? 0;
  const shortcut = formatShortcut('⌘J', 'Ctrl+J');

  return (
    <button
      type="button"
      className={`agent-pill${open ? ' targeted' : ''}`}
      title={`Observer (${shortcut}) — open to ask about this conversation`}
      aria-expanded={open}
      aria-pressed={open}
      onClick={onToggle}
      /* No inline colour: an inline declaration beats every CSS rule, which
         would lock the chip out of the toolbar's own five states. `.targeted`
         is the active hook the bar styles against. */
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
    >
      <Eye size={12} aria-hidden="true" />
      <span>observer</span>
      {count > 0 && (
        <span
          style={{
            fontSize: 9,
            fontFamily: 'var(--font-mono)',
            color: 'var(--text-whisper)',
            letterSpacing: 'var(--track-meta)',
          }}
        >
          {count}
        </span>
      )}
    </button>
  );
}

export default ObserverEyeChip;
