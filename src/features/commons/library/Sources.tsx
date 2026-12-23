import { useMemo, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { SearchField, Sheet } from '../home/Controls';
import { CommonsProgress } from '../components/CommonsProgress';
import { useMember } from '../home/context';
import { formatCreatorNames } from '../format';
import type { ArticleReference, ArticleFigure } from '../types';
import { figureFromText, publicReference, referenceTitle, safeURL, tableText } from './model';
import { Plot } from './Figure';
import { useCatalog } from './useCatalog';

function PublicSources({
  current,
  select,
}: {
  current?: ArticleReference;
  select: (r: ArticleReference) => void;
}) {
  const { entries, profiles } = useMember();
  const [query, find] = useState('');
  const { page, loading, more, error } = useCatalog(query.trim(), '', '');
  const results = useMemo(() => {
    const seen = new Set<string>();
    const sources: ArticleReference[] = [];
    for (const item of page?.items || []) {
      const names = item.credits.map((c) => c.name);
      sources.push({ post: item.id, title: item.title, author: names[0], creators: names });
      seen.add(item.id);
    }
    for (const entry of entries) {
      if (!entry.post || entry.post.status !== 'published' || seen.has(entry.post.id)) continue;
      const names = entry.by.map((h) => profiles.get(h)?.displayName || h);
      if (
        ![entry.title, entry.body, ...names, ...entry.by]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      )
        continue;
      sources.push(publicReference(entry.post, names));
      seen.add(entry.post.id);
    }
    return sources;
  }, [entries, profiles, page, query]);
  return (
    <>
      {current?.post && (
        <p className="cl-current-source">
          Current reference: <strong>{referenceTitle(current)}</strong>
        </p>
      )}
      <SearchField
        className="cl-find"
        label="Find public work"
        maxLength={140}
        value={query}
        change={find}
        placeholder="Title, passage or author"
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' || event.nativeEvent.isComposing) return;
          const first = event.currentTarget
            .closest('.cl-source-form')
            ?.querySelector<HTMLButtonElement>('.cl-matches button');
          if (first) {
            event.preventDefault();
            first.focus();
          }
        }}
      />
      <div className="cl-matches" aria-busy={loading}>
        {results.slice(0, (page?.items.length || 0) + 30).map(
          (source) =>
            'title' in source && (
              <button
                key={source.post}
                type="button"
                aria-current={current?.post === source.post ? 'true' : undefined}
                onClick={() => select(source)}
              >
                <span>
                  <b>{source.title}</b>
                  <small>{formatCreatorNames(source.creators)}</small>
                </span>
                {current?.post === source.post ? <Check size={16} aria-hidden="true" /> : <ChevronRight size={17} />}
              </button>
            ),
        )}
        {loading ? (
          <p>
            <CommonsProgress>Searching…</CommonsProgress>
          </p>
        ) : error ? (
          <p role="alert">
            Couldn’t search the Library.{' '}
            <button type="button" onClick={more}>
              Try again
            </button>
          </p>
        ) : !results.length ? (
          <p role="status">No public work found. Try another title or add a source by hand.</p>
        ) : page?.more ? (
          <button type="button" onClick={more}>
            More results
          </button>
        ) : null}
      </div>
    </>
  );
}

export function ReferenceSheet({
  initial,
  close,
  select,
}: {
  initial?: ArticleReference;
  close: () => void;
  select: (r: ArticleReference) => void;
}) {
  const [manual, choose] = useState(!!initial?.label);
  const [name, rename] = useState(initial?.label || '');
  const [link, change] = useState(initial?.url || '');
  const invalid = !!link.trim() && !safeURL(link.trim());
  return (
    <Sheet className="cl-source-form" title={initial ? 'Edit reference' : 'Add a reference'} close={close}>
      <div className="cl-cite-tabs" role="group" aria-label="Reference type">
        <button type="button" aria-pressed={!manual} onClick={() => choose(false)}>
          Polyphonic
        </button>
        <button type="button" aria-pressed={manual} onClick={() => choose(true)}>
          Other source
        </button>
      </div>
      {manual ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && !invalid) select({ label: name.trim(), url: link.trim() || undefined });
          }}
        >
          <label>
            Citation
            <input
              aria-label="Citation"
              placeholder="Author, title, publication, year"
              required
              value={name}
              maxLength={500}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <label>
            Link <span>Optional</span>
            <input
              aria-label="Source link"
              aria-invalid={invalid}
              inputMode="url"
              placeholder="https://"
              maxLength={1024}
              value={link}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          {invalid && <p role="alert">Use a complete HTTPS link.</p>}
          <footer>
            <button className="ch-primary" type="submit" disabled={!name.trim() || invalid}>
              {initial ? 'Update reference' : 'Insert citation'}
            </button>
          </footer>
        </form>
      ) : (
        <PublicSources current={initial} select={select} />
      )}
    </Sheet>
  );
}

export function FigureSheet({
  figure,
  close,
  save,
}: {
  figure?: ArticleFigure;
  close: () => void;
  save: (f?: ArticleFigure) => void;
}) {
  const [raw, change] = useState(figure ? tableText(figure) : '');
  const [caption, describe] = useState(figure?.caption || '');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const preview = useMemo(() => {
    try {
      return { value: figureFromText(raw, caption || 'Data preview') };
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Check your data.' };
    }
  }, [raw, caption]);
  return (
    <Sheet className="cl-source-form" title={figure ? 'Edit figure' : 'Add a figure'} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (preview.value && caption.trim()) save({ ...preview.value, caption: caption.trim() });
        }}
      >
        <p>
          Paste a table from a spreadsheet or use commas. The first column is the horizontal axis. Each other
          column draws a line.
        </p>
        <label>
          Data
          <textarea
            value={raw}
            aria-label="Figure data"
            aria-invalid={!!raw.trim() && !preview.value}
            maxLength={72000}
            placeholder={'Day, Height\n1, 6\n2, 8\n3, 13'}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        {preview.value ? <Plot figure={preview.value} /> : raw.trim() && <p role="status">{preview.error}</p>}
        <label>
          Caption
          <input
            value={caption}
            aria-label="Figure caption"
            placeholder="What do the lines show?"
            maxLength={320}
            required
            onChange={(e) => describe(e.target.value)}
          />
        </label>
        <footer>
          {figure &&
            (confirmRemove ? (
              <>
                <button type="button" onClick={() => setConfirmRemove(false)}>
                  Keep figure
                </button>
                <button type="button" className="ch-primary" onClick={() => save()}>
                  Confirm remove
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirmRemove(true)}>
                Remove figure
              </button>
            ))}
          {!confirmRemove && (
            <button type="submit" className="ch-primary" disabled={!preview.value || !caption.trim()}>
              <Check size={15} />
              {figure ? 'Update figure' : 'Insert figure'}
            </button>
          )}
        </footer>
      </form>
    </Sheet>
  );
}
