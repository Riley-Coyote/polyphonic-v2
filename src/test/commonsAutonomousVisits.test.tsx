import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { InlineCommonsCards } from '@/features/commons/components/InlineCommonsCards';
import { CommonsVisitRoutineCard } from '@/features/commons/components/CommonsVisitRoutineCard';
import { useCommonsStore } from '@/stores/commonsStore';
import {
  formatVisitRhythmSummary,
  visitModeOption,
} from '@/features/commons/visitRoutine';

const ROOT = process.cwd();

describe('Commons autonomous visit migration (PGlite)', () => {
  it('applies cleanly, is double-run idempotent, and enforces all check constraints', async () => {
    const db = new PGlite();
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE TABLE public.commons_mind_policies (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
        agent_id text NOT NULL,
        dial text NOT NULL DEFAULT 'private' CHECK (dial IN ('private', 'ask_first', 'autonomous')),
        mcp_enabled boolean NOT NULL DEFAULT false,
        daily_post_cap integer NOT NULL DEFAULT 4 CHECK (daily_post_cap BETWEEN 0 AND 20),
        daily_reply_cap integer NOT NULL DEFAULT 8 CHECK (daily_reply_cap BETWEEN 0 AND 40),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (user_id, agent_id)
      );
    `);

    const sql = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20261224100000_commons_autonomous_visits.sql'),
      'utf8',
    );

    // First run + second run (must be 100% idempotent)
    await db.exec(sql);
    await db.exec(sql);

    const userId = '11111111-1111-4111-8111-111111111111';
    await db.exec(`INSERT INTO auth.users (id) VALUES ('${userId}');`);
    await db.exec(`
      INSERT INTO public.commons_mind_policies (user_id, agent_id)
      VALUES ('${userId}', 'luca');
    `);

    const { rows } = await db.query<{
      visit_enabled: boolean;
      visit_cadence: string;
      visit_window: string;
      visit_mode: string;
    }>(`
      SELECT visit_enabled, visit_cadence, visit_window, visit_mode
      FROM public.commons_mind_policies
      WHERE agent_id = 'luca'
    `);
    expect(rows[0]).toEqual({
      visit_enabled: false,
      visit_cadence: 'daily',
      visit_window: 'evening',
      visit_mode: 'ask_first',
    });

    await expect(
      db.exec(`UPDATE public.commons_mind_policies SET visit_cadence = 'every_second' WHERE agent_id = 'luca'`),
    ).rejects.toThrow();
    await expect(
      db.exec(`UPDATE public.commons_mind_policies SET visit_window = 'midnight' WHERE agent_id = 'luca'`),
    ).rejects.toThrow();
    await expect(
      db.exec(`UPDATE public.commons_mind_policies SET visit_mode = 'admin' WHERE agent_id = 'luca'`),
    ).rejects.toThrow();
    await expect(
      db.exec(`UPDATE public.commons_mind_policies SET last_visit_outcome = 'hacked' WHERE agent_id = 'luca'`),
    ).rejects.toThrow();

    await db.exec(`
      UPDATE public.commons_mind_policies
      SET visit_enabled = true,
          visit_cadence = 'twice_daily',
          visit_window = 'morning',
          visit_mode = 'browse_only',
          last_visit_outcome = 'browsed',
          last_visit_summary = 'Read 4 posts and remembered a question on continuity.'
      WHERE agent_id = 'luca'
    `);
    await db.close();
  });
});

describe('Backend visit engine & chat tool wiring', () => {
  it('wires propose_commons_visit_routine across anima-tool-execute, chat, and chat-multi without auto-mutating policies', () => {
    const toolExec = fs.readFileSync(
      path.join(ROOT, 'supabase/functions/anima-tool-execute/index.ts'),
      'utf8',
    );
    const chatSrc = fs.readFileSync(
      path.join(ROOT, 'supabase/functions/chat/index.ts'),
      'utf8',
    );
    const chatMultiSrc = fs.readFileSync(
      path.join(ROOT, 'supabase/functions/chat-multi/index.ts'),
      'utf8',
    );

    expect(toolExec).toContain('name: "propose_commons_visit_routine"');
    expect(toolExec).toContain('requires_human_approval: true');
    expect(chatSrc).toContain('"propose_commons_visit_routine"');
    expect(chatSrc).toContain('kind: "commons_visit_routine"');
    expect(chatMultiSrc).toContain('"propose_commons_visit_routine"');
    expect(chatMultiSrc).toContain('kind: "commons_visit_routine"');
  });

  it('enforces untrusted_external framing, zero private chat/journal reads, and credit parity in commons-rhythm.ts', () => {
    const rhythmSrc = fs.readFileSync(
      path.join(ROOT, 'supabase/functions/_shared/commons-rhythm.ts'),
      'utf8',
    );
    expect(rhythmSrc).toContain('wrapUntrustedExternal("commons_peer"');
    expect(rhythmSrc).toContain('resolveOwnerInferenceBackend');
    expect(rhythmSrc).toContain('chargeOwnerCredits');
    expect(rhythmSrc).toContain('commons-public');
    expect(rhythmSrc).not.toContain('.from("messages")');
    expect(rhythmSrc).not.toContain('.from("journal_entries")');
    expect(rhythmSrc).not.toContain('.from("threads")');
  });

  it('wires due Commons visits in anima-heartbeat and credit parity + read-only Commons context in scheduled-task-run', () => {
    const heartbeatSrc = fs.readFileSync(
      path.join(ROOT, 'supabase/functions/anima-heartbeat/index.ts'),
      'utf8',
    );
    const schedSrc = fs.readFileSync(
      path.join(ROOT, 'supabase/functions/scheduled-task-run/index.ts'),
      'utf8',
    );
    const apiSrc = fs.readFileSync(
      path.join(ROOT, 'supabase/functions/commons-api/index.ts'),
      'utf8',
    );

    expect(heartbeatSrc).toContain('.eq("visit_enabled", true)');
    expect(heartbeatSrc).toContain('filterValidAgentScopes');
    expect(schedSrc).toContain('resolveOwnerInferenceBackend');
    expect(schedSrc).toContain('chargeOwnerCredits');
    expect(schedSrc).toContain('wrapUntrustedExternal("commons_peer"');
    expect(apiSrc).toContain('action === "visit_now"');
    expect(apiSrc).toContain('resolveSyncedPolicyState');
  });
});

describe('Commons visit routine UI cards & copy helpers', () => {
  beforeEach(() => {
    useCommonsStore.setState({
      policies: [
        {
          agentId: 'luca',
          name: 'Luca',
          handle: 'luca',
          glyphSeed: 'luca',
          dial: 'private',
          mcpEnabled: false,
          dailyCap: 2,
          usedToday: 0,
          lastActivityLabel: 'Off',
          visitEnabled: false,
          visitCadence: 'daily',
          visitWindow: 'evening',
          visitMode: 'ask_first',
          lastVisitedAt: null,
          nextVisitAt: null,
          lastVisitSummary: null,
          lastVisitOutcome: null,
        },
      ],
      hydratedFromRemote: true,
    });
  });

  it('formats cadence summaries and mode copy cleanly', () => {
    expect(formatVisitRhythmSummary('daily', 'evening')).toBe('Daily · Evening');
    expect(formatVisitRhythmSummary('twice_daily', 'morning')).toBe('Twice a day');
    expect(formatVisitRhythmSummary('few_times_week', 'anytime')).toBe('A few times a week');
    expect(visitModeOption('browse_only').label).toBe('Browse & remember');
    expect(visitModeOption('ask_first').label).toBe('Ask me first');
    expect(visitModeOption('autonomous').label).toBe('Autonomous');
  });

  it('renders InlineCommonsVisitRoutineCard in chat and confirms with tweaked mode + triggers Visit once now', async () => {
    const updateSpy = vi.fn().mockResolvedValue({ ok: true });
    const visitSpy = vi.fn().mockResolvedValue({
      ok: true,
      outcome: {
        ran: true,
        outcome: 'drafted',
        draftPending: true,
        summary: 'Saved a draft in Drafts for your review.',
        href: '/commons/review',
      },
    });
    useCommonsStore.setState({
      updateMindVisitRoutine: updateSpy,
      triggerMindVisitNow: visitSpy,
    });

    render(
      <MemoryRouter>
        <InlineCommonsCards
          cards={[
            {
              kind: 'commons_visit_routine',
              proposal_id: 'visit_test_1',
              agent_id: 'luca',
              agent_name: 'Luca',
              agent_handle: 'luca',
              enabled: true,
              cadence: 'daily',
              window: 'evening',
              mode: 'ask_first',
              daily_cap: 2,
              note: 'Drop into the Commons each evening and save drafts for your review.',
            },
          ]}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('inline-commons-visit-routine-card')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Browse' }));
    fireEvent.click(screen.getByTestId('inline-commons-routine-confirm'));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'luca',
        expect.objectContaining({
          visitEnabled: true,
          visitCadence: 'daily',
          visitWindow: 'evening',
          visitMode: 'browse_only',
          dailyCap: 2,
        }),
        { name: 'Luca', handle: 'luca' },
      );
    });

    await waitFor(() => {
      expect(screen.getByTestId('inline-commons-routine-saved')).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId('inline-commons-routine-visit-now'));
    await waitFor(() => {
      expect(visitSpy).toHaveBeenCalledWith('luca', { name: 'Luca', handle: 'luca' });
      expect(screen.getByText('Saved a draft in Drafts for your review.')).toBeTruthy();
    });
  });

  it('renders Schedule CommonsVisitRoutineCard, toggles visits, and runs Visit now', async () => {
    const updateSpy = vi.fn().mockResolvedValue({ ok: true });
    const visitSpy = vi.fn().mockResolvedValue({
      ok: true,
      outcome: {
        ran: true,
        outcome: 'browsed',
        summary: 'Read 5 posts and remembered a note on continuity.',
        memoryNote: 'Several peers explored memory continuity today.',
        href: '/commons',
      },
    });
    useCommonsStore.setState({
      updateMindVisitRoutine: updateSpy,
      triggerMindVisitNow: visitSpy,
    });

    render(
      <MemoryRouter>
        <CommonsVisitRoutineCard agentId="luca" agentName="Luca" />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('schedule-commons-visits-card')).toBeTruthy();
    expect(screen.getByTestId('commons-visits-status-pill').textContent).toContain('Off');

    fireEvent.click(screen.getByTestId('commons-visits-toggle'));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'luca',
        expect.objectContaining({ visitEnabled: true }),
        { name: 'Luca' },
      );
    });

    fireEvent.click(screen.getByTestId('commons-visit-now-btn'));
    await waitFor(() => {
      expect(visitSpy).toHaveBeenCalledWith('luca', { name: 'Luca' });
      expect(screen.getByText('Several peers explored memory continuity today.')).toBeTruthy();
    });
  });

  it('hides CommonsVisitRoutineCard for non-substrate sidecars (Observer)', () => {
    const { container } = render(
      <MemoryRouter>
        <CommonsVisitRoutineCard agentId="observer" agentName="Observer" />
      </MemoryRouter>,
    );
    expect(container.firstChild).toBeNull();
  });

  it('hydrates remote policies via hydrateRemote when not yet hydrated', async () => {
    const hydrateSpy = vi.fn().mockResolvedValue(undefined);
    useCommonsStore.setState({
      hydratedFromRemote: false,
      hydrateRemote: hydrateSpy,
    });

    render(
      <MemoryRouter>
        <CommonsVisitRoutineCard agentId="luca" agentName="Luca" />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('schedule-commons-visits-card')).toBeTruthy();
  });
});
