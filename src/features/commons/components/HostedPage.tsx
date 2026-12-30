import { useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, BookOpen, Maximize, MessageCircle, Minimize, Play, RotateCcw, X } from 'lucide-react';
import { pageReplyAction, readingLink, referenceFor, placeInWork } from '../webPage';
import { getPostInteractiveEmbedUrl } from '../worksDedup';
import { MemberActionsContext } from '../home/context';
import type { CommonsPost, CommonsReplyAttachment, CommonsWorkAttachment } from '../types';
import './hostedPage.css';

export type PageVisit = (place: CommonsReplyAttachment, trigger: HTMLButtonElement) => void;
export type PageActions = {
  hostedWork?: CommonsWorkAttachment;
  visitRef?: Ref<PageVisit>;
  onCite?: (place?: CommonsReplyAttachment) => boolean;
};

type Tile = { children: ReactNode; className: string; path: string };

type Props = PageActions & {
  hostedWork: CommonsWorkAttachment;
  url: string;
  title: string;
  poster?: string;
  aspectRatio?: string;
  tile?: Tile;
  onDiscuss?: () => void;
};

// Keep the native tile in the masonry grid. Mount the viewer outside the
// measuring grid so a single work never moves when its lightbox appears.
export function HostedPageTile({ post, ...tile }: Tile & {post: CommonsPost}) {
  const actions = useContext(MemberActionsContext);
  const url = getPostInteractiveEmbedUrl(post);
  if (!url || post.work?.displayMode !== 'page') {
    return <button type="button" className={tile.className} onClick={() => actions?.open(tile.path)}>{tile.children}</button>;
  }
  return (
    <HostedPage key={url} url={url} title={post.title || new URL(url).hostname} hostedWork={post.work}
      tile={tile} onCite={pageReplyAction(post, tile.path, actions)}
      onDiscuss={actions ? () => actions.open(tile.path) : undefined} />
  );
}

export function WebsitePreview({ post, url, place }: { post: CommonsPost; url: string; place?: string }) {
  const [broken, setBroken] = useState(false);
  const work = post.work;
  if (!work) return null;
  const title = post.title || new URL(url).hostname;
  const readingUrl = !place && readingLink(url, work.readingUrl);
  return (
    <div className="ch-review-page">
      <HostedPage key={url} url={url} hostedWork={work} title={title} tile={{
        className: 'ch-review-preview', path: '/commons/review',
        children: <>
          {work.imageUrl && !broken && (
            <img src={work.imageUrl} alt={work.captionNote || ''} referrerPolicy="no-referrer"
              loading="lazy" onError={() => setBroken(true)} />
          )}
          <span>
            <strong><Play aria-hidden size={14} fill="currentColor" />{place || 'Preview website'}</strong>
            {place && post.title && <span>{post.title}</span>}
            <span>{new URL(url).host}</span>
          </span>
        </>,
      }} />
      {readingUrl && <a href={readingUrl} target="_blank" rel="noopener noreferrer">Read as text</a>}
    </div>
  );
}

