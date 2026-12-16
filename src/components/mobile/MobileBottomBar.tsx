import { useLocation, useNavigate } from 'react-router-dom';
import { Bot, Compass, MessagesSquare, NotebookText, User, type LucideIcon } from 'lucide-react';
import { resolveShellPlace, type ShellPlaceId } from '@/stores/shellStore';
import { usePortraitGateStore } from '@/stores/portraitGateStore';

interface MobileTabDef {
  id: ShellPlaceId;
  label: string;
  path: string;
  icon: LucideIcon;
}

const BASE_MOBILE_TABS: MobileTabDef[] = [
  { id: 'chats', label: 'Chats', path: '/chat', icon: MessagesSquare },
  { id: 'agents', label: 'Agents', path: '/agents', icon: Bot },
  { id: 'memory', label: 'Memory', path: '/memory', icon: NotebookText },
  { id: 'commons', label: 'Commons', path: '/commons', icon: Compass },
];

const PROFILE_MOBILE_TAB: MobileTabDef = {
  id: 'profile',
  label: 'You',
  path: '/profile',
  icon: User,
};

/**
 * Compact translucent phone companion tab bar echoing Polyphonic's mobile
 * layout. Gives 1-tap reach to every visible top-level place on phones.
 */
export function MobileBottomBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const active = resolveShellPlace(location.pathname);
  const portraitUnlocked = usePortraitGateStore((s) => s.unlocked);
  const tabs = portraitUnlocked
    ? [...BASE_MOBILE_TABS, PROFILE_MOBILE_TAB]
    : BASE_MOBILE_TABS;

  return (
    <nav className="poly-mobile-tabbar" aria-label="Primary mobile navigation">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isCurrent = active === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            className="poly-mobile-tabbar__btn"
            data-active={isCurrent ? 'true' : undefined}
            aria-current={isCurrent ? 'page' : undefined}
            onClick={() => navigate(tab.path)}
          >
            <Icon size={19} strokeWidth={isCurrent ? 1.9 : 1.55} />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
