import { useEffect, useId, useRef, useState } from 'react';
import type { ConnectedModel, ConnectionSnapshot, ProviderConnectionClient } from '@/lib/providerConnections';
import { safeRedirectHttps } from '@/lib/safeUrl';
import './provider-connections.css';

type Props = { client: ProviderConnectionClient; onConversation: (id: string) => void; onAuthorization?: (url: string) => void; agentId?: string; title?: string; description?: string };
const statusLabels = { connected: 'Connected', identity_only: 'Signed in · chat permission needed', needs_reconnect: 'Reconnect to continue', disabled: 'Disconnected' };
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Could not update the connection. Please try again.';
export function ProviderConnections({ client, onConversation, onAuthorization = url => window.location.assign(safeRedirectHttps(url)), agentId = 'luca', title = 'Your model accounts', description = 'Keep chatting in the cloud when your desktop is away.' }: Props) {
  const formId = useId();
  const genRef = useRef(0);
  const [snapshot, setSnapshot] = useState<ConnectionSnapshot>();
  const [busy, setBusy] = useState<string | null>('load');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [key, setKey] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [catalogs, setCatalogs] = useState<Record<string, ConnectedModel[]>>({});
  const [selection, setSelection] = useState<Record<string, string>>({});
  async function refresh(gen = genRef.current) {
    const next = await client.list();
    if (gen === genRef.current) setSnapshot(next);
  }
  useEffect(() => {
    const gen = ++genRef.current;
    setSnapshot(undefined);
    setCatalogs({});
    setSelection({});
    setEditing(null);
    setKey('');
    setWorkspace('');
    setError('');
    setNotice('');
    setBusy('load');
    client.list()
      .then(value => { if (gen === genRef.current) setSnapshot(value); })
      .catch(e => { if (gen === genRef.current) setError(errorText(e)); })
      .finally(() => { if (gen === genRef.current) setBusy(null); });
    return () => { genRef.current += 1; };
  }, [client]);
  async function run(id: string, action: (gen: number) => Promise<void>) {
    if (busy) return;
    const gen = genRef.current;
    setBusy(id); setError(''); setNotice('');
    try { await action(gen); } catch (e) { if (gen === genRef.current) setError(errorText(e)); }
    finally { if (gen === genRef.current) setBusy(null); }
  }
  async function connectChatGPT(id: string = crypto.randomUUID()) {
    await run(id, async () => onAuthorization(safeRedirectHttps(await client.startChatGPT(id))));
  }
  const editingConnection = editing ? snapshot?.connections.find(c => c.id === editing) ?? null : null;
  const anthropicAvailable = Boolean(snapshot?.capabilities.anthropic.available);
  return <div className="provider-connections">
    <div className="provider-heading"><div><h2>{title}</h2><p>{description}</p></div><button type="button" className="provider-button subtle" disabled={Boolean(busy)} onClick={() => void run('refresh', refresh)}>Refresh</button></div>
    <div className="provider-feedback" aria-live="polite">{busy === 'load' && <p>Loading connections…</p>}{notice && <p role="status">{notice}</p>}{error && <p className="provider-error" role="alert">{error}</p>}</div>
    {snapshot?.connections.map(connection => <section className="provider-account" key={connection.id} aria-label={connection.label}>
      <div className="provider-account-top"><div><h3>{connection.label}</h3><p>{connection.provider === 'chatgpt' ? 'ChatGPT subscription' : 'Anthropic API credits'} <span aria-hidden="true">·</span> {statusLabels[connection.status]}</p></div>
        <button type="button" className="provider-button subtle" disabled={Boolean(busy)} onClick={() => void run(connection.id, async gen => { await client.disconnect(connection.id); if (gen !== genRef.current) return; setEditing(cur => (cur === connection.id ? null : cur)); setCatalogs(c => { const next = { ...c }; delete next[connection.id]; return next; }); await refresh(gen); if (gen === genRef.current) setNotice('Account disconnected. Existing conversation history is still available.'); })}>Disconnect<span className="sr-only"> {connection.label}</span></button></div>
      {connection.status === 'connected' ? <div className="provider-model-controls">
        {catalogs[connection.id] ? <><label className="provider-model-label" htmlFor={`${formId}-${connection.id}`}>Model</label><select id={`${formId}-${connection.id}`} className="provider-input" value={selection[connection.id] || ''} disabled={Boolean(busy)} onChange={event => setSelection(s => ({ ...s, [connection.id]: event.target.value }))}><option value="">Choose a model</option>{catalogs[connection.id].map(model => <option key={model.id} value={model.id}>{model.name}</option>)}</select><button type="button" className="provider-button" disabled={Boolean(busy) || !selection[connection.id]} onClick={() => void run(connection.id, async () => onConversation(await client.createThread(connection.id, selection[connection.id], agentId)))}>Start chat</button></> : <button type="button" className="provider-button" disabled={Boolean(busy)} onClick={() => void run(connection.id, async gen => { const models = await client.models(connection.id); if (gen === genRef.current) setCatalogs(c => ({ ...c, [connection.id]: models })); })}>Choose a model</button>}
      </div> : connection.provider === 'chatgpt' ? <button type="button" className="provider-button" disabled={Boolean(busy) || !snapshot.capabilities.chatgpt.available} onClick={() => void connectChatGPT(connection.id)}>Reconnect ChatGPT</button> : <button type="button" className="provider-button" disabled={Boolean(busy)} onClick={() => { setEditing(connection.id); document.getElementById(`${formId}-key`)?.focus(); }}>Update API key</button>}
    </section>)}
    <div className="provider-add">
      <section aria-labelledby={`${formId}-chatgpt`}><h3 id={`${formId}-chatgpt`}>ChatGPT</h3><p>Use your ChatGPT plan through an approved connection.</p><button type="button" className="provider-button" disabled={Boolean(busy) || !snapshot?.capabilities.chatgpt.available} onClick={() => void connectChatGPT()}>Connect ChatGPT</button>
        {!snapshot?.capabilities.chatgpt.available && snapshot && <p className="provider-note">{snapshot.capabilities.chatgpt.reason === 'approval_required' ? 'Awaiting OpenAI approval for hosted plan access.' : 'ChatGPT connection is being configured.'}</p>}</section>
      <form onSubmit={event => { event.preventDefault(); if (!anthropicAvailable) return; const secret = key; setKey(''); void run('anthropic', async gen => { await client.saveAnthropic(editing ?? crypto.randomUUID(), secret.trim(), workspace.trim()); if (gen !== genRef.current) return; setEditing(null); setWorkspace(''); await refresh(gen); if (gen === genRef.current) setNotice('Claude API connected. Choose a model to start a chat.'); }); }}>
        <h3>Claude API</h3><p>Connect an Anthropic Console key. Your API credits fund these chats.</p>
        {editing && <p className="provider-note" role="status">Updating {editingConnection?.label ?? 'Claude API'}</p>}
        <label htmlFor={`${formId}-key`}>Anthropic API key</label><input id={`${formId}-key`} className="provider-input" type="password" autoComplete="off" spellCheck={false} value={key} placeholder="Paste your Claude Console secret key" disabled={Boolean(busy) || (Boolean(snapshot) && !anthropicAvailable)} onChange={event => setKey(event.target.value)} required />
        <label htmlFor={`${formId}-workspace`}>Workspace ID <span>(if your key requires it)</span></label><input id={`${formId}-workspace`} className="provider-input" value={workspace} placeholder="wrkspc_…" autoComplete="off" spellCheck={false} disabled={Boolean(busy) || (Boolean(snapshot) && !anthropicAvailable)} onChange={event => setWorkspace(event.target.value)} />
        <div className="or-actions">
          <button type="submit" className="provider-button" disabled={Boolean(busy) || !key.trim() || !anthropicAvailable}>{editing ? 'Update Claude key' : 'Connect Claude API'}</button>
          {editing && <button type="button" className="provider-button subtle" disabled={Boolean(busy)} onClick={() => { setEditing(null); setKey(''); setWorkspace(''); }}>Cancel</button>}
        </div>
        {snapshot && !anthropicAvailable && <p className="provider-note">Claude API connection is currently unavailable.</p>}
        <p className="provider-note">Claude Pro and Max sign-in is separate from API billing.</p>
      </form>
    </div>
    <p className="provider-note provider-boundary">Choose an account and model for each new chat. Existing chats keep their connection. Usage limits never switch you to another paid provider.</p>
  </div>;
}