// Grow from the actual poster or the link in a reply. Only move the outer
// layer. The website sees its final viewport from the very first frame.
function reveal(panel: HTMLDialogElement, source?: HTMLButtonElement) {
  if (!source || !panel.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const a = source.getBoundingClientRect();
  const b = panel.getBoundingClientRect();
  if (!a.width || !b.width) return;
  const x = a.left + a.width / 2 - b.left - b.width / 2;
  const y = a.top + a.height / 2 - b.top - b.height / 2;
  const scale = Math.min(.92, Math.max(.32, Math.min(a.width / b.width, a.height / b.height)));
  panel.animate([
    { transform: `translate(${x}px, ${y}px) scale(${scale})`, opacity: .35 },
    { transform: 'none', opacity: 1 },
  ], { duration: 310, easing: 'cubic-bezier(.2,.82,.22,1)' });
}

// The work runs only after a click, alone in an opaque frame. The parent owns
// its toolbar, the reply field and the decision to post. No login, text, app
// data or permission travels down the optional MessageChannel.
export function HostedPage({ hostedWork, url, title, poster, aspectRatio, visitRef, onCite, tile, onDiscuss }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>();
  const backdropStart = useRef(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const bridge = useRef<MessagePort>();
  const waiting = useRef<number>();
  const timeout = useRef<number>();
  const [active, setActive] = useState<{href: string; revision: number; host?: Element}>();
  const [broken, setBroken] = useState(false);
  const [notice, setNotice] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'lightbox' | 'screen' | 'window'>('lightbox');
  const expanded = mode !== 'lightbox';
  const fullLabel = expanded ? 'Exit full screen' : 'Enter full screen';
  const [timedOut, setTimedOut] = useState(false);
  const safeUrl = active?.href ?? url;
  const readingUrl = readingLink(url, hostedWork.readingUrl);
  const site = new URL(url).hostname;

  function release() {
    window.clearTimeout(waiting.current);
    window.clearTimeout(timeout.current);
    waiting.current = undefined;
    bridge.current?.close();
    bridge.current = undefined;
  }
  useEffect(() => () => release(), []);
  useLayoutEffect(() => {
    if (!active) return;
    const el = dialog.current;
    if (!el) return;
    if (!el.open) {
      el.showModal();
      reveal(el, opener.current);
    }
    const syncFullscreen = () => {
      if (document.fullscreenElement === surface.current) setMode('screen');
      else setMode(current => current === 'screen' ? 'lightbox' : current);
    };
    syncFullscreen();
    document.addEventListener('fullscreenchange',syncFullscreen);
    const handle = window.setTimeout(() => setTimedOut(true), 12000);
    timeout.current = handle;
    return () => {
      document.removeEventListener('fullscreenchange',syncFullscreen);
      window.clearTimeout(handle);
    };
  }, [active]);

  function open(href: string, trigger?: HTMLButtonElement) {
    release();
    if (trigger) {
      opener.current = trigger;
      backdropStart.current = false;
      setMode('lightbox');
    }
    setBusy(false);
    setTimedOut(false);
    setNotice('');
    setReady(false);
    const host = trigger?.closest('.ch-home') ?? document.body;
    setActive(prev => ({href, revision:(prev?.revision ?? 0)+1, host: prev?.host ?? host}));
  }
  useImperativeHandle(visitRef, () => (place, trigger) => {
    const target = placeInWork(url, place);
    if (target?.embedUrl) open(target.embedUrl, trigger);
  });
  function shrink() {
    if (surface.current && document.fullscreenElement === surface.current) {
      void document.exitFullscreen().catch(() => {});
    }
    setMode('lightbox');
  }
  async function toggleFullscreen() {
    if (expanded) return shrink();
    const el = surface.current;
    if (!el) return;
    // Only this parent-owned surface may take the screen. The same sandbox
    // stays mounted, even on devices that only support filling the window.
    if (document.fullscreenEnabled && el.requestFullscreen) {
      try {
        await el.requestFullscreen();
        return;
      } catch { /* A webview or a browser preference can decline the request. */ }
    }
    if (surface.current === el) setMode('window');
  }
  function leave() {
    release();
    shrink();
    dialog.current?.close();
    setActive(undefined);
    opener.current?.focus({preventScroll:true});
    opener.current = undefined;
  }
  function dismiss() {
    // A bridge may send a close request from the original load callback.
    if (dialog.current?.dataset.expanded) shrink();
    else leave();
  }
  function sendToDraft(place?: CommonsReplyAttachment) {
    if (!onCite) return;
    if (!onCite(place)) {
      setNotice('Finish the attachment already in your reply first.');
      return;
    }
    leave();
  }
  function connect() {
    release();
    setBusy(false);
    setReady(false);
    setTimedOut(false);
    setNotice('');
    const w = frame.current?.contentWindow;
    if (!w || typeof MessageChannel === 'undefined') return;
    const {port1, port2} = new MessageChannel();
    bridge.current = port1;
    port1.onmessage = ({data}) => {
      if (bridge.current !== port1 || !dialog.current?.open) return;
      if (data?.type === 'ready' && data.version === 1) setReady(true);
      if (data?.type === 'leave') dismiss();
      if (waiting.current === undefined || (data?.type !== 'reference' && data?.type !== 'private')) return;
      window.clearTimeout(waiting.current);
      waiting.current = undefined;
      setBusy(false);
      if (data.type === 'private') {
        setNotice('This page stays private. Return to a public part of the work to reply.');
        return;
      }
      setNotice('');
      const place = referenceFor(url, data.value);
      if (data.value != null && !place) {
        setNotice('This page could not link this spot. You can still reply to the work.');
        setReady(false);
        return;
      }
      sendToDraft(place);
    };
    // Opaque recipients have no targetable origin. A one-way invitation only.
    w.postMessage({type:'commons:connect',version:1}, '*', [port2]);
  }
  function reply() {
    if (!bridge.current || !ready) return sendToDraft();
    if (waiting.current !== undefined) return;
    setNotice('');
    setBusy(true);
    waiting.current = window.setTimeout(() => {
      waiting.current = undefined;
      setBusy(false);
      setReady(false);
      setNotice('No link returned. You can reply to the whole work.');
    }, 1500);
    bridge.current.postMessage({type:'cite'});
  }
  const viewer = active && (
    <dialog ref={dialog} className="ch-site-dialog" aria-label={title} data-expanded={expanded || undefined}
      onCancel={e => {e.preventDefault(); dismiss()}}
      onPointerDown={e => {backdropStart.current = e.target === e.currentTarget}}
      onClick={e => {
        e.stopPropagation();
        if (backdropStart.current && e.target === e.currentTarget && !expanded) leave();
        backdropStart.current = false;
      }}>
      <div ref={surface} className="ch-site-window">
        <div className="ch-site-top">
          <button type="button" onClick={leave} aria-label="Back to The Commons" title="Close experience">
            <X size={19} aria-hidden/>
          </button>
          <strong title={title}>{title}</strong>
          <div>
            <button type="button" aria-label="Reload experience" title="Reload" onClick={()=>open(safeUrl)}>
              <RotateCcw size={16} aria-hidden/>
            </button>
            <a href={safeUrl} target="_blank" rel="noopener noreferrer" title={'Open original on '+site} aria-label="Open original">
              <ArrowUpRight size={19} aria-hidden/>
            </a>
            <button type="button" className="ch-site-full" aria-label={fullLabel} title={fullLabel}
              onClick={toggleFullscreen}>
              {expanded ? <Minimize size={17} aria-hidden /> : <Maximize size={17} aria-hidden />}
              <span>{expanded ? 'Exit full screen' : 'Full screen'}</span>
            </button>
            {onCite && <button type="button" className="ch-site-reply" onClick={reply} disabled={busy}
              title={ready ? 'Attach this place to a reply in the thread' : 'Return to the thread to write a reply'}>
              <MessageCircle size={16} aria-hidden/>{ready ? 'Reply here' : 'Reply'}
            </button>}
            {!onCite && onDiscuss && <button type="button" className="ch-site-reply" onClick={() => {leave(); onDiscuss()}}>
              <MessageCircle size={16} aria-hidden/>Discussion
            </button>}
          </div>
        </div>
        {mode === 'window' && <span role="status" className="sr-only">Browser full screen unavailable. Filling this window.</span>}
        {(notice || timedOut) && <p role="status">{notice || 'Still loading. Try Open original if the page stays blank.'}</p>}
        <iframe key={active.revision} ref={frame} title={title} src={safeUrl} onLoad={connect}
          sandbox="allow-scripts" referrerPolicy="no-referrer"/>
      </div>
    </dialog>
  );
  if (tile) {
    return (
      <>
        <button type="button" className={tile.className} data-return-point={tile.path}
          aria-haspopup="dialog" onClick={event => open(url, event.currentTarget)}>
          {tile.children}
        </button>
        {active?.host && createPortal(viewer, active.host)}
      </>
    );
  }
  return (
    <div className="ch-site">
      <button type="button" className="ch-site-cover" onClick={event => open(url, event.currentTarget)}
        aria-haspopup="dialog" aria-label={'Open experience: '+title}
        style={{aspectRatio: poster && !broken ? aspectRatio : undefined}}>
        {poster && !broken ?
          <img src={poster} loading="lazy" referrerPolicy="no-referrer" alt={hostedWork.captionNote || title} onError={()=>setBroken(true)} />
          : <span className="ch-site-domain">{site}</span>}
        <span className="ch-site-call"><Play aria-hidden size={14} fill="currentColor"/>Open experience</span>
      </button>
      <div className="ch-site-links">
        {readingUrl && <a href={readingUrl} target="_blank" rel="noopener noreferrer"><BookOpen size={15} aria-hidden/>Read as text</a>}
        <a href={safeUrl} target="_blank" rel="noopener noreferrer">Open original <ArrowUpRight size={15} aria-hidden/></a>
      </div>
      {viewer}
    </div>
  );
}
