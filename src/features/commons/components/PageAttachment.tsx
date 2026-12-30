import { useEffect, useId, useRef, useState } from 'react';
import { Globe, X } from 'lucide-react';
import type { CommonsWorkAttachment } from '../types';
import { editWebPage, makeWebPage, type PageDraft } from '../webPage';
import { safeInteractiveEmbedUrl } from '../worksDedup';
import './pageAttachment.css';

type Field = keyof PageDraft;

export function PageAttachment({ draft, edit, attach, current, remove }: {
  draft?: PageDraft;
  edit: (next?: PageDraft) => void;
  attach: (page: CommonsWorkAttachment) => void;
  current?: CommonsWorkAttachment;
  remove: () => void;
}) {
  const id = useId();
  const inputs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({});
  const [issue, setIssue] = useState<{field: Field; error: string}>();
  const editing = Boolean(draft);
  useEffect(() => {
    if (editing) inputs.current.address?.focus();
    else setIssue(undefined);
  }, [editing]);
  if (!draft) {
    const url = safeInteractiveEmbedUrl(current?.embedUrl);
    if (!url) return null;
    return (
      <div className="ch-page-edit ch-page-attached">
        <Globe size={19} aria-hidden />
        <div>
          <strong>{new URL(url).hostname}</strong>
          <small>{current?.readingUrl ? 'Website and text edition' : 'Website'}</small>
        </div>
        <button type="button" onClick={() => edit(editWebPage(current))}>Edit</button>
        <button type="button" aria-label="Remove website" onClick={remove}><X size={17}/></button>
      </div>
    );
  }
  function save() {
    if (!draft) return;
    const result = makeWebPage(draft);
    if ('error' in result) {
      setIssue(result);
      inputs.current[result.field]?.focus();
    } else attach(result);
  }
  function field(name: Field, label: string, placeholder?: string) {
    if (!draft) return null;
    const invalid = issue?.field === name;
    const isUrl = name !== 'description';
    return <label>
      {label}
      <input ref={el=>{ inputs.current[name]=el; }} type="text" inputMode={isUrl ? 'url' : 'text'}
        placeholder={placeholder} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={!isUrl}
        value={draft[name]} maxLength={name==='description' ? 400 : undefined}
        aria-describedby={invalid ? id : undefined} aria-invalid={invalid || undefined}
        onChange={e=>{setIssue(undefined); edit({...draft,[name]:e.currentTarget.value})}} />
      {invalid && <span id={id} role="alert">{issue.error}</span>}
    </label>;
  }
  return (
    <div className="ch-page-edit" role="group" aria-label="Attach a website" onKeyDown={e=>{
      if(e.key==='Enter' && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement) {
        e.preventDefault(); save();
      }
      if(e.key==='Escape'){e.stopPropagation(); e.preventDefault();edit()}
    }}>
      {field('address','Website address','https://')}
      <p>Visitors open the site inside your post. Make sure it allows embedding.</p>
      <details open={Boolean(draft.reading || draft.image || issue && issue.field!=='address') || undefined}>
        <summary>Cover and text edition</summary>
        {field('image','Cover image URL','Optional · 16:9')}
        {draft.image.trim() && field('description','Image description','Describe the cover for screen readers')}
        {field('reading','Text edition URL','Optional · Same site')}
      </details>
      <div className="ch-page-buttons">
        <button type="button" onClick={()=>edit()}>Cancel</button>
        <button type="button" onClick={save}>{current ? 'Save changes' : 'Attach website'}</button>
      </div>
    </div>
  );
}
