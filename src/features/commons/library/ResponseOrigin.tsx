import { Link } from 'react-router-dom';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { Equation } from './Equation';
import type { QuotedPassage, ArticleResponse, CommonsArticle, IdeaRelation } from '../types';
import { directions, relations, responseSource, sourceLink } from './ideas';
import { referenceTitle } from './model';

export function Quotation({ passage }: { passage: QuotedPassage }) {
  const { text, field } = passage;
  if (field === 'body' && text.length > 4 && text.startsWith('$$') && text.endsWith('$$'))
    return <Equation source={text.slice(2, -2).trim()} />;
  return <>“{text}”</>;
}

// A response is an author's description of the relationship. Keep it and
// the exact quote visible to every collaborator before they give consent.
export function ResponseOrigin({
  article,
  edit,
  preview = false,
  disabled,
  original,
}: {
  article: CommonsArticle;
  edit?: (next: ArticleResponse | undefined) => void;
  preview?: boolean;
  disabled?: boolean;
  original?: ArticleResponse;
}) {
  const response = article.response;
  const ref = responseSource(article);
  if (!response || !ref) return null;
  const { post, passage, relation } = response;
  const label = referenceTitle(ref);
  const url = sourceLink(post, passage);
  const text = (
    <>
      {label} <ArrowUpRight size={14} />
    </>
  );
  return (
    <div className="cl-origin" data-edit={edit ? '' : undefined}>
      <div>
        {edit ? (
          <label className="cl-pick">
            <select
              aria-label="Relationship to the original"
              disabled={disabled}
              value={relation}
              onChange={(event) => {
                const kind = event.target.value as IdeaRelation;
                edit(kind ? { ...response, relation: kind } : undefined);
              }}
            >
              {directions.map((k) => (
                <option key={k} value={k}>
                  {relations[k].label}
                </option>
              ))}
              <option value="">Only cite</option>
            </select>
            <ChevronDown size={13} />
          </label>
        ) : (
          <span>{relations[relation].label}</span>
        )}
        {preview ? (
          <b>{label}</b>
        ) : (
          <Link to={url} state={{ fromCommons: true }}>
            {text}
          </Link>
        )}
      </div>
      {passage && (
        <blockquote>
          {preview ? (
            <Quotation passage={passage} />
          ) : (
            <Link to={url} state={{ fromCommons: true }} title={'Read the original passage in ' + label}>
              <Quotation passage={passage} />
            </Link>
          )}
        </blockquote>
      )}
      {edit && passage && (
        <button type="button" disabled={disabled} onClick={() => edit({ ...response, passage: undefined })}>
          Respond to the whole work
        </button>
      )}
      {edit &&
        !passage &&
        original?.passage &&
        original.post === post &&
        original.version === response.version && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => edit({ ...response, passage: original.passage })}
          >
            Restore selected passage
          </button>
        )}
    </div>
  );
}
