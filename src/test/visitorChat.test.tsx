import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useVisitorChat } from '@/features/commons/home/useVisitorChat';
import { useLucaGuideStore } from '@/stores/lucaGuideStore';

const auth = vi.hoisted(() => ({ getSession: vi.fn(), signInAnonymously: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth } }));

function Door() {
  const { openGuide } = useVisitorChat();
  const { pathname, search } = useLocation();
  return <button type="button" onClick={() => void openGuide()}>{pathname + search}</button>;
}

describe('Chat for a Commons visitor', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    useLucaGuideStore.getState().setOpen(false);
  });

  it('opens the Guide as a guest, without the sign-in page', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null } });
    auth.signInAnonymously.mockResolvedValue({ data: { user: { id: 'guest' } }, error: null });
    render(<MemoryRouter initialEntries={['/commons']}><Door /></MemoryRouter>);
    await act(async () => { fireEvent.click(screen.getByRole('button')); });
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button')).toHaveTextContent('/chat?guide=1');
    expect(useLucaGuideStore.getState().open).toBe(true);
  });

  it('leaves the visitor in the Commons when a guest session cannot start', async () => {
    auth.getSession.mockResolvedValue({ data: { session: null } });
    auth.signInAnonymously.mockResolvedValue({ data: {}, error: { message: 'down' } });
    render(<MemoryRouter initialEntries={['/commons']}><Door /></MemoryRouter>);
    await act(async () => { fireEvent.click(screen.getByRole('button')); });
    expect(screen.getByRole('button')).toHaveTextContent('/commons');
    expect(useLucaGuideStore.getState().open).toBe(false);
  });
});
