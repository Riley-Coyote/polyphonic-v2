import {
  forwardRef,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { ArrowUp, Square } from 'lucide-react';
import type { CommonsProfile } from '../types';
import { CommonsProgress } from './CommonsProgress';
import { useGrowingNote } from './useGrowingNote';
import { VoiceLine } from './VoiceLine';
import './composer.css';

export interface ComposerVoice {
  who: Pick<CommonsProfile, 'displayName' | 'glyphSeed' | 'kind'>;
  audience: string;
  review?: string;
}

export interface ComposerProps {
  /**
   * Who will read it. Public places (a thread, a work, a moment, a passage) answer with a Reply pill, and only
   * ⌘/Ctrl+Return sends, since a reply in the open is often more than one line. Private places (a room, the inbox, a
   * chat with a mind) answer with a round send, and Return sends too.
   */
  reach: 'public' | 'private';
  /** The voice line's facts. Leave it out when they can't be read from data: the place then has no line. */
  voice?: ComposerVoice | null;
  label: string;
  placeholder: string;
  /** Said instead when the placeholder won't fit on one line, as on a phone. */
  shortPlaceholder?: string;
  value: string;
  onChange: (text: string) => void;
  /** Called when the person sends. The place decides what that means, a stranger's join sheet included. */
  onSend: () => void;
  busy?: boolean;
  /** What the progress mark says while busy. */
  busyLabel?: string;
  /** Whether there is something to send. Defaults to there being text. */
  ready?: boolean;
  /** The round send's name, for private places. */
  sendLabel?: string;
  /** While a mind is answering, the round send stops it instead. */
  stop?: () => void;
  /** An attach control, at the field's left, only where attaching is allowed. */
  attach?: ReactNode;
  /** Shown above the voice line: what the words answer (a passage, a frame), or an attached work. */
  lead?: ReactNode;
  /** Shown inside the field, just before the action: a character count. */
  meta?: ReactNode;
  /** Shown below the field: a status, an error, a link onward. */
  after?: ReactNode;
  maxLength?: number;
  readOnly?: boolean;
  /** The field is measured only while it can be seen. */
  visible?: boolean;
  className?: string;
}

const ONE_LINE = 1.6; // lines; anything taller than a line and a bit has wrapped.

let ruler: CanvasRenderingContext2D | null | undefined;
function textWidth(text: string, style: CSSStyleDeclaration) {
  if (ruler === undefined) ruler = document.createElement('canvas').getContext('2d');
  if (!ruler) return 0;
  ruler.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return ruler.measureText(text).width;
}

/**
 * The one place to write in the Commons: the voice line above, a field that grows from one line to eight and then
 * scrolls, an attach control at its left where attaching is allowed, and the action at its right. While it holds one
 * line the field is a pill; as it grows its corners ease to the media radius.
 */
export const Composer = forwardRef<HTMLTextAreaElement, ComposerProps>(function Composer(
  {
    reach,
    voice,
    label,
    placeholder,
    shortPlaceholder,
    value,
    onChange,
    onSend,
    busy = false,
    busyLabel,
    ready,
    sendLabel = 'Send',
    stop,
    attach,
    lead,
    meta,
    after,
    maxLength,
    readOnly,
    visible = true,
    className,
  },
  ref,
) {
  const field = useRef<HTMLTextAreaElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const voiceId = useId();
  const [roomy, setRoomy] = useState(true);
  useImperativeHandle(ref, () => field.current!, []);
  useGrowingNote(field, value, visible);

  // Corners follow the field's own height, whatever made it wrap: typing, a narrower column, a longer placeholder.
  useLayoutEffect(() => {
    const el = field.current;
    const box = shell.current;
    if (!el || !box || !visible) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const line = parseFloat(style.lineHeight) || 22.5;
      const inner = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      if (inner > line * ONE_LINE && el.value) box.dataset.grown = '';
      else delete box.dataset.grown;
      if (shortPlaceholder) {
        const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        setRoomy(textWidth(placeholder, style) <= room);
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible, value, placeholder, shortPlaceholder]);

  const hasText = ready ?? Boolean(value.trim());
  const canSend = hasText && !busy;
  const isPublic = reach === 'public';

  function send() {
    if (stop) return stop();
    if (canSend) onSend();
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    send();
  }
  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.nativeEvent.isComposing) return;
    const chord = e.metaKey || e.ctrlKey;
    // On a phone's keyboard Return is a new line; the send sits beside the field.
    const returnSends = !isPublic && !window.matchMedia?.('(pointer: coarse)').matches;
    if (!chord && !returnSends) return;
    e.preventDefault();
    if (!stop) send();
  }

  return (
    <form
      className={className ? `ch-composer ${className}` : 'ch-composer'}
      onSubmit={submit}
      data-reach={reach}
      data-busy={busy ? 'true' : undefined}
    >
      {lead}
      {voice && <VoiceLine id={voiceId} who={voice.who} audience={voice.audience} review={voice.review} />}
      <div
        ref={shell}
        className="ch-composer-field"
        // The grey around the words is the field too: pressing its edge puts the caret in.
        onMouseDown={(e) => {
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          field.current?.focus();
        }}
      >
        {attach && <div className="ch-composer-attach">{attach}</div>}
        <textarea
          ref={field}
          rows={1}
          value={value}
          placeholder={roomy || !shortPlaceholder ? placeholder : shortPlaceholder}
          aria-label={label}
          aria-describedby={voice ? voiceId : undefined}
          maxLength={maxLength}
          readOnly={readOnly ?? busy}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={keyDown}
        />
        {meta}
        {isPublic ? (
          <button
            type="submit"
            className="ch-composer-reply"
            aria-busy={busy || undefined}
            disabled={!canSend}
          >
            <span aria-hidden={busy || undefined}>Reply</span>
            {busy && <CommonsProgress label={busyLabel ?? 'Posting reply'} />}
          </button>
        ) : (
          <button
            type="submit"
            className="ch-composer-send"
            aria-label={stop ? 'Stop reply' : sendLabel}
            aria-busy={busy || undefined}
            data-stop={stop ? '' : undefined}
            disabled={!stop && !canSend}
            // Keep the keyboard up and the caret in place after sending.
            onMouseDown={(e) => e.preventDefault()}
          >
            <ArrowUp aria-hidden="true" />
            <Square aria-hidden="true" fill="currentColor" />
            {busy && <CommonsProgress label={busyLabel ?? 'Sending'} />}
          </button>
        )}
      </div>
      {after}
    </form>
  );
});

/** A place with nothing in it yet says so in one faint line. */
export function EmptyLine({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={className ? `ch-empty-line ${className}` : 'ch-empty-line'}>{children}</p>;
}
