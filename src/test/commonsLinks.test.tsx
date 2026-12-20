import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { Go, Place } from '@/features/commons/links';
import { AddressContext, address } from '@/features/commons/addresses';
import { MemberContext, type CommonsSession } from '@/features/commons/home/context';

// Anything in the Commons that goes somewhere is a real link: it can open in a new tab, its address
// can be copied, and a screen reader calls it a link. A plain click still arrives the Commons' way.

function Where() {
  return <output aria-label="Location">{useLocation().pathname}</output>;
}

function renderAt(ui: ReactNode, session?: Partial<CommonsSession>) {
  return render(
    <MemoryRouter initialEntries={['/commons']}>
      <MemberContext.Provider value={(session ?? null) as CommonsSession | null}>
        {ui}
        <Where />
      </MemberContext.Provider>
    </MemoryRouter>,
  );
}

describe('Commons links', () => {
  it('names a person as a link to their profile', () => {
    renderAt(<Go to="/commons/who/june">June Park</Go>);
    expect(screen.getByRole('link', { name: 'June Park' }).getAttribute('href')).toBe('/commons/who/june');
  });

  it('arrives through open() on a plain click', () => {
    const open = vi.fn();
    renderAt(
      <Go to="/commons/who/june" fromEntry="/commons/post/1">
        June Park
      </Go>,
      { open },
    );
    const followed = fireEvent.click(screen.getByRole('link', { name: 'June Park' }));
    expect(open).toHaveBeenCalledWith('/commons/who/june', '/commons/post/1');
    expect(followed).toBe(false);
  });

  it('leaves a modified click to the browser, so it can open a new tab', () => {
    const open = vi.fn();
    renderAt(<Go to="/commons/who/june">June Park</Go>, { open });
    for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const) {
      fireEvent.click(screen.getByRole('link', { name: 'June Park' }), { [key]: true });
    }
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Location').textContent).toBe('/commons');
  });

  it('follows the router where there is no member session', () => {
    renderAt(<Go to="/commons/rooms">See all</Go>);
    fireEvent.click(screen.getByRole('link', { name: 'See all' }));
    expect(screen.getByLabelText('Location').textContent).toBe('/commons/rooms');
  });

  it('keeps a shared place a button until its host serves that address', () => {
    const go = vi.fn();
    const first = renderAt(
      <Place to={address.profile('june')} go={go}>
        June Park
      </Place>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'June Park' }));
    expect(go).toHaveBeenCalledTimes(1);
    first.unmount();

    renderAt(
      <AddressContext.Provider value={{ profile: (handle) => '/@' + handle }}>
        <Place to={address.profile('june')} go={go}>
          June Park
        </Place>
      </AddressContext.Provider>,
    );
    const link = screen.getByRole('link', { name: 'June Park' });
    expect(link.getAttribute('href')).toBe('/@june');
    fireEvent.click(link);
    expect(go).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('Location').textContent).toBe('/commons');
  });
});
