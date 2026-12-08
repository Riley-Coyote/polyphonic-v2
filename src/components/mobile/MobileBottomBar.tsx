import { useLocation, useNavigate } from 'react-router-dom';
import { Bot, FlaskConical, MessagesSquare, NotebookText, User } from 'lucide-react';
import { resolveShellPlace, type ShellPlaceId } from '@/stores/shellStore';

const MOBILE_TABS: Array<{
  id: ShellPlaceId;
  label: string;
  path: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}> = [
  { id: 'chats', label: 'Chats', path: '/chat', icon: MessagesSquare },
  { id: 'agents', label: 'Agents', path: '/agents', icon: Bot },
  { id: 'memory', label: 'Memory', path: '/memory', icon: NotebookText },
  { id: 'research', label: 'Research', path: '/research', icon: FlaskConical },
  { id: 'profile', label: 'You', path: '/profile', icon: User },
];

/**
 * Compact translucent phone companion tab bar echoing Polyphonic's mobile
 * layout (Screenshot #7). Gives 1-tap reach to every top-level place on phones.
 */
export function MobileBottomBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const active = resolveShellPlace(location.pathname);

  return (
    <nav className="poly-mobile-tabbar" aria-label="Primary mobile navigation">
      {MOBILE_TABS.map((tab) => {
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
