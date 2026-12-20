import { useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { useMember } from '@/features/commons/home/context';
import { PageBack, PageHead } from '@/features/commons/home/PageHead';

interface Note {
  body: string;
}
function read(key: string): Note[] {
  try {
    return JSON.parse(sessionStorage.getItem(key) || 'null')?.chat?.messages || [];
  } catch {
    return [];
  }
}

// The separate Chat destination stays local in the exhibition preview.
// It never invokes a model or opens a member's inbox.
export default function ExampleChat() {
  const { viewer } = useMember();
  const key = 'polyphonic:commons:preview:inbox' + (viewer.handle === 'riley' ? '' : ':' + viewer.handle);
  const [notes, set] = useState(() => read(key));
  const [draft, write] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'nearest' });
  }, [notes]);
  return (
    <div className="ch-conversation">
      <PageHead back={<PageBack to="/commons/inbox" label="Inbox" />} title="Chat" />
      <section aria-label="Messages">
        {!notes.length && (
          <div className="ch-chat-intro">
            <h2>What are you working on?</h2>
            <p>Try out the private chat space. This preview saves notes here without contacting a mind.</p>
          </div>
        )}
        {notes.map((note, i) => (
          <div className="ch-message" key={i} data-own="true">
            <p>{note.body}</p>
          </div>
        ))}
        <div ref={bottom} />
      </section>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          const messages = [...notes, { body: draft.trim() }];
          set(messages);
          try {
            sessionStorage.setItem(key, JSON.stringify({ chat: { messages } }));
          } catch {
            /* session only */
          }
          write('');
        }}
      >
        <div>
          <textarea
            rows={2}
            placeholder="Write a note…"
            aria-label="Message"
            value={draft}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <button className="ch-primary" disabled={!draft.trim()} aria-label="Add to preview">
            <ArrowUp size={18} />
          </button>
        </div>
        <small>Local preview · Nothing is sent</small>
      </form>
    </div>
  );
}
