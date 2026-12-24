import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// SECURITY DEFINER functions skip row-level security. On Supabase a new function
// in `public` is callable by anon and authenticated until revoked, so a GRANT to
// service_role alone leaves it open. The database-level test is
// supabase/tests/definer_functions_caller_scope.test.sql.

const FIX = '20260926170000_lock_definer_functions_to_caller.sql';

const SERVICE_ONLY = [
  'match_memories(text, integer, uuid, text)',
  'match_engrams(text, integer, uuid, text)',
  'match_engrams_vector(vector, integer, uuid, numeric, text)',
  'match_hypomnema_vector(vector, integer, uuid, text)',
  'anonymize_group_room_user(uuid)',
  'mnemos_reconsolidate(uuid[], uuid, text)',
  'mnemos_rehearse_scope(uuid, text, integer, numeric)',
  'append_continuity_trace_write(uuid, jsonb)',
  'mnemos_cleanup_legacy_beliefs(boolean, boolean, integer)',
  'mnemos_digest_backlog_drain(boolean, boolean, integer, numeric, numeric)',
  'mnemos_run_belief_challenge_cohort()',
  'mnemos_run_digest_autoreview_cohort(numeric, numeric)',
  'mnemos_run_digest_build_cohort()',
  'mnemos_run_health_snapshot()',
  'mnemos_run_identity_derivation_cohort()',
  'mnemos_run_rehearsal_cohort()',
  'prune_cron_job_run_details()',
  'reap_stuck_imports()',
];

// Callable by users on purpose: each checks the caller or only answers yes/no for RLS.
const REVIEWED_USER_CALLABLE = new Set([
  'cognitive_memory_stats',
  'save_user_api_key',
  'delete_user_api_key',
  'mark_activity_seen',
  'is_handle_owner',
  'get_my_handles',
  'current_user_token_gate_email_bypass',
  'has_role',
  'is_group_room_member',
  'can_manage_group_room',
  'can_read_group_message',
]);

// Provider keys open only on the server; see the migration's header for the callers.
const KEYS_FIX = '20260929230000_provider_keys_server_only.sql';

function readRepoFile(path: string): string {
  return readFileSync(join(process.cwd(), path), 'utf8');
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(path);
  }
  return out;
}

function migrationsAfterFix(): string[] {
  return readdirSync(join(process.cwd(), 'supabase/migrations'))
    .filter((f) => f.endsWith('.sql') && f > FIX)
    .sort();
}

// Names of SECURITY DEFINER functions a migration creates. The attribute may sit
// before or after the dollar-quoted body.
function definerFunctions(sql: string): string[] {
  const names: string[] = [];
  for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?(\w+)\s*\(/gi)) {
    const start = m.index ?? 0;
    const open = sql.slice(start).match(/\$\w*\$/);
    if (!open || open.index === undefined) continue;
    const bodyStart = start + open.index + open[0].length;
    const bodyEnd = sql.indexOf(open[0], bodyStart);
    const end = sql.indexOf(';', bodyEnd + open[0].length);
    const attributes = sql.slice(start, start + open.index) + sql.slice(bodyEnd, end === -1 ? undefined : end);
    if (/security\s+definer/i.test(attributes)) names.push(m[1]);
  }
  return names;
}

