import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatCreatorNames } from '../format';
import { commonsLink } from '../session';
import type { ArticleReference } from '../types';
import { articlePath, referenceTitle, safeURL } from './model';

export function Reference({ source, preview = false }: { source: ArticleReference; preview?: boolean }) {
  const title = referenceTitle(source);
  const url = safeURL(source.url);
  const authors =
    'author' in source && (source.creators?.length ? formatCreatorNames(source.creators) : source.author);
  return (
    <div>
      {source.post && !preview ? (
        <Link to={articlePath(source.post)} state={{ fromCommons: true }}>
          {title}&nbsp;
          <ArrowUpRight size={14} />
        </Link>
      ) : url ? (
        <a rel="noopener noreferrer nofollow" target="_blank" href={url}>
          {title}&nbsp;
          <ArrowUpRight size={14} />
          <small>{new URL(url).host}</small>
        </a>
      ) : (
        title
      )}
      {authors && <small>{authors} · Polyphonic</small>}
      {source.post && !preview && (
        <span className="cl-print-source">{commonsLink(articlePath(source.post))}</span>
      )}
    </div>
  );
}
