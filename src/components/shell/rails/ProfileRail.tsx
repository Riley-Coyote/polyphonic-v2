import { useLocation, useNavigate } from 'react-router-dom';
import {
  Brain,
  Compass,
  Eclipse,
  Fingerprint,
  Globe,
  Heart,
  MessageCircle,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useViewTabStore, type ProfileTab } from '@/stores/viewTabStore';
import { ShellMarksLayer } from '../ShellMarks';

export const PROFILE_TABS: Array<{
  id: ProfileTab;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}> = [
  { id: 'Portrait', label: 'Portrait', icon: Sparkles },
  { id: 'Personality', label: 'Personality', icon: Fingerprint },
  { id: 'Communication', label: 'Communication', icon: MessageCircle },
  { id: 'Emotions', label: 'Emotions', icon: Heart },
  { id: 'Values', label: 'Values', icon: Compass },
  { id: 'Relationships', label: 'Relationships', icon: Users },
  { id: 'Cognition', label: 'Cognition', icon: Brain },
  { id: 'Growth', label: 'Growth', icon: TrendingUp },
  { id: 'Shadow', label: 'Shadow', icon: Eclipse },
];

export function ProfileRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const profileTab = useViewTabStore((s) => s.profileTab);
  const setProfileTab = useViewTabStore((s) => s.setProfileTab);

  const onPublic = location.pathname === '/settings/public-profile';
  const onProfile = location.pathname === '/profile';

  const openTab = (tab: ProfileTab) => {
    setProfileTab(tab);
    navigate(`/profile?tab=${tab.toLowerCase()}`);
  };

  return (
    <div className="poly-rail-scroll" data-testid="profile-rail">
      <ShellMarksLayer
        selector=".luca-rail-row[data-active='true']"
        pieceClassName="luca-mark"
        material="plate"
        watchKey={`${location.pathname}:${profileTab}`}
      />

      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Your portrait</span>
        </div>
        {PROFILE_TABS.map((item) => {
          const Icon = item.icon;
          const active = onProfile && profileTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className="luca-rail-row"
              data-mark-id={`profile-${item.id}`}
              data-active={active ? 'true' : undefined}
              onClick={() => openTab(item.id)}
            >
              <span className="luca-rail-face"><Icon size={14.5} strokeWidth={1.6} /></span>
              <span className="luca-rail-label">{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>Public</span>
        </div>
        <button
          type="button"
          className="luca-rail-row"
          data-mark-id="public-profile"
          data-active={onPublic ? 'true' : undefined}
          onClick={() => navigate('/settings/public-profile')}
        >
          <span className="luca-rail-face"><Globe size={14.5} strokeWidth={1.6} /></span>
          <span className="luca-rail-label">Public profile</span>
        </button>
      </div>
    </div>
  );
}
