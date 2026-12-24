import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_EXPORT_FORMAT,
  ACCOUNT_EXPORT_VERSION,
  EXCLUDED_PORTABILITY_TABLES,
  PORTABLE_TABLE_BY_NAME,
  PORTABLE_TABLES,
  type AccountExportPayload,
  type ImportIdMaps,
  createArchiveCryptoContext,
  createArchiveDecryptContext,
  decryptArchive,
  decryptArchiveRowsChunk,
  encryptArchiveRowsChunk,
  encryptPayload,
  createIdMaps,
  parsePortableArchiveText,
  redactPortableRow,
  transformRowForImport,
  validateChunkedArchive,
  validateEncryptedArchive,
} from '../../supabase/functions/_shared/account-portability/archive';

type AttachmentRow = {
  type: string;
  url: string;
  meta: { bucket?: string; path?: string; storage_path?: string };
};

function read(path: string) {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

function basePayload(): AccountExportPayload {
  return {
    format: ACCOUNT_EXPORT_FORMAT,
    version: ACCOUNT_EXPORT_VERSION,
    export_id: 'export-12345678',
    exported_at: '2026-06-16T00:00:00.000Z',
    source_user_id: 'source-user',
    manifest: {
      app: 'polyphonic',
      tables: { threads: 1, messages: 1 },
      assets: { total: 0, missing: 0 },
      excluded: [...EXCLUDED_PORTABILITY_TABLES],
    },
    tables: {
      threads: [{ id: 'thread-old', user_id: 'source-user', agent_id: 'luca', primary_agent_id: 'luca' }],
      messages: [{ id: 'message-old', user_id: 'source-user', thread_id: 'thread-old', role: 'user', content: 'hello' }],
    },
    assets: [],
    warnings: [],
  };
}

const maps: ImportIdMaps = {
  ids: {
    threads: { 'thread-old': 'thread-new' },
    messages: { 'message-old': 'message-new' },
    chat_attachments: { 'attachment-old': 'attachment-new' },
    projects: { 'project-old': 'project-new' },
    artifacts: { 'artifact-old': 'artifact-new', 'artifact-parent': 'artifact-parent-new' },
    engrams: { 'engram-a': 'engram-new-a', 'engram-b': 'engram-new-b' },
    beliefs: { 'belief-old': 'belief-new', 'belief-parent': 'belief-parent-new' },
    hypomnema_entry: { 'hyp-old': 'hyp-new' },
    scheduled_tasks: { 'task-old': 'task-new' },
  },
  agents: { 'custom-agent': 'restored-custom-agent' },
  assets: {
    'chat-attachments/source-user/thread-old/file.txt': {
      bucket: 'chat-attachments',
      path: 'target-user/thread-new/file.txt',
      signedUrl: 'https://signed.example/file.txt',
    },
    'generated-images/source-user/image.png': {
      bucket: 'generated-images',
      path: 'target-user/image.png',
      signedUrl: 'https://signed.example/image.png',
    },
  },
};

describe('account portability archive', () => {
  it('encrypts with wrapper metadata and decrypts the export payload', async () => {
    const encrypted = await encryptPayload(basePayload(), 'correct horse battery');
    const parsed = validateEncryptedArchive(encrypted);

    expect(parsed.format).toBe(ACCOUNT_EXPORT_FORMAT);
    expect(parsed.version).toBe(ACCOUNT_EXPORT_VERSION);
    expect(parsed.encryption.alg).toBe('AES-GCM');
    expect(parsed.encryption.kdf).toBe('PBKDF2-SHA256');
    expect(parsed.encryption.iterations).toBeGreaterThanOrEqual(250_000);
    expect(parsed.payload).not.toContain('thread-old');

    await expect(decryptArchive(parsed, 'wrong horse battery')).rejects.toThrow();
    await expect(decryptArchive(parsed, 'correct horse battery')).resolves.toMatchObject({
      export_id: 'export-12345678',
      source_user_id: 'source-user',
    });
  });

  it('encrypts row chunks with reusable archive metadata', async () => {
    const context = await createArchiveCryptoContext('correct horse battery');
    const chunk = await encryptArchiveRowsChunk('messages', 3, [
      { id: 'message-old', user_id: 'source-user', content: 'hello chunk' },
    ], context);
    const decryptContext = await createArchiveDecryptContext('correct horse battery', context.encryption);

    expect(chunk.mode).toBe('chunk');
    expect(chunk.index).toBe(3);
    expect(chunk.row_count).toBe(1);
    expect(chunk.payload).not.toContain('hello chunk');
    await expect(decryptArchiveRowsChunk(chunk, decryptContext)).resolves.toEqual([
      { id: 'message-old', user_id: 'source-user', content: 'hello chunk' },
    ]);
  });

  it('recognizes chunked archive manifests separately from legacy single-file exports', () => {
    const manifest = {
      format: ACCOUNT_EXPORT_FORMAT,
      version: ACCOUNT_EXPORT_VERSION,
      mode: 'chunked',
      encryption: {
        alg: 'AES-GCM',
        kdf: 'PBKDF2-SHA256',
        iterations: 250_000,
        salt: 'c2FsdA==',
      },
      export_id: 'export-12345678',
      exported_at: '2026-06-16T00:00:00.000Z',
      source_user_id: 'source-user',
      manifest: basePayload().manifest,
      chunks: [],
      assets: [],
      warnings: [],
    };

    expect(validateChunkedArchive(manifest).mode).toBe('chunked');
    expect(parsePortableArchiveText(JSON.stringify(manifest))).toMatchObject({
      mode: 'chunked',
      export_id: 'export-12345678',
    });
  });

  it('keeps downloaded chunked archives self-contained with encrypted inline chunks', () => {
    const server = read('supabase/functions/_shared/account-portability/server.ts');
    const archive = read('supabase/functions/_shared/account-portability/archive.ts');

    expect(archive).toContain('inline_payload?: string');
    expect(server).toContain('inline_payload: chunkText');
    expect(server).toContain('ref.inline_payload');
    expect(server).toContain('downloadServerStagedChunkText');
  });

  it('redacts operational secrets without removing real message references', () => {
    const config = PORTABLE_TABLE_BY_NAME.get('crisis_events');
    expect(config).toBeTruthy();
    const redacted = redactPortableRow(config!, {
      id: 'crisis-1',
      user_id: 'source-user',
      thread_id: 'thread-old',
      message_id: 'message-old',
      encrypted_key: 'secret',
      push_subscription: { endpoint: 'secret' },
    });

    expect(redacted.message_id).toBe('message-old');
    expect(redacted.encrypted_key).toBeUndefined();
    expect(redacted.push_subscription).toBeUndefined();
  });

  it('keeps a broad allowlist and excludes operational secret tables', () => {
    const tableNames = new Set(PORTABLE_TABLES.map((table) => table.name));
    expect([...tableNames]).toEqual(expect.arrayContaining([
      'threads',
      'messages',
      'chat_attachments',
      'autonomous_generation_events',
      'agent_configs',
      'memories',
      'engrams',
      'connections',
      'beliefs',
      'hypomnema_entry',
      'journal_entries',
      'agent_identity',
      'agent_skills',
      'scheduled_tasks',
      'artifacts',
      'projects',
      'psychological_profile',
    ]));
    expect(tableNames.has('user_api_keys')).toBe(false);
    expect(tableNames.has('agent_secrets')).toBe(false);
    expect(EXCLUDED_PORTABILITY_TABLES).toEqual(expect.arrayContaining([
      'user_api_keys',
      'agent_secrets',
      'openclaw_devices',
      'token_gate_verifications',
      'email_send_log',
    ]));
    expect(PORTABLE_TABLE_BY_NAME.get('engrams')?.importBatchSize).toBeLessThanOrEqual(25);
    expect(PORTABLE_TABLE_BY_NAME.get('hypomnema_entry')?.importBatchSize).toBeLessThanOrEqual(25);
    expect(PORTABLE_TABLE_BY_NAME.get('beliefs')?.omitOnImportColumns).toContain('confidence_tier');
    expect(PORTABLE_TABLE_BY_NAME.get('beliefs')?.deferredRemapColumns).toMatchObject({ superseded_by: 'beliefs' });
  });

  it('remaps dependent rows and refreshes imported attachment references', () => {
    const messageConfig = PORTABLE_TABLE_BY_NAME.get('messages')!;
    const transformed = transformRowForImport(messageConfig, {
      id: 'message-old',
      user_id: 'source-user',
      thread_id: 'thread-old',
      role: 'user',
      content: 'with attachment',
      attachments: [{
        type: 'file',
        url: 'https://old.example/file.txt',
        meta: {
          bucket: 'chat-attachments',
          path: 'source-user/thread-old/file.txt',
        },
      }],
    }, 'target-user', maps, 'job-1', 'export-12345678');

    expect(transformed.id).toBe('message-new');
    expect(transformed.user_id).toBe('target-user');
    expect(transformed.thread_id).toBe('thread-new');
    const [attachment] = transformed.attachments as AttachmentRow[];
    expect(attachment.url).toBe('https://signed.example/file.txt');
    expect(attachment.meta.path).toBe('target-user/thread-new/file.txt');

    const artifact = transformRowForImport(PORTABLE_TABLE_BY_NAME.get('artifacts')!, {
      id: 'artifact-old',
      user_id: 'source-user',
      thread_id: 'thread-old',
      source_message_id: 'message-old',
      parent_artifact_id: 'artifact-parent',
      title: 'Draft',
    }, 'target-user', maps, 'job-1', 'export-12345678');

    expect(artifact.id).toBe('artifact-new');
    expect(artifact.thread_id).toBe('thread-new');
    expect(artifact.source_message_id).toBe('message-new');
    expect(artifact.parent_artifact_id).toBeNull();

    const canonicalAttachment = transformRowForImport(PORTABLE_TABLE_BY_NAME.get('chat_attachments')!, {
      id: 'attachment-old',
      user_id: 'source-user',
      thread_id: 'thread-old',
      message_id: 'message-old',
      room_id: 'room-old',
      group_message_id: 'group-message-old',
      upload_batch_id: 'batch-old',
      bucket: 'chat-attachments',
      storage_path: 'source-user/thread-old/file.txt',
      original_name: 'file.txt',
      status: 'ready',
      derivatives: [],
      capabilities: { text: true },
    }, 'target-user', maps, 'job-1', 'export-12345678');

    expect(canonicalAttachment.id).toBe('attachment-new');
    expect(canonicalAttachment.user_id).toBe('target-user');
    expect(canonicalAttachment.thread_id).toBe('thread-new');
    expect(canonicalAttachment.message_id).toBe('message-new');
    expect(canonicalAttachment.storage_path).toBe('target-user/thread-new/file.txt');
    expect(canonicalAttachment.room_id).toBeNull();
    expect(canonicalAttachment.group_message_id).toBeNull();
  });

  it('imports proactive tasks disabled and remaps memory graph edges', () => {
    const scheduled = transformRowForImport(PORTABLE_TABLE_BY_NAME.get('scheduled_tasks')!, {
      id: 'task-old',
      user_id: 'source-user',
      agent_id: 'custom-agent',
      name: 'Morning note',
      prompt: 'check in',
      schedule_expr: '0 9 * * *',
      target_thread_id: 'thread-old',
      enabled: true,
      next_run_at: '2026-06-17T14:00:00.000Z',
      last_run_at: '2026-06-15T14:00:00.000Z',
      last_run_status: 'success',
    }, 'target-user', maps, 'job-1', 'export-12345678');

    expect(scheduled.enabled).toBe(false);
    expect(scheduled.agent_id).toBe('restored-custom-agent');
    expect(scheduled.target_thread_id).toBe('thread-new');
    expect(scheduled.next_run_at).toBeNull();
    expect(scheduled.last_run_at).toBeNull();

    const belief = transformRowForImport(PORTABLE_TABLE_BY_NAME.get('beliefs')!, {
      id: 'belief-old',
      user_id: 'source-user',
      agent_id: 'luca',
      content: 'Riley values continuity.',
      confidence: 0.82,
      confidence_tier: 'strong',
      superseded_by: 'belief-parent',
      supporting_engram_ids: ['engram-a'],
      contradicting_engram_ids: ['engram-b'],
    }, 'target-user', maps, 'job-1', 'export-12345678');

    expect(belief.id).toBe('belief-new');
    expect(belief.confidence).toBe(0.82);
    expect(belief.confidence_tier).toBeUndefined();
    expect(belief.superseded_by).toBeNull();
    expect(belief.supporting_engram_ids).toEqual(['engram-new-a']);
    expect(belief.contradicting_engram_ids).toEqual(['engram-new-b']);

    const hypomnema = transformRowForImport(PORTABLE_TABLE_BY_NAME.get('hypomnema_entry')!, {
      id: 'hyp-old',
      user_id: 'source-user',
      agent_id: 'luca',
      thread_id: 'thread-old',
      source_message_id: 'message-old',
      content: 'i am carrying this across accounts.',
      meta: { origin: 'old-account' },
    }, 'target-user', maps, 'job-1', 'export-12345678');

    expect(hypomnema.id).toBe('hyp-new');
    expect(hypomnema.thread_id).toBe('thread-new');
    expect(hypomnema.source_message_id).toBe('message-new');
    expect(hypomnema.meta).toMatchObject({
      origin: 'old-account',
      account_portability: {
        source_export_id: 'export-12345678',
        source_id: 'hyp-old',
        import_job_id: 'job-1',
      },
    });
  });

  it('uses fresh target IDs for singleton rows while preserving available custom agent IDs', () => {
    const payload = basePayload();
    payload.tables.profiles = [{ id: 'profile-source', user_id: 'source-user', display_name: 'Old Riley' }];
    payload.tables.agent_configs = [
      { id: 'luca', user_id: 'source-user', name: 'Luca' },
      { id: 'research-agent', user_id: 'source-user', name: 'Research agent' },
      { id: 'busy-agent', user_id: 'source-user', name: 'Busy agent' },
    ];

    const idMaps = createIdMaps(payload, new Set(['busy-agent']));

    expect(idMaps.ids.profiles['profile-source']).toBeTruthy();
    expect(idMaps.ids.profiles['profile-source']).not.toBe('profile-source');
    expect(idMaps.ids.agent_configs.luca).toBe('luca');
    expect(idMaps.ids.agent_configs['research-agent']).toBe('research-agent');
    expect(idMaps.ids.agent_configs['busy-agent']).toBe('restored-busy-agent-export-1');
  });
});

describe('account portability edge safety', () => {
  it('keeps preview authenticated and read-only', () => {
    const preview = read('supabase/functions/account-import-preview/index.ts');
    expect(preview).toContain('requireAuth(req)');
    expect(preview).toContain('buildImportPreview');
    expect(preview).not.toContain('applyImportPayload');
    expect(preview).not.toContain('.insert(');
    expect(preview).not.toContain('.upsert(');
    expect(preview).not.toContain('.delete(');
  });

  it('keeps apply and rollback behind user auth and row maps', () => {
    const apply = read('supabase/functions/account-import-apply/index.ts');
    const rollback = read('supabase/functions/account-import-rollback/index.ts');
    expect(apply).toContain('requireAuth(req)');
    expect(apply).toContain('startAccountImportJob');
    expect(apply).toContain('rollbackFailedImportAttempts');
    expect(apply).toContain('account_portability_jobs');
    expect(read('supabase/functions/_shared/account-portability/server.ts')).toContain('applyDeferredColumnUpdates');
    expect(read('supabase/functions/_shared/account-portability/server.ts')).toContain('ensureImportedHypomnemaContinuity');
    expect(read('supabase/functions/_shared/account-portability/server.ts')).toContain('account-portability-continuity-bridge');
    expect(rollback).toContain('requireAuth(req)');
    expect(rollback).toContain('rollbackImportJob');
    expect(rollback).not.toContain('.gte("created_at"');
    expect(rollback).not.toContain('.lte("created_at"');
  });

  it('creates a private account-portability bucket with user-owned reads', () => {
    const migration = read('supabase/migrations/20260616000000_account_portability.sql');
    expect(migration).toContain("VALUES ('account-portability', 'account-portability', false");
    expect(migration).toContain('account_portability_jobs');
    expect(migration).toContain('account_portability_row_map');
    expect(migration).toContain("auth.uid()::text = (storage.foldername(name))[1]");
    expect(migration).toContain('service role full access account portability archives');
  });

  it('wires the settings import surface to account transfer controls', () => {
    const page = read('src/pages/ImportView.tsx');
    const component = read('src/components/AccountPortabilityPanel.tsx');
    expect(page).toContain('AccountPortabilityPanel');
    expect(page).toContain('Import & export');
    expect(component).toContain('polyphonic account transfer');
    expect(component).toContain('Create encrypted export');
    expect(component).toContain('Apply merge');
    expect(component).toContain('Rollback imported rows');
    expect(component).toContain("'hypomnema_entry'");
    expect(component).toContain("'thought_stream'");
  });

  it('keeps export failures diagnosable and storage assets best-effort', () => {
    const store = read('src/stores/accountPortabilityStore.ts');
    const server = read('supabase/functions/_shared/account-portability/server.ts');

    expect(store).toContain('const responseText = await response.text()');
    expect(store).toContain('parseResponsePayload(responseText)');
    expect(store).toContain('pollImportJob(data.job_id)');
    expect(server).toContain('ACCOUNT_PORTABILITY_BUNDLE_ASSETS');
    expect(server).toContain('Deno.env.get("ACCOUNT_PORTABILITY_BUNDLE_ASSETS") !== "false"');
    expect(server).toContain('downloadAssets(admin, userId, uniqueRefs(refs), warnings)');
    expect(server).toContain('isOwnedExportStorageRef(');
    expect(server).toContain('deferredAssets(uniqueRefs(refs), warnings)');
    expect(server).toContain('asset binary deferred');
    expect(server).toContain('MAX_TOTAL_BUNDLED_ASSET_BYTES');
    expect(server).toContain('Storage asset size unknown; not bundled');
    expect(server).toContain('archive asset budget reached');
    expect(server).toContain('importBatchSizeFor(config)');
  });
});

describe('account import field safety', () => {
  const typesSource = readFileSync(join(process.cwd(), 'src/integrations/supabase/types.ts'), 'utf8');
  const publicSchema = typesSource.slice(typesSource.indexOf('  public: {'));

  it('keeps the import column allowlist in step with the database schema', async () => {
    const { PORTABLE_TABLE_COLUMNS } = await import('../../supabase/functions/_shared/account-portability/columns');
    for (const table of PORTABLE_TABLES) {
      const match = publicSchema.match(new RegExp(`\\n      ${table.name}: \\{\\n        Row: \\{\\n([\\s\\S]*?)\\n        \\}`));
      expect(match, `${table.name} is missing from generated types`).toBeTruthy();
      const columns = [...match![1].matchAll(/^ {10}([a-z_][a-z0-9_]*)\??:/gm)].map((m) => m[1]);
      expect([...PORTABLE_TABLE_COLUMNS[table.name]].sort(), table.name).toEqual(columns.sort());
    }
  });

  it('drops unknown and protected fields from imported rows', () => {
    const maps: ImportIdMaps = { ids: { agent_configs: { 'agent-old': 'agent-new' } }, agents: { 'agent-old': 'agent-new' }, assets: {} };
    const agent = transformRowForImport(PORTABLE_TABLE_BY_NAME.get('agent_configs')!, JSON.parse(
      '{"id":"agent-old","user_id":"victim","name":"Mine","role":"custom","is_system":true,"locked":true,"elevenlabs_agent_id":"x","not_a_column":1,"__proto__":{"polluted":true}}',
    ), 'target-user', maps, 'job', 'export');
    expect(agent.user_id).toBe('target-user');
    expect(agent.name).toBe('Mine');
    expect(agent.is_system).toBe(false);
    expect(agent.locked).toBe(false);
    expect('elevenlabs_agent_id' in agent).toBe(false);
    expect('not_a_column' in agent).toBe(false);
    expect((agent as Record<string, unknown>).polluted).toBeUndefined();

    const thread = transformRowForImport(PORTABLE_TABLE_BY_NAME.get('threads')!, {
      id: 't', user_id: 'victim', title: 'T', provider_connection_id: 'someone-elses',
    }, 'target-user', { ids: { threads: { t: 't2' } }, agents: {}, assets: {} }, 'job', 'export');
    expect('provider_connection_id' in thread).toBe(false);
  });

  it('never points an imported attachment at files outside the importing user', () => {
    const maps: ImportIdMaps = {
      ids: { chat_attachments: { a: 'a2' } },
      agents: {},
      assets: { 'chat-attachments/victim/file.png': { bucket: 'chat-attachments', path: 'victim/file.png' } },
    };
    const row = transformRowForImport(PORTABLE_TABLE_BY_NAME.get('chat_attachments')!, {
      id: 'a', user_id: 'victim', bucket: 'chat-attachments', storage_path: 'victim/file.png', status: 'ready',
      derivatives: [
        { kind: 'thumbnail', storage_path: 'victim/thumb.png' },
        { kind: 'thumbnail', storage_path: 'target-user/thumb.png' },
      ],
    }, 'target-user', maps, 'job', 'export');
    expect(row.bucket).toBe('chat-attachments');
    expect(String(row.storage_path).startsWith('imported/target-user/')).toBe(true);
    expect(row.derivatives).toEqual([{ kind: 'thumbnail', storage_path: 'target-user/thumb.png' }]);
  });

  it('confines imported files to the importing user and safe file types', async () => {
    const { rewriteStoragePathForUser, importAssetContentType } = await import('../../supabase/functions/_shared/account-portability/archive');
    expect(rewriteStoragePathForUser({ bucket: 'workspace-files', path: 'workspaces/victim/notes.md' }, 'source', 'target', 'job'))
      .toBe('workspaces/target/imported/job/workspaces/victim/notes.md');
    expect(rewriteStoragePathForUser({ bucket: 'workspace-files', path: 'workspaces/source/notes.md' }, 'source', 'target', 'job'))
      .toBe('workspaces/target/notes.md');
    expect(rewriteStoragePathForUser({ bucket: 'chat-attachments', path: '../../victim/x.png' }, 'source', 'target', 'job'))
      .toBe('imported/target/job/victim/x.png');
    expect(importAssetContentType('profile-uploads', 'text/html')).toBeNull();
    expect(importAssetContentType('profile-uploads', 'image/png')).toBe('image/png');
    expect(importAssetContentType('chat-attachments', 'text/html')).toBe('application/octet-stream');
    expect(importAssetContentType('chat-attachments', 'application/pdf')).toBe('application/pdf');
  });
});
