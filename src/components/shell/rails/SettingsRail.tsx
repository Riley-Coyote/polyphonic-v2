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
  MessageSquareText,
  Mic,
  Palette,
  SlidersHorizontal,
  Sparkles,
  User,
  type LucideIcon,
} from 'lucide-react';
import { prefetchCoreSettingsRoutes, prefetchRoute } from '@/lib/routePrefetch';
import { isCommonsPreview } from '@/features/commons/session';
import { FEATURE_SETTINGS_RAIL_LINKS } from '@/features/registry';
import { ShellMarksLayer } from '../ShellMarks';
import '@/styles/shell-secondary.css';

interface SettingItem {
  id: string;
  label: string;
  path: string;
  match?: string[];
  icon: LucideIcon;
}

const BASE_GROUPS: Array<{ heading: string; items: SettingItem[] }> = [
  {
    heading: 'You',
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
      { id: 'imessage', label: 'iMessage', path: '/imessage', icon: MessageSquareText },
      { id: 'skills', label: 'Self-model & skills', path: '/settings/skills', match: ['/settings/skills', '/profile/skills'], icon: Sparkles },
      { id: 'routines', label: 'Routines', path: '/settings/routines', match: ['/settings/routines', '/profile/schedule'], icon: CalendarClock },
    ],
  },
  {
    heading: 'Application',
    items: [
      { id: 'help', label: 'Guide & help', path: '/settings/help', icon: HelpCircle },
    ],
  },
  {
    heading: 'Advanced',
    items: [
      { id: 'local-runtime', label: 'Local runtime', path: '/settings/local-runtime', icon: Cpu },
      { id: 'cron-health', label: 'Background checks', path: '/settings/cron-health', icon: Activity },
    ],
  },
];

const GROUPS: Array<{ heading: string; items: SettingItem[] }> = BASE_GROUPS.map((group) => {
  const extras = FEATURE_SETTINGS_RAIL_LINKS.filter((link) => link.group === group.heading).map(
    (link): SettingItem => ({
      id: link.id,
      label: link.label,
      path: link.path,
      match: link.match,
      icon: link.icon ?? Link2,
    }),
  );
  return extras.length > 0 ? { ...group, items: [...group.items, ...extras] } : group;
});

export const ALL_SETTINGS_ITEMS: SettingItem[] = GROUPS.flatMap((g) => g.items);

export function SettingsRail() {
  const navigate = useNavigate();
  const path = useLocation().pathname;

  useEffect(() => {
    if (!isCommonsPreview) prefetchCoreSettingsRoutes();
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
          <div
            key={group.heading}
            className="luca-rail-section"
            data-section={group.heading === 'Advanced' ? 'advanced' : undefined}
          >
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
                  onPointerEnter={isCommonsPreview ? undefined : () => prefetchRoute(item.path)}
                  onFocus={isCommonsPreview ? undefined : () => prefetchRoute(item.path)}
                >
                  <span className="luca-rail-face"><Icon size={14} strokeWidth={1.6} aria-hidden="true" /></span>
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
