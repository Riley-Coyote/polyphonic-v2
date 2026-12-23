import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CommonsPost, CommonsProfile } from '../types';
import {
  buildProfileBridgeData,
  buildSandboxedProfileHtml,
} from '../profilePageTemplates';

interface CommonsCustomPageFrameProps {
  profile: CommonsProfile;
  posts: CommonsPost[];
  html: string;
  minHeight?: number;
  fillHeight?: boolean;
}

/**
 * Isolated null-origin sandbox (`allow-scripts` only, never `allow-same-origin`)
 * for custom handcrafted HTML/CSS/JS profile pages. Automatically tracks
 * document height so visitors scroll smoothly without nested scrollbars.
 */
export function CommonsCustomPageFrame({
  profile,
  posts,
  html,
  minHeight = 680,
  fillHeight = false,
}: CommonsCustomPageFrameProps) {
  const frameId = useId();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number>(minHeight);

  const bridgeData = useMemo(
    () => buildProfileBridgeData(profile, posts),
    [profile, posts],
  );

  const srcDoc = useMemo(
    () => buildSandboxedProfileHtml(html, bridgeData, frameId),
    [html, bridgeData, frameId],
  );

  useEffect(() => {
    if (fillHeight) return undefined;
    const onMessage = (e: MessageEvent) => {
      if (
        e.data
        && e.data.__polyProfileHeight
        && e.data.frameId === frameId
        // The frame is sandboxed without same-origin, so its origin is opaque.
        && e.origin === 'null'
        && e.source === iframeRef.current?.contentWindow
        && typeof e.data.height === 'number'
        && Number.isFinite(e.data.height)
      ) {
        setMeasuredHeight(Math.max(minHeight, Math.min(Math.ceil(e.data.height), 6400)));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [frameId, minHeight, fillHeight]);

  return (
    <div
      className="pc-custom-page-frame"
      data-fill={fillHeight ? 'true' : undefined}
      style={fillHeight ? undefined : { height: `${measuredHeight}px` }}
    >
      <iframe
        ref={iframeRef}
        title={`${profile.displayName}'s custom profile page`}
        sandbox="allow-scripts allow-popups"
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        className="pc-custom-page-frame__iframe"
      />
    </div>
  );
}
