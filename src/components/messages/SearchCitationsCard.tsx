import { ExternalLink } from 'lucide-react';

export interface Citation {
  url: string;
  title?: string;
  snippet?: string;
}

interface Props {
  citations: Citation[];
  query?: string;
}

function sanitizeExternalHttpUrl(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Strip of source chips for Perplexity / web_search results. Tap a chip to
 * open the source in a new tab.
 */
export default function SearchCitationsCard({ citations, query }: Props) {
  if (!Array.isArray(citations) || citations.length === 0) return null;

  return (
    <div className="citations-card">
      <div className="citations-card-head">
        <span className="citations-card-label">Sources</span>
        {query && <span className="citations-card-query" title={query}>{query}</span>}
      </div>
      <div className="citations-card-grid">
        {citations.slice(0, 8).map((c, i) => {
          const safeHref = sanitizeExternalHttpUrl(c.url);
          let host = '';
          if (safeHref) {
            try {
              host = new URL(safeHref).hostname.replace(/^www\./, '');
            } catch {
              host = '';
            }
          }
          const content = (
            <>
              <span className="citation-chip-num">{i + 1}</span>
              <span className="citation-chip-body">
                <span className="citation-chip-title">{c.title || host || c.url}</span>
                <span className="citation-chip-host">
                  {host || 'Unavailable source'}
                  {safeHref ? <ExternalLink size={10} aria-hidden="true" /> : null}
                </span>
              </span>
            </>
          );
          if (!safeHref) {
            return (
              <span
                key={i}
                className="citation-chip"
                title={c.snippet || c.title || undefined}
              >
                {content}
              </span>
            );
          }
          return (
            <a
              key={i}
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="citation-chip"
              title={c.snippet || c.title || safeHref}
            >
              {content}
            </a>
          );
        })}
      </div>
    </div>
  );
}
