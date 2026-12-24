import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FolderUp,
  Laptop,
  Loader2,
  RefreshCw,
  StickyNote,
  Trash2,
  Unlink,
} from 'lucide-react';
import { useAgentScopeStore } from '@/stores/agentScopeStore';
import { useAuthStore } from '@/stores/authStore';
import { safeRedirectHttps } from '@/lib/safeUrl';
import {
  vaultsApi,
  type KnowledgeVault,
  type PairedMacDevice,
  type VaultDocumentSummary,
} from './api';
import './KnowledgeVaultsPanel.css';

export interface KnowledgeVaultsPanelProps {
  agentId?: string;
}

const OBSIDIAN_BATCH_SIZE = 25;
const OBSIDIAN_MAX_CLIENT_FILES = 200;

interface NamedFileEntry {
  file: File;
  relativePath: string;
}

interface WebkitFileSystemEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (cb: (file: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: WebkitFileSystemEntry[]) => void, err?: (e: unknown) => void) => void;
  };
}

function isHiddenObsidianPath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  return normalized.split('/').some((seg) => seg === '.obsidian' || seg === '.trash' || seg === '.git');
}

async function readDirectoryEntryRecursive(
  entry: WebkitFileSystemEntry,
  prefix: string,
  out: NamedFileEntry[],
): Promise<void> {
  if (out.length >= OBSIDIAN_MAX_CLIENT_FILES + 1) return;
  const currentPath = prefix ? `${prefix}/${entry.name}` : entry.name;
  if (isHiddenObsidianPath(currentPath)) return;

  if (entry.isFile && typeof entry.file === 'function') {
    const file = await new Promise<File | null>((resolve) => {
      entry.file?.(
        (f) => resolve(f),
        () => resolve(null),
      );
    });
    if (file && /\.(?:md|markdown|txt)$/i.test(file.name)) {
      out.push({ file, relativePath: currentPath });
    }
    return;
  }

  if (entry.isDirectory && typeof entry.createReader === 'function') {
    const reader = entry.createReader();
    // Per FileSystemDirectoryReader spec, readEntries must be called repeatedly
    // until it returns an empty array.
    while (out.length < OBSIDIAN_MAX_CLIENT_FILES + 1) {
      const batch = await new Promise<WebkitFileSystemEntry[]>((resolve) => {
        reader.readEntries(
          (entries) => resolve(entries),
          () => resolve([]),
        );
      });
      if (batch.length === 0) break;
      for (const child of batch) {
        await readDirectoryEntryRecursive(child, currentPath, out);
        if (out.length >= OBSIDIAN_MAX_CLIENT_FILES + 1) break;
      }
    }
  }
}

async function extractDroppedEntries(dataTransfer: DataTransfer): Promise<NamedFileEntry[]> {
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const entries = items
    .map((item) => {
      const withEntry = item as unknown as { webkitGetAsEntry?: () => WebkitFileSystemEntry | null };
      return typeof withEntry.webkitGetAsEntry === 'function' ? withEntry.webkitGetAsEntry() : null;
    })
    .filter((e): e is WebkitFileSystemEntry => e !== null);

  if (entries.length > 0) {
    const collected: NamedFileEntry[] = [];
    for (const entry of entries) {
      await readDirectoryEntryRecursive(entry, '', collected);
      if (collected.length >= OBSIDIAN_MAX_CLIENT_FILES + 1) break;
    }
    if (collected.length > 0) return collected;
  }

  return Array.from(dataTransfer.files)
    .map((file) => {
      const withRel = file as File & { webkitRelativePath?: string };
      return { file, relativePath: withRel.webkitRelativePath || file.name };
    })
    .filter((entry) => !isHiddenObsidianPath(entry.relativePath) && /\.(?:md|markdown|txt)$/i.test(entry.file.name));
}

