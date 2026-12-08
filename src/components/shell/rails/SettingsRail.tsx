import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bot,
  CalendarClock,
  Cpu,
  Download,
  Globe,
  HelpCircle,
  KeyRound,
  Link2,
  Mic,
  Palette,
  SlidersHorizontal,
  Sparkles,
  User,
} from 'lucide-react';
import { prefetchCoreSettingsRoutes, prefetchRoute } from '@/lib/routePrefetch';
import { ShellMarksLayer } from '../ShellMarks';

interface SettingItem {
  id: string;
  label: string;
  path: string;
  match?: string[];
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}

const GROUPS: Array<{ heading: string; items: SettingItem[] }> = [
  {
    heading: 'Account',
    items: [
      { id: 'account', label: 'Account', path: '/settings/account', icon: User },
      { id: 'public-profile', label: 'Public profile', path: '/settings/public-profile', icon: Globe },
      { id: 'portability', label: 'Import & export', path: '/settings/portability', icon: Download },
    ],
  },
  {
    heading: 'Experience',
    items: [
      { id: 'appearance', label: 'Appearance', path: '/settings/appearance', icon: Palette },
      { id: 'general', label: 'General', path: '/settings/general', icon: SlidersHorizontal },
      { id: 'voice', label: 'Voice', path: '/settings/voice', icon: Mic },
    ],
  },
  {
    heading: 'Agent system',
    items: [
      { id: 'agents', label: 'Agents', path: '/agents', match: ['/agents', '/settings/agents'], icon: Bot },
      { id: 'models', label: 'Models & keys', path: '/settings/models', icon: KeyRound },
      { id: 'connected', label: 'Connected apps', path: '/settings/connected-apps', icon: Link2 },
      { id: 'skills', label: 'Self-model & skills', path: '/settings/skills', match: ['/settings/skills', '/profile/skills'], icon: Sparkles },
      { id: 'routines', label: 'Routines', path: '/settings/routines', match: ['/settings/routines', '/profile/schedule'], icon: CalendarClock },
      { id: 'local-runtime', label: 'Local runtime', path: '/settings/local-runtime', icon: Cpu },
    ],
  },
  {
    heading: 'Application',
    items: [
      { id: 'cron-health', label: 'Cron health', path: '/settings/cron-health', icon: Activity },
      { id: 'help', label: 'Guide & help', path: '/settings/help', icon: HelpCircle },
    ],
  },
];

export const ALL_SETTINGS_ITEMS: SettingItem[] = GROUPS.flatMap((g) => g.items);

export function SettingsRail() {
  const navigate = useNavigate();
  const path = useLocation().pathname;

  useEffect(() => {
    prefetchCoreSettingsRoutes();
  }, []);

  const isActive = (item: SettingItem) => {
    const candidates = item.match ?? [item.path];
    return candidates.some((p) => path === p || path.startsWith(`${p}/`));
  };

  return (
    <>
      <div className="poly-rail-scroll" data-testid="settings-rail">
        <ShellMarksLayer
          selector=".luca-rail-row[data-active='true']"
          pieceClassName="luca-mark"
          material="plate"
          watchKey={path}
        />

        {GROUPS.map((group) => (
          <div key={group.heading} className="luca-rail-section">
            <div className="luca-rail-section-head">
              <span>{group.heading}</span>
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  className="luca-rail-row"
                  data-mark-id={`set-${item.id}`}
                  data-active={active ? 'true' : undefined}
                  onClick={() => navigate(item.path)}
                  onPointerEnter={() => prefetchRoute(item.path)}
                  onFocus={() => prefetchRoute(item.path)}
                >
                  <span className="luca-rail-face"><Icon size={14.5} strokeWidth={1.6} /></span>
                  <span className="luca-rail-label">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div className="poly-rail-foot">
        <div className="poly-rail-foot-stat">
          <span>Polyphonic Web</span>
          <strong>v2</strong>
        </div>
      </div>
    </>
  );
}