describe('owner-rights database functions stay scoped to the caller', () => {
  const fix = readRepoFile(`supabase/migrations/${FIX}`);

  it('closes the cross-account functions to signed-out and signed-in users', () => {
    for (const signature of SERVICE_ONLY) {
      expect(fix).toContain(`REVOKE EXECUTE ON FUNCTION public.${signature} FROM PUBLIC, anon, authenticated;`);
      expect(fix).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`);
    }
  });

  it('lets signed-in users read only their own memory stats', () => {
    expect(fix).toContain('CREATE OR REPLACE FUNCTION public.cognitive_memory_stats(p_user_id uuid, p_agent_id text)');
    expect(fix).toContain('IF v_caller IS NULL OR v_caller IS DISTINCT FROM p_user_id THEN');
    expect(fix).toContain('REVOKE EXECUTE ON FUNCTION public.cognitive_memory_stats(uuid, text) FROM PUBLIC, anon;');
    expect(readRepoFile('src/stores/cognitiveStore.ts')).toContain("rpc('cognitive_memory_stats'");
  });

  it('does not reopen them in a later migration', () => {
    const names = SERVICE_ONLY.map((s) => s.slice(0, s.indexOf('(')));
    for (const file of migrationsAfterFix()) {
      const sql = readRepoFile(`supabase/migrations/${file}`);
      for (const name of names) {
        const grant = new RegExp(`grant\\s+(?:execute|all)[^;]*function\\s+(?:public\\.)?${name}\\b[^;]*\\bto\\b[^;]*\\b(?:public|anon|authenticated)\\b`, 'i');
        expect(sql, `${file} re-grants ${name}`).not.toMatch(grant);
      }
    }
  });

  it('revokes every new SECURITY DEFINER function from anon and authenticated', () => {
    const WAVE0_CUTOFF = '20261221010000_wave0_external_platform.sql';
    const files = migrationsAfterFix();
    const sqlByFile = files.map((file) => ({
      file,
      sql: readRepoFile(`supabase/migrations/${file}`),
    }));

    for (let i = 0; i < sqlByFile.length; i += 1) {
      const { file, sql } = sqlByFile[i];
      for (const name of definerFunctions(sql)) {
        if (REVIEWED_USER_CALLABLE.has(name)) continue;
        const revokeRe = new RegExp(
          `revoke\\s+(?:execute|all)[^;]*function\\s+(?:public\\.)?${name}\\b[^;]*\\bfrom\\b[^;]*`,
          'gi',
        );
        const grantRe = new RegExp(
          `grant\\s+(?:execute|all)[^;]*function\\s+(?:public\\.)?${name}\\b[^;]*\\bto\\b[^;]*\\b(?:public|anon|authenticated)\\b`,
          'i',
        );

        // From Wave 0 onward, every migration defining a SECURITY DEFINER
        // function MUST include same-file REVOKE from PUBLIC, anon, authenticated.
        if (file >= WAVE0_CUTOFF) {
          const sameFileStmts = [...sql.matchAll(revokeRe)].map((m) => m[0]);
          const combined = sameFileStmts.join('\n');
          expect(combined, `${file} leaves ${name} callable by PUBLIC in the same migration`).toMatch(/\bpublic\b/i);
          expect(combined, `${file} leaves ${name} callable by anon in the same migration`).toMatch(/\banon\b/i);
          expect(combined, `${file} leaves ${name} callable by authenticated in the same migration`).toMatch(/\bauthenticated\b/i);
        }

        let lastAnonRevokeIdx = -1;
        let lastAuthRevokeIdx = -1;

        for (let j = i; j < sqlByFile.length; j += 1) {
          for (const match of sqlByFile[j].sql.matchAll(revokeRe)) {
            const stmt = match[0];
            if (/\banon\b/i.test(stmt)) lastAnonRevokeIdx = j;
            if (/\bauthenticated\b/i.test(stmt)) lastAuthRevokeIdx = j;
          }
        }

        expect(lastAnonRevokeIdx, `${file} leaves ${name} callable by anon across migrations`).toBeGreaterThanOrEqual(i);
        expect(lastAuthRevokeIdx, `${file} leaves ${name} callable by authenticated across migrations`).toBeGreaterThanOrEqual(i);

        // Ensure no later migration after the final revoke re-opens the function.
        const effectiveRevokeIdx = Math.max(lastAnonRevokeIdx, lastAuthRevokeIdx);
        for (let k = effectiveRevokeIdx + 1; k < sqlByFile.length; k += 1) {
          expect(
            sqlByFile[k].sql,
            `${sqlByFile[k].file} re-grants ${name} after revoke`,
          ).not.toMatch(grantRe);
        }
      }
    }
  });
});

describe('provider keys open only on the server', () => {
  it('takes decrypt_user_api_key away from signed-out and signed-in callers', () => {
    const sql = readRepoFile(`supabase/migrations/${KEYS_FIX}`);
    expect(sql).toContain('REVOKE EXECUTE ON FUNCTION public.decrypt_user_api_key(uuid) FROM PUBLIC, anon, authenticated;');
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.decrypt_user_api_key(uuid) TO service_role;');
  });

  it('is never called from the browser', () => {
    const callers = sourceFiles('src')
      .filter((f) => !f.startsWith('src/test/') && f !== 'src/integrations/supabase/types.ts')
      .filter((f) => readRepoFile(f).includes('decrypt_user_api_key'));
    expect(callers).toEqual([]);
  });

  it('is not reopened in a later migration', () => {
    const grant = /grant\s+(?:execute|all)[^;]*function\s+(?:public\.)?decrypt_user_api_key\b[^;]*\bto\b[^;]*\b(?:public|anon|authenticated)\b/i;
    const later = readdirSync(join(process.cwd(), 'supabase/migrations'))
      .filter((f) => f.endsWith('.sql') && f > KEYS_FIX);
    for (const file of later) {
      expect(readRepoFile(`supabase/migrations/${file}`), `${file} reopens decrypt_user_api_key`).not.toMatch(grant);
    }
  });
});