function inferVaultFolderLabel(entries: readonly NamedFileEntry[]): string | undefined {
  const roots = new Set<string>();
  for (const entry of entries) {
    const parts = entry.relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
    if (parts.length < 2) return undefined;
    roots.add(parts[0]);
    if (roots.size > 1) return undefined;
  }
  return roots.size === 1 ? [...roots][0].slice(0, 120) : undefined;
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'never synced';
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function providerLabel(provider: KnowledgeVault['provider']): string {
  if (provider === 'obsidian') return 'Obsidian';
  if (provider === 'notion') return 'Notion';
  return 'Apple Notes';
}

export default function KnowledgeVaultsPanel({ agentId: propAgentId }: KnowledgeVaultsPanelProps) {
  const user = useAuthStore((s) => s.user);
  const storeAgentId = useAgentScopeStore((s) => s.activeAgentId);
  const agentId = propAgentId || storeAgentId || 'luca';

  const [vaults, setVaults] = useState<KnowledgeVault[]>([]);
  const [devices, setDevices] = useState<PairedMacDevice[]>([]);
  const [notionConnected, setNotionConnected] = useState(false);
  const [notionOAuthConfigured, setNotionOAuthConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmForgetId, setConfirmForgetId] = useState<string | null>(null);
  const [expandedVaultId, setExpandedVaultId] = useState<string | null>(null);
  const [docsByVault, setDocsByVault] = useState<Record<string, VaultDocumentSummary[]>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [vaultRes, connRes] = await Promise.allSettled([
        vaultsApi.listVaults(agentId),
        vaultsApi.listExternalConnections(),
      ]);
      if (vaultRes.status === 'fulfilled' && vaultRes.value.ok) {
        setVaults(Array.isArray(vaultRes.value.vaults) ? vaultRes.value.vaults : []);
        setDevices(Array.isArray(vaultRes.value.paired_mac_devices) ? vaultRes.value.paired_mac_devices : []);
        setDocsByVault({});
      } else {
        const msg =
          vaultRes.status === 'rejected'
            ? (vaultRes.reason instanceof Error ? vaultRes.reason.message : 'Could not load knowledge vaults.')
            : 'Could not load knowledge vaults.';
        setNotice({ kind: 'error', text: msg });
      }
      if (connRes.status === 'fulfilled' && connRes.value.ok) {
        const conns = Array.isArray(connRes.value.connections) ? connRes.value.connections : [];
        const hasNotion = conns.some(
          (c) => c.provider === 'notion' && c.status === 'connected',
        );
        setNotionConnected(hasNotion);
        setNotionOAuthConfigured(connRes.value.oauth_configured?.notion !== false);
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not load knowledge vaults.',
      });
    } finally {
      setLoading(false);
    }
  }, [agentId, user]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleConnectNotion = async () => {
    setBusyKey('notion-connect');
    setNotice(null);
    try {
      const res = await vaultsApi.startNotionOAuth();
      if (res.bind_url) {
        window.location.assign(safeRedirectHttps(res.bind_url));
        return;
      }
      setNotice({
        kind: 'error',
        text: res.error || 'Notion OAuth is not configured on this server yet.',
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not start Notion OAuth.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSyncNotion = async (vaultId?: string) => {
    setBusyKey('notion-sync');
    setNotice(null);
    try {
      const res = await vaultsApi.syncNotion(agentId, vaultId);
      if (!res.ok) {
        setNotice({
          kind: 'error',
          text: res.error || 'Could not sync Notion workspace.',
        });
      } else {
        const macNote = res.mac_mode ? ' (Mac Memory Mode: cloud engrams skipped)' : '';
        setNotice({
          kind: 'info',
          text: `Notion synced: ${res.ingested ?? 0} new, ${res.updated ?? 0} updated, ${res.unchanged ?? 0} unchanged${macNote}.`,
        });
        await load();
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Notion sync failed.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const uploadObsidianEntries = async (entries: NamedFileEntry[]) => {
    const mdEntries = entries.filter(
      (entry) => !isHiddenObsidianPath(entry.relativePath) && /\.(?:md|markdown|txt)$/i.test(entry.file.name),
    );
    if (mdEntries.length === 0) {
      setNotice({ kind: 'error', text: 'Select Markdown (.md) notes or an Obsidian folder.' });
      return;
    }

    const truncatedOverflow = mdEntries.length > OBSIDIAN_MAX_CLIENT_FILES;
    const boundedEntries = mdEntries.slice(0, OBSIDIAN_MAX_CLIENT_FILES);
    const inferredLabel = inferVaultFolderLabel(boundedEntries);

    setBusyKey('obsidian-upload');
    setNotice(null);
    try {
      const readAll = await Promise.all(
        boundedEntries.map(async ({ file, relativePath }) => ({
          path: relativePath || file.name,
          content: await file.text(),
          updated_at: Number.isFinite(file.lastModified) ? new Date(file.lastModified).toISOString() : undefined,
        })),
      );

      let totalIngested = 0;
      let totalUpdated = 0;
      let totalUnchanged = 0;
      let activeVaultId: string | undefined;
      let macModeUsed = false;

      for (let i = 0; i < readAll.length; i += OBSIDIAN_BATCH_SIZE) {
        const batch = readAll.slice(i, i + OBSIDIAN_BATCH_SIZE);
        const res = await vaultsApi.ingestObsidianFiles({
          agentId,
          vaultId: activeVaultId,
          label: activeVaultId ? undefined : inferredLabel,
          files: batch,
        });
        if (!res.ok) {
          throw new Error(res.error || 'Obsidian upload failed');
        }
        activeVaultId = res.vault_id ?? activeVaultId;
        totalIngested += res.ingested ?? 0;
        totalUpdated += res.updated ?? 0;
        totalUnchanged += res.unchanged ?? 0;
        if (res.mac_mode) macModeUsed = true;
      }

      const macNote = macModeUsed ? ' (Mac Memory Mode: indexed locally without cloud engrams)' : '';
      const overflowNote = truncatedOverflow
        ? ` First ${OBSIDIAN_MAX_CLIENT_FILES} notes processed; re-upload or use the Mac bridge to sync the rest.`
        : '';
      setNotice({
        kind: 'info',
        text: `Obsidian vault synced: ${totalIngested} new, ${totalUpdated} updated, ${totalUnchanged} unchanged${macNote}.${overflowNote}`,
      });
      await load();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not ingest Obsidian files.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const uploadObsidianFileList = async (files: File[]) => {
    const entries: NamedFileEntry[] = files.map((file) => {
      const withRel = file as File & { webkitRelativePath?: string };
      return { file, relativePath: withRel.webkitRelativePath || file.name };
    });
    await uploadObsidianEntries(entries);
  };

  const handleBridgeSync = async (provider: 'obsidian' | 'apple_notes', vaultId?: string) => {
    setBusyKey(`bridge-${provider}`);
    setNotice(null);
    try {
      const res = await vaultsApi.triggerBridgeSync({ provider, agentId, vaultId });
      if (!res.ok) {
        setNotice({
          kind: 'error',
          text: res.error || 'No paired Mac companion bridge found.',
        });
      } else {
        setNotice({
          kind: 'info',
          text: `Queued ${provider === 'apple_notes' ? 'Apple Notes' : 'Obsidian'} sync job on your paired Mac.`,
        });
        await load();
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not queue Mac bridge sync.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleDocs = async (vaultId: string) => {
    if (expandedVaultId === vaultId) {
      setExpandedVaultId(null);
      return;
    }
    setExpandedVaultId(vaultId);
    if (!docsByVault[vaultId]) {
      try {
        const res = await vaultsApi.listDocuments(vaultId, 25);
        setDocsByVault((prev) => ({ ...prev, [vaultId]: res.documents ?? [] }));
      } catch {
        setDocsByVault((prev) => ({ ...prev, [vaultId]: [] }));
      }
    }
  };

  const handleDisconnect = async (vaultId: string, forgetMemories: boolean) => {
    setBusyKey(`disconnect-${vaultId}`);
    setNotice(null);
    try {
      const res = await vaultsApi.disconnectVault(vaultId, forgetMemories);
      setConfirmForgetId(null);
      setNotice({
        kind: 'info',
        text: forgetMemories
          ? `Vault disconnected and forgot ${res.forgotten_engrams} linked memor${res.forgotten_engrams === 1 ? 'y' : 'ies'}.`
          : 'Vault disconnected. Previously learned memories were kept.',
      });
      await load();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not disconnect vault.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const activeVaults = vaults.filter((v) => v.status !== 'disconnected');

  return (
    <div className="kv-panel" data-testid="knowledge-vaults-panel">
      <header className="kv-panel__head">
        <div>
          <h2 className="kv-panel__title">Knowledge Vaults</h2>
          <p className="kv-panel__sub ch-consent">
            Calm, SHA-256 deduplicated sync from Notion, Obsidian, and Apple Notes (up to 25 changed notes per cycle).
            Disconnect anytime with clean forget-on-disconnect memory removal.
          </p>
        </div>
        <button
          type="button"
          className="kv-panel__btn"
          onClick={() => void load()}
          disabled={loading || busyKey !== null}
        >
          <RefreshCw size={13} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </header>

      {notice ? (
        <div
          className={`kv-panel__notice${notice.kind === 'error' ? ' kv-panel__notice--error' : ''}`}
          role={notice.kind === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      ) : null}

      <div className="kv-panel__grid">
        {/* Notion */}
        <article className="kv-panel__card">
          <div className="kv-panel__card-top">
            <span className="kv-panel__card-name">
              <BookOpen size={15} aria-hidden="true" />
              Notion
            </span>
            <span className="kv-panel__chip">
              {notionConnected ? 'Connected' : notionOAuthConfigured ? 'OAuth' : 'Keys pending'}
            </span>
          </div>
          <p className="kv-panel__card-desc ch-consent">
            Read-only incremental sync by last edited time. Shared pages are automatically marked untrusted.
          </p>
          <div className="kv-panel__actions">
            {notionConnected ? (
              <button
                type="button"
                className="kv-panel__btn kv-panel__btn--primary"
                disabled={busyKey !== null}
                onClick={() => void handleSyncNotion()}
              >
                {busyKey === 'notion-sync' ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={13} aria-hidden="true" />}
                <span>Sync now</span>
              </button>
            ) : (
              <button
                type="button"
                className="kv-panel__btn kv-panel__btn--primary"
                disabled={busyKey !== null || !notionOAuthConfigured}
                onClick={() => void handleConnectNotion()}
                title={notionOAuthConfigured ? 'Connect Notion via OAuth' : 'Notion OAuth keys are not configured yet'}
              >
                {busyKey === 'notion-connect' ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
                <span>{notionOAuthConfigured ? 'Connect Notion' : 'OAuth setup pending'}</span>
              </button>
            )}
          </div>
        </article>

        {/* Obsidian */}
        <article className="kv-panel__card">
          <div className="kv-panel__card-top">
            <span className="kv-panel__card-name">
              <FolderUp size={15} aria-hidden="true" />
              Obsidian
            </span>
            <span className="kv-panel__chip">Markdown · [[links]]</span>
          </div>
          <div
            className="kv-panel__dropzone"
            data-dragging={dragging ? 'true' : 'false'}
            role="button"
            tabIndex={0}
            aria-label="Drop Obsidian Markdown notes here or click to choose files"
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void extractDroppedEntries(e.dataTransfer).then((entries) => uploadObsidianEntries(entries));
            }}
          >
            <FolderUp size={16} aria-hidden="true" />
            <span>
              {busyKey === 'obsidian-upload'
                ? 'Syncing Markdown files…'
                : 'Drop .md files here or pick notes'}
            </span>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown,.txt"
            multiple
            hidden
            onChange={(e) => {
              const selected = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (selected.length > 0) void uploadObsidianFileList(selected);
            }}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            hidden
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={(e) => {
              const selected = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (selected.length > 0) void uploadObsidianFileList(selected);
            }}
          />
          <div className="kv-panel__actions">
            <button
              type="button"
              className="kv-panel__btn"
              disabled={busyKey !== null}
              onClick={() => folderInputRef.current?.click()}
            >
              Upload folder
            </button>
            <button
              type="button"
              className="kv-panel__btn"
              disabled={busyKey !== null}
              onClick={() => void handleBridgeSync('obsidian')}
              title={devices.length > 0 ? 'Queue local Obsidian watch sync on paired Mac' : 'Requires a paired Mac companion bridge'}
            >
              <Laptop size={13} aria-hidden="true" />
              <span>Mac bridge{devices.length > 0 ? '' : ' (pair Mac)'}</span>
            </button>
          </div>
        </article>

        {/* Apple Notes */}
        <article className="kv-panel__card">
          <div className="kv-panel__card-top">
            <span className="kv-panel__card-name">
              <StickyNote size={15} aria-hidden="true" />
              Apple Notes
            </span>
            <span className="kv-panel__chip">Locked notes skipped</span>
          </div>
          <p className="kv-panel__card-desc ch-consent">
            Sync via your paired Mac bridge or forward individual notes from iOS &amp; macOS using Apple Shortcuts.
            Password-protected notes are always skipped.
          </p>
          <div className="kv-panel__actions">
            <button
              type="button"
              className="kv-panel__btn kv-panel__btn--primary"
              disabled={busyKey !== null}
              onClick={() => void handleBridgeSync('apple_notes')}
            >
              {busyKey === 'bridge-apple_notes' ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Laptop size={13} aria-hidden="true" />}
              <span>Sync via Mac bridge</span>
            </button>
            <Link to="/connect" className="kv-panel__btn">
              Shortcuts setup
            </Link>
          </div>
        </article>
      </div>

      {/* Connected Vaults */}
      <div className="kv-panel__list">
        {loading ? (
          <div className="kv-panel__empty">Loading vaults…</div>
        ) : activeVaults.length === 0 ? (
          <div className="kv-panel__empty">
            No vaults connected yet. Upload an Obsidian folder, connect Notion, or trigger your Mac bridge above.
          </div>
        ) : (
          activeVaults.map((vault) => {
            const expanded = expandedVaultId === vault.id;
            const docs = docsByVault[vault.id] ?? [];
            const confirmingForget = confirmForgetId === vault.id;
            return (
              <div key={vault.id} className="kv-panel__vault">
                <div className="kv-panel__vault-row">
                  <div style={{ minWidth: 0 }}>
                    <div className="kv-panel__card-name">
                      <span>{vault.label}</span>
                      <span className="kv-panel__chip">{providerLabel(vault.provider)}</span>
                      <span className="kv-panel__chip">{vault.status}</span>
                    </div>
                    <div className="kv-panel__vault-meta">
                      <span>{vault.doc_count} doc{vault.doc_count === 1 ? '' : 's'}</span>
                      <span>·</span>
                      <span>{formatRelativeTime(vault.last_synced_at)}</span>
                      {vault.last_sync_cursor ? (
                        <>
                          <span>·</span>
                          <span>cursor:{vault.last_sync_cursor.slice(0, 19)}</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <div className="kv-panel__actions" style={{ marginTop: 0 }}>
                    <button
                      type="button"
                      className="kv-panel__btn kv-panel__btn--dense"
                      onClick={() => void handleToggleDocs(vault.id)}
                      aria-expanded={expanded}
                    >
                      {expanded ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
                      <span>Notes</span>
                    </button>
                    {vault.provider === 'notion' ? (
                      <button
                        type="button"
                        className="kv-panel__btn kv-panel__btn--dense"
                        disabled={busyKey !== null}
                        onClick={() => void handleSyncNotion(vault.id)}
                      >
                        Sync
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="kv-panel__btn kv-panel__btn--dense"
                      disabled={busyKey !== null}
                      onClick={() => void handleDisconnect(vault.id, false)}
                      title="Disconnect vault while keeping previously learned memories"
                    >
                      <Unlink size={13} aria-hidden="true" />
                      <span>Disconnect</span>
                    </button>
                    <button
                      type="button"
                      className="kv-panel__btn kv-panel__btn--dense kv-panel__btn--danger"
                      disabled={busyKey !== null}
                      onClick={() => setConfirmForgetId(confirmingForget ? null : vault.id)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      <span>Disconnect &amp; forget memories</span>
                    </button>
                  </div>
                </div>

                {confirmingForget ? (
                  <div className="kv-panel__confirm ch-consent" role="region" aria-label="Confirm forget vault memories">
                    <span>
                      Disconnect <strong>{vault.label}</strong> and permanently remove only the Mnemos memories
                      created from this vault? Other memories remain untouched.
                    </span>
                    <div className="kv-panel__actions" style={{ marginTop: 0 }}>
                      <button
                        type="button"
                        className="kv-panel__btn kv-panel__btn--dense"
                        onClick={() => setConfirmForgetId(null)}
                        disabled={busyKey !== null}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="kv-panel__btn kv-panel__btn--dense kv-panel__btn--danger"
                        onClick={() => void handleDisconnect(vault.id, true)}
                        disabled={busyKey !== null}
                      >
                        Confirm forget &amp; disconnect
                      </button>
                    </div>
                  </div>
                ) : null}

                {expanded ? (
                  <div className="kv-panel__docs">
                    {docs.length === 0 ? (
                      <div className="kv-panel__doc-meta">No indexed documents yet.</div>
                    ) : (
                      docs.map((doc) => (
                        <div key={doc.id} className="kv-panel__doc">
                          <div className="kv-panel__doc-title">
                            <span>{doc.title}</span>
                            {doc.untrusted_shared ? (
                              <span className="kv-panel__chip">shared · untrusted</span>
                            ) : null}
                          </div>
                          <div className="kv-panel__doc-meta">
                            {doc.path_or_folder ? `${doc.path_or_folder} · ` : ''}
                            {doc.tags.length > 0 ? `tags: ${doc.tags.slice(0, 5).join(', ')} · ` : ''}
                            {doc.wikilinks.length > 0 ? `links: ${doc.wikilinks.slice(0, 4).map((w) => `[[${w}]]`).join(' ')} · ` : ''}
                            {doc.engram_ids.length} engram{doc.engram_ids.length === 1 ? '' : 's'}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
