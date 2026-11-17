import { create } from 'zustand';
import { supabase } from '@/integrations/supabase/client';

type Status = 'idle' | 'working' | 'ready' | 'error';

export interface PortabilityPreview {
  archive_hash: string;
  export_id: string;
  exported_at: string;
  counts: Record<string, number>;
  assets: { total: number; missing: number };
  warnings: string[];
  duplicate_job_id: string | null;
  agent_mappings: Array<{
    source_id: string;
    target_id: string;
    mode: 'resident-merge' | 'keep' | 'restored-id';
  }>;
  conflicts: Array<{ table: string; source_id: string; reason: string }>;
}

interface AccountPortabilityState {
  exportStatus: Status;
  exportError: string | null;
  exportJobId: string | null;
  exportFileName: string | null;
  exportUrl: string | null;
  exportExpiresAt: string | null;
  exportCounts: Record<string, number>;
  exportWarnings: string[];

  importStatus: Status;
  previewStatus: Status;
  importError: string | null;
  selectedFileName: string | null;
  archiveText: string | null;
  preview: PortabilityPreview | null;
  importJobId: string | null;
  importCounts: Record<string, number>;
  importWarnings: string[];
  rollbackStatus: Status;

  createExport: (passphrase: string) => Promise<void>;
  previewImport: (file: File, passphrase: string) => Promise<void>;
  applyImport: (passphrase: string) => Promise<void>;
  rollbackImport: (jobId: string) => Promise<void>;
  resetImport: () => void;
}

export const useAccountPortabilityStore = create<AccountPortabilityState>((set, get) => ({
  exportStatus: 'idle',
  exportError: null,
  exportJobId: null,
  exportFileName: null,
  exportUrl: null,
  exportExpiresAt: null,
  exportCounts: {},
  exportWarnings: [],

  importStatus: 'idle',
  previewStatus: 'idle',
  importError: null,
  selectedFileName: null,
  archiveText: null,
  preview: null,
  importJobId: null,
  importCounts: {},
  importWarnings: [],
  rollbackStatus: 'idle',

  createExport: async (passphrase) => {
    // Retry the existing job after a network/polling interruption rather than
    // discarding its completed collection and creating another archive.
    const existingJobId = get().exportJobId;
    if (existingJobId && get().exportStatus === 'error') {
      set({ exportStatus: 'working', exportError: null });
      try {
        await pollExportJob(existingJobId);
        return;
      } catch (error) {
        set({ exportStatus: 'error', exportError: messageFromError(error, 'Export failed') });
        return;
      }
    }
    set({
      exportStatus: 'working',
      exportError: null,
      exportUrl: null,
      exportJobId: null,
      exportFileName: null,
      exportExpiresAt: null,
      exportCounts: {},
      exportWarnings: [],
    });
    try {
      const data = await callPortabilityFunction<{
        job_id: string;
        status?: string;
        file_name?: string;
        signed_url?: string;
        expires_at: string;
        counts?: Record<string, number>;
        warnings?: string[];
      }>('account-export-create', { passphrase });
      if (!data.signed_url || data.status === 'processing') {
        set({
          exportJobId: data.job_id,
          exportExpiresAt: data.expires_at,
        });
        await pollExportJob(data.job_id);
        return;
      }
      set({
        exportStatus: 'ready',
        exportJobId: data.job_id,
        exportFileName: data.file_name,
        exportUrl: data.signed_url,
        exportExpiresAt: data.expires_at,
        exportCounts: data.counts || {},
        exportWarnings: data.warnings || [],
      });
    } catch (error) {
      set({ exportStatus: 'error', exportError: messageFromError(error, 'Export failed') });
    }
  },

  previewImport: async (file, passphrase) => {
    set({
      previewStatus: 'working',
      importStatus: 'idle',
      importError: null,
      selectedFileName: file.name,
      preview: null,
      importJobId: null,
      importCounts: {},
      importWarnings: [],
    });
    try {
      const archiveText = await file.text();
      const data = await callPortabilityFunction<{ preview: PortabilityPreview }>('account-import-preview', {
        archive_text: archiveText,
        passphrase,
      });
      set({
        archiveText,
        preview: data.preview,
        previewStatus: 'ready',
      });
    } catch (error) {
      set({ previewStatus: 'error', importError: messageFromError(error, 'Preview failed') });
    }
  },

  applyImport: async (passphrase) => {
    const archiveText = get().archiveText;
    if (!archiveText) {
      set({ importStatus: 'error', importError: 'Choose and preview an archive first.' });
      return;
    }
    set({ importStatus: 'working', importError: null });
    try {
      const data = await callPortabilityFunction<{
        job_id: string;
        status?: string;
        already_imported?: boolean;
        counts?: Record<string, number>;
        warnings?: string[];
      }>('account-import-apply', {
        archive_text: archiveText,
        passphrase,
      });
      if (data.status === 'processing' || !data.counts) {
        set({ importJobId: data.job_id });
        await pollImportJob(data.job_id);
        return;
      }
      set({
        importStatus: 'ready',
        importJobId: data.job_id,
        importCounts: data.counts || {},
        importWarnings: data.warnings || [],
        importError: data.already_imported ? 'This archive has already been imported for this account.' : null,
      });
    } catch (error) {
      set({ importStatus: 'error', importError: messageFromError(error, 'Import failed') });
    }
  },

  rollbackImport: async (jobId) => {
    set({ rollbackStatus: 'working', importError: null });
    try {
      await callPortabilityFunction('account-import-rollback', { job_id: jobId });
      set({ rollbackStatus: 'ready' });
    } catch (error) {
      set({ rollbackStatus: 'error', importError: messageFromError(error, 'Rollback failed') });
    }
  },

  resetImport: () => set({
    importStatus: 'idle',
    previewStatus: 'idle',
    importError: null,
    selectedFileName: null,
    archiveText: null,
    preview: null,
    importJobId: null,
    importCounts: {},
    importWarnings: [],
    rollbackStatus: 'idle',
  }),
}));

