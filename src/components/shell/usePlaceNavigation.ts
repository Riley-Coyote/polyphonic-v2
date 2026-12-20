import { useLayoutEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { workspaceCommonsPath } from '@/features/commons/home/layout';
import { commonsAccount } from '@/features/commons/session';

// Places are tabs within one visit. The brand and New chat actions always
// open a blank composer. Only the place buttons resume a conversation or page.
type Visit = { to: string; key: string };
let recent: { scope?: string; chat?: Visit; commons?: Visit } = {};
commonsAccount.subscribe(() => {
  recent = {};
});

export function usePlaceNavigation(previewScope?: string) {
  const member = useAuthStore((s) => s.user?.id);
  const scope = previewScope ?? member;
  const location = useLocation();
  const navigate = useNavigate();

  useLayoutEffect(() => {
    if (!scope || recent.scope !== scope) recent = { scope };
    if (!scope) return;
    const { pathname, search, key } = location;
    if (/^\/chat(?:\/|$)/.test(pathname)) {
      recent.chat = { to: pathname + search, key };
    }
    if (/^\/commons(?:\/|$)/.test(pathname)) {
      // An invitation is a one-time entry, never a destination to replay.
      if (pathname === '/commons/invitation') return;
      recent.commons = { to: workspaceCommonsPath(pathname, search, location.hash), key };
    }
  }, [scope, location]);

  return (path: string) => {
    const last = path === '/chat' ? recent.chat : path === '/commons' ? recent.commons : undefined;
    if (scope && recent.scope === scope && last) {
      navigate(last.to, { state: { resumeKey: last.key } });
    } else {
      navigate(path === '/commons' ? workspaceCommonsPath() : path);
    }
  };
}
