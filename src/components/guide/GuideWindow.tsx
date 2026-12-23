import { forwardRef, useLayoutEffect, useRef, useImperativeHandle, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, GripHorizontal, Minus, Square } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { useFloatingWindow, type WindowControls } from './useFloatingWindow';
import { resizeEdges } from './windowGeometry';
import './guideWindow.css';

export type { WindowControls } from './useFloatingWindow';

export function GuideName() {
  return (
    <>
      <span className="ch-chat-brand">Polyphonic </span>Guide
    </>
  );
}

// Both conversations float over the page and leave its layout untouched.
export function GuideWindow({
  controls,
  workspace = false,
  children,
}: {
  controls: WindowControls;
  workspace?: boolean;
  children: ReactNode;
}) {
  const windowRef = useFloatingWindow(controls, workspace);
  return (
    <aside
      ref={windowRef}
      id={workspace ? 'commons-agent-chat' : 'polyphonic-guide'}
      aria-label={workspace ? 'Agent chat' : 'Polyphonic Guide'}
      className="luca-guide-panel ch-agent-chat"
      data-workspace={workspace || undefined}
      data-exiting={controls.exiting || undefined}
      hidden={!controls.visible && !controls.exiting}
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing &&
          !document.querySelector(':is([role=menu], [role=dialog]):not([aria-hidden="true"], [hidden])')
        ) {
          event.preventDefault();
          controls.minimize();
        }
      }}
    >
      <div className="ch-chat-content">{children}</div>
      {resizeEdges.map((edge) => (
        <span key={edge} data-chat-resize={edge} aria-hidden="true" />
      ))}
    </aside>
  );
}

export function WindowHeader({
  controls,
  identity,
  children,
}: {
  controls: WindowControls;
  identity: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="ch-chat-head">
      {identity}
      <span
        className="ch-chat-grip"
        role="group"
        tabIndex={0}
        aria-label="Move and resize chat"
        aria-description="Arrow keys move between corners. Shift and arrow keys resize. Home resets to the bottom right."
        title="Drag to a corner · Double-click to reset"
      >
        <GripHorizontal aria-hidden="true" />
      </span>
      {children}
      <button
        type="button"
        className="ch-chat-icon"
        title="Minimize"
        aria-label="Minimize chat"
        onClick={controls.minimize}
      >
        <Minus />
      </button>
    </header>
  );
}

// Follow replies only while the reader is at the end. Observing both boxes
// covers rewrapping, keyboard changes, and rich text settling after
// a streamed reply. No layout read is needed for each individual token.
export function WindowLog({
  visible,
  label,
  last,
  busy,
  onUnread,
  children,
}: {
  visible: boolean;
  label: string;
  last?: { id: string; role: string };
  busy: boolean;
  onUnread?: (unread: boolean) => void;
  children: ReactNode;
}) {
  const log = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const pin = useRef(true);
  const previous = useRef<string>();
  const [away, setAway] = useState(false);
  // Before anything is said, the beginning is the latest there is.
  const said = useRef(false);
  said.current = Boolean(last || busy);
  function follow() {
    const el = log.current;
    if (el) el.scrollTop = said.current ? el.scrollHeight : 0;
    pin.current = true;
    setAway(false);
  }
  useLayoutEffect(() => {
    if (!last || (last.role === 'user' && previous.current !== last.id)) pin.current = true;
    if (last?.role === 'assistant' && !visible && previous.current && previous.current !== last.id)
      onUnread?.(true);
    previous.current = last?.id;
    if (visible && pin.current) follow();
  }, [last, visible, onUnread]);
  useLayoutEffect(() => {
    if (!visible) return;
    const logEl = log.current;
    const contentEl = content.current;
    if (!logEl || !contentEl) return;
    const observer = new ResizeObserver(() => {
      if (pin.current) follow();
    });
    observer.observe(logEl);
    observer.observe(contentEl);
    return () => observer.disconnect();
  }, [visible]);
  return (
    <div className="ch-chat-body">
      <div
        className="ch-chat-log"
        role="log"
        aria-label={label}
        aria-live="polite"
        aria-busy={busy}
        tabIndex={0}
        ref={log}
        onScroll={(event) => {
          const el = event.currentTarget;
          if (!visible || !el.clientHeight) return;
          el.toggleAttribute('data-scrolled', el.scrollTop > 2);
          pin.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          setAway(!pin.current);
        }}
      >
        <div className="ch-chat-messages" ref={content}>
          {children}
        </div>
      </div>
      {away && (last || busy) && (
        <button
          type="button"
          className="ch-chat-icon ch-chat-down"
          aria-label="Latest message"
          onClick={(event) => {
            follow();
            if (event.detail === 0) log.current?.focus({ preventScroll: true });
          }}
        >
          <ArrowDown />
        </button>
      )}
    </div>
  );
}

interface InputProps {
  visible: boolean;
  label: string;
  submitLabel: string;
  value: string;
  edit: (text: string) => void;
  send: () => void;
  stop?: () => void;
  disabled: boolean;
  readOnly?: boolean;
  /** The id of a line that says whose words these are and who will see them. */
  describedBy?: string;
  children?: ReactNode;
}

function sizeInput(el: HTMLTextAreaElement) {
  const offset = el.scrollTop;
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
  el.scrollTop = offset;
}

export const WindowInput = forwardRef<HTMLTextAreaElement, InputProps>(function WindowInput(
  { visible, label, submitLabel, value, edit, send, stop, disabled, readOnly, describedBy, children },
  ref,
) {
  const field = useRef<HTMLTextAreaElement>(null);
  const mobile = useIsMobile();
  useImperativeHandle(ref, () => field.current, []);
  useLayoutEffect(() => {
    if (field.current && visible) sizeInput(field.current);
  }, [value, visible]);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el || !visible) return;
    // Observe the input itself so removing a source button rewraps a draft
    // too. Only a width change needs a new measurement.
    let width = 0;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0 && width !== entry.contentRect.width) {
        width = entry.contentRect.width;
        sizeInput(el);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div className="ch-chat-compose">
      {children}
      <textarea
        ref={field}
        rows={1}
        value={value}
        placeholder={label + '…'}
        readOnly={readOnly}
        aria-label={label}
        aria-describedby={describedBy}
        onChange={(e) => edit(e.target.value)}
        onKeyDown={(e) => {
          if (
            e.key === 'Enter' &&
            (!mobile || e.metaKey || e.ctrlKey) &&
            !e.shiftKey &&
            !e.nativeEvent.isComposing
          ) {
            e.preventDefault();
            if (!disabled) send();
          }
        }}
      />
      <button
        className="ch-chat-send"
        type="button"
        aria-label={stop ? 'Stop reply' : submitLabel}
        data-stop={!!stop || undefined}
        disabled={!stop && disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={stop ?? send}
      >
        <ArrowUp aria-hidden="true" />
        <Square fill="currentColor" aria-hidden="true" />
      </button>
    </div>
  );
});

export function WaitingFor({ name, saving }: { name: string; saving?: boolean }) {
  return (
    <span
      className="ch-chat-wait"
      role="status"
      aria-label={saving ? 'Sending message' : 'Waiting for ' + name}
    >
      <i />
      <i />
      <i />
    </span>
  );
}