async function callPortabilityFunction<T = Record<string, unknown>>(functionName: string, body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Not authenticated');

  const baseUrl = import.meta.env.VITE_SUPABASE_URL;
  if (!baseUrl) throw new Error('Supabase URL is not configured');

  const response = await fetch(`${baseUrl}/functions/v1/${functionName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const responseText = await response.text();
  const payload = parseResponsePayload(responseText);
  if (!response.ok) {
    const detail =
      typeof payload?.error === 'string' ? payload.error
      : typeof payload?.message === 'string' ? payload.message
      : responseText.trim();
    throw new Error(detail ? `${functionName}: ${detail}` : `${functionName} failed with ${response.status}`);
  }
  return payload as T;
}

async function pollExportJob(jobId: string): Promise<void> {
  const started = Date.now();
  const timeoutMs = 12 * 60 * 1000;
  for (;;) {
    await delay(2500);
    const data = await callPortabilityFunction<{
      job: {
        id: string;
        status: string;
        file_name?: string | null;
        expires_at?: string | null;
        counts?: Record<string, number> | null;
        warnings?: string[] | null;
        errors?: string[] | null;
      };
      signed_url?: string | null;
    }>('account-portability-status', { job_id: jobId });

    if (data.job.status === 'completed' && data.signed_url) {
      useAccountPortabilityStore.setState({
        exportStatus: 'ready',
        exportJobId: data.job.id,
        exportFileName: data.job.file_name || 'polyphonic-export.polyphonic-export',
        exportUrl: data.signed_url,
        exportExpiresAt: data.job.expires_at || null,
        exportCounts: data.job.counts || {},
        exportWarnings: data.job.warnings || [],
      });
      return;
    }

    if (data.job.status === 'failed') {
      useAccountPortabilityStore.setState({ exportJobId: null });
      const error = data.job.errors?.find(Boolean) || 'Export failed while preparing the archive.';
      throw new Error(error);
    }

    if (Date.now() - started > timeoutMs) {
      throw new Error('Export is still processing. Try again in a minute or check status from this page.');
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function pollImportJob(jobId: string): Promise<void> {
  const started = Date.now();
  const timeoutMs = 20 * 60 * 1000;
  for (;;) {
    await delay(2500);
    const data = await callPortabilityFunction<{
      job: {
        id: string;
        status: string;
        counts?: Record<string, number> | null;
        warnings?: string[] | null;
        errors?: string[] | null;
      };
      row_maps?: number;
    }>('account-portability-status', { job_id: jobId });

    if (data.job.status === 'completed') {
      useAccountPortabilityStore.setState({
        importStatus: 'ready',
        importJobId: data.job.id,
        importCounts: data.job.counts || {},
        importWarnings: data.job.warnings || [],
        importError: null,
      });
      return;
    }

    if (data.job.status === 'failed') {
      const error = data.job.errors?.find(Boolean) || 'Import failed while restoring the archive.';
      throw new Error(error);
    }

    if (Date.now() - started > timeoutMs) {
      throw new Error('Import is still processing. Try again in a minute or check status from this page.');
    }
  }
}

function messageFromError(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function parseResponsePayload(text: string): Record<string, unknown> {
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}
