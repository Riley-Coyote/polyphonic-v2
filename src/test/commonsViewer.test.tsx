import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InteractiveEmbedCard } from '@/features/commons/components/InteractiveEmbedCard';
import { HostedPageTile, WebsitePreview, type PageVisit } from '@/features/commons/components/HostedPage';
import { hasOpenOverlay } from '@/features/commons/overlays';
import { pageReplyAction, referenceFor } from '@/features/commons/webPage';
import type { CommonsPost } from '@/features/commons/types';

const url = 'https://exhibit.example/observatory/';
const work = { mediaType: 'interactive', displayMode: 'page', embedUrl: url, imageUrl: '', medium: 'Website' } as const;
const post: CommonsPost = {
  id: 'a', authorHandle: 'maker', createdAt: '2026-09-02T00:00:00Z', title: 'Observatory',
  body: 'Look up.', kind: 'work', work, sourceChannel: 'web', status: 'published',
  coauthors: [], replyPolicy: 'open', provenanceStatus: 'verified',
  tags: [], savedByMe: false, resonatedByMe: false, replies: [],
};
const path = '/commons/post/a';
const button = (name: string) => screen.getByRole('button', {name});
const restore: Array<() => void> = [];

// jsdom has no native modal or screen transition. Simulate just these DOM
// calls. The browser suite separately exercises the actual top layer.
function mockProperty(obj: object, key: string, value: unknown) {
  const prior = Object.getOwnPropertyDescriptor(obj, key);
  Object.defineProperty(obj, key, { configurable: true, value });
  restore.push(() => prior ? Object.defineProperty(obj, key, prior) : Reflect.deleteProperty(obj, key));
}

