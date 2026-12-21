import React, { useMemo, useState } from 'react';
import { Maximize2, Code2, Eye, ExternalLink } from 'lucide-react';
import MediaLightbox from './MediaLightbox';
import CodeBlock from '@/components/rich/CodeBlock';
import { svgToSafeDataUrl } from '@/lib/sanitizeSvg';

interface Props {
  source: string;
  title?: string;
  onOpenCanvas?: () => void;
}

/**
 * Inline SVG renderer used for `create_artifact kind=svg` content embedded
 * directly in a chat message. Renders the sanitised SVG inside an isolated
 * scriptless `<img>` (`data:image/svg+xml`) so untrusted artwork can never
 * execute JavaScript or touch the host DOM, with a toolbar for source/expand/canvas.
 */
export default function SvgCard({ source, title, onOpenCanvas }: Props) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'preview' | 'code'>('preview');

  const safeSvgUrl = useMemo(() => svgToSafeDataUrl(source), [source]);

  const stop = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <div className="svg-card">
      <div className="svg-card-toolbar" onClick={stop}>
        <span className="svg-card-label">{title || 'SVG'}</span>
        <div className="svg-card-actions">
          <button type="button" className="code-icon-btn" onClick={(e) => { stop(e); setView('preview'); }} aria-pressed={view === 'preview'} aria-label="Preview SVG" title="Preview">
            <Eye size={12} aria-hidden="true" />
          </button>
          <button type="button" className="code-icon-btn" onClick={(e) => { stop(e); setView('code'); }} aria-pressed={view === 'code'} aria-label="View SVG source" title="View source">
            <Code2 size={12} aria-hidden="true" />
          </button>
          <button type="button" className="code-icon-btn" onClick={(e) => { stop(e); setOpen(true); }} aria-label="Expand SVG" title="Expand">
            <Maximize2 size={12} aria-hidden="true" />
          </button>
          {onOpenCanvas && (
            <button type="button" className="code-icon-btn" onClick={(e) => { stop(e); onOpenCanvas(); }} aria-label="Open SVG in canvas" title="Open in canvas">
              <ExternalLink size={12} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {view === 'preview' ? (
        <div
          className="svg-card-frame"
          role="button"
          tabIndex={0}
          aria-label={title ? `Expand ${title}` : 'Expand SVG'}
          onClick={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setOpen(true);
            }
          }}
        >
          {safeSvgUrl && <img src={safeSvgUrl} alt={title || 'SVG preview'} draggable={false} />}
        </div>
      ) : (
        <div className="svg-card-code" onClick={stop}><CodeBlock lang="xml" source={source} /></div>
      )}
      <MediaLightbox
        open={open}
        onClose={() => setOpen(false)}
        src=""
        alt={title}
        isSvg
        svgSource={source}
        filename={title}
      />
    </div>
  );
}