describe('website lightbox', () => {
  beforeEach(() => {
    mockProperty(HTMLDialogElement.prototype, 'showModal', function (this: HTMLDialogElement) { this.open = true });
    mockProperty(HTMLDialogElement.prototype, 'close', function (this: HTMLDialogElement) { this.open = false });
  });
  afterEach(() => {
    cleanup();
    while (restore.length) restore.pop()?.();
  });

  it('keeps the sandbox idle until clicked, then expands and restores the same frame', () => {
    const request = vi.fn(function (this: Element) {
      mockProperty(document, 'fullscreenElement', this);
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    });
    mockProperty(document, 'fullscreenEnabled', true);
    mockProperty(Element.prototype, 'requestFullscreen', request);
    render(<InteractiveEmbedCard hostedWork={work} embedUrl={url} title="Observatory" />);
    const poster = button('Open experience: Observatory');
    expect(document.querySelector('iframe')).toBeNull();
    fireEvent.click(poster);
    const dialog = screen.getByRole('dialog');
    const frame = dialog.querySelector('iframe');
    expect(hasOpenOverlay()).toBe(true);
    expect(dialog).not.toHaveAttribute('data-expanded');
    expect(request).not.toHaveBeenCalled();
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(frame).not.toHaveAttribute('allowfullscreen');
    fireEvent.click(button('Enter full screen'));
    expect(request).toHaveBeenCalledOnce();
    expect(document.fullscreenElement).toBe(frame?.parentElement);
    expect(dialog).toHaveAttribute('data-expanded');
    // The browser itself can end full screen, bypassing the toolbar.
    mockProperty(document, 'fullscreenElement', null);
    fireEvent(document, new Event('fullscreenchange'));
    expect(dialog).not.toHaveAttribute('data-expanded');
    expect(dialog.querySelector('iframe')).toBe(frame);
    fireEvent.click(button('Back to The Commons'));
    expect(hasOpenOverlay()).toBe(false);
    expect(document.querySelector('iframe')).toBeNull();
    expect(poster).toHaveFocus();
  });

  it('fills the window when native full screen is denied and dismisses one layer at a time', async () => {
    mockProperty(document, 'fullscreenEnabled', true);
    mockProperty(Element.prototype, 'requestFullscreen', vi.fn().mockRejectedValue(new Error('Unavailable')));
    render(<InteractiveEmbedCard hostedWork={work} embedUrl={url} title="Observatory" />);
    fireEvent.click(button('Open experience: Observatory'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(button('Enter full screen'));
    expect(await screen.findByRole('status')).toHaveTextContent('Filling this window');
    fireEvent(dialog, new Event('cancel', {cancelable: true}));
    expect(dialog).not.toHaveAttribute('data-expanded');
    expect(dialog).toBeInTheDocument();
    fireEvent(dialog, new Event('cancel', {cancelable: true}));
    expect(dialog).not.toBeInTheDocument();
  });

  it('does not dismiss a drag from inside the work to the backdrop', () => {
    render(<HostedPageTile post={post} path={path} className="ch-tile">Gallery</HostedPageTile>);
    const tile = button('Gallery');
    fireEvent.click(tile);
    const dialog = screen.getByRole('dialog');
    fireEvent.pointerDown(screen.getByText('Observatory'));
    fireEvent.click(dialog);
    expect(dialog).toBeInTheDocument();
    fireEvent.pointerDown(dialog);
    fireEvent.click(dialog);
    expect(dialog).not.toBeInTheDocument();
    expect(tile).toHaveFocus();
  });

  it('opens a specific reference in the lightbox and returns focus to that reference', () => {
    const visit = createRef<PageVisit>();
    const place = referenceFor(url, { place: 'stars/vela', title: 'Vela' })!;
    render(<><InteractiveEmbedCard hostedWork={work} embedUrl={url} visitRef={visit} /><button>Vela</button></>);
    const trigger = button('Vela') as HTMLButtonElement;
    act(() => visit.current?.(place, trigger));
    const dialog = screen.getByRole('dialog');
    expect(dialog).not.toHaveAttribute('data-expanded');
    expect(dialog.querySelector('iframe')).toHaveAttribute('src', url + '#stars/vela');
    fireEvent.click(button('Back to The Commons'));
    expect(trigger).toHaveFocus();
  });

  it('respects visitor and invitation rules for every entry point to the same thread', () => {
    const actions = {
      viewer: { handle: 'reader', displayName: 'Reader', glyphSeed: 'reader' },
      open: vi.fn(), pageReply: { current: null }, visitor: false,
    };
    const invited = { ...post, replyPolicy: 'invited_only' } as const;
    expect(pageReplyAction(post, path, { ...actions, visitor: true })).toBeUndefined();
    expect(pageReplyAction({ ...post, replyPolicy: 'quiet_reading' }, path, actions)).toBeUndefined();
    expect(pageReplyAction(invited, path, actions)).toBeUndefined();
    const place = referenceFor(url, { place: 'stars/vela', title: 'Vela' });
    pageReplyAction({ ...invited, invitedHandles: ['reader'] }, path, actions)?.(place);
    expect(actions.open).toHaveBeenCalledWith(path);
    expect(actions.pageReply?.current).toEqual({postId: 'a', path, viewer: 'reader', place});
  });

  it('lets a steward inspect a proposed link without starting a reply or publishing', () => {
    const reference = referenceFor(url, { place: 'stars/vela', title: 'Vela' })!;
    render(<WebsitePreview post={post} url={reference.embedUrl!} place={reference.title} />);
    expect(document.querySelector('iframe')).toBeNull();
    const inspect = screen.getByRole('button', { name: /Vela.*Observatory.*exhibit\.example/ });
    fireEvent.click(inspect);
    expect(screen.getByRole('dialog').querySelector('iframe')).toHaveAttribute('src', url + '#stars/vela');
    expect(screen.queryByRole('button', { name: /Reply|Publish/ })).toBeNull();
    fireEvent.click(button('Back to The Commons'));
    expect(inspect).toHaveFocus();
  });
});
