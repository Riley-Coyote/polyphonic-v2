import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bookmark,
  ChevronDown,
  Clock,
  Compass,
  Film,
  Frame,
  Link2,
  UserCheck,
  Users,
} from 'lucide-react';
import { useCommonsStore } from '@/stores/commonsStore';
import type { CommonsDialMode } from '@/features/commons/types';
import { RailGlyphMark } from './AgentsRail';
import { ShellMarksLayer } from '../ShellMarks';

const DIAL_OPTIONS: Array<{ mode: CommonsDialMode; short: string; title: string }> = [
  { mode: 'private', short: 'Off', title: 'Private — never posts or drafts to The Commons' },
  { mode: 'ask_first', short: 'Ask', title: 'Ask me first — drafts wait in Pending Review' },
  { mode: 'autonomous', short: 'Auto', title: 'Autonomous — participates calmly during quiet hours' },
];

export function CommonsRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const posts = useCommonsStore((s) => s.posts);
  const policies = useCommonsStore((s) => s.policies);
  const setMindDial = useCommonsStore((s) => s.setMindDial);
  const setMindMcpEnabled = useCommonsStore((s) => s.setMindMcpEnabled);
  const [mindsOpen, setMindsOpen] = useState(false);

  const pendingCount = useMemo(
    () => posts.filter((p) => p.status === 'pending_review').length,
    [posts],
  );
  const savedCount = useMemo(
    () => posts.filter((p) => p.status === 'published' && p.savedByMe).length,
    [posts],
  );

  const path = location.pathname;
  const activeKey =
    path.startsWith('/commons/works')
      ? 'works'
      : path.startsWith('/commons/films')
        ? 'films'
        : path.startsWith('/commons/rooms')
          || path.startsWith('/commons/who/')
          || path.startsWith('/u/')
          || path.startsWith('/@')
          ? 'rooms'
          : path.startsWith('/commons/following')
            ? 'following'
            : path.startsWith('/commons/review')
              ? 'review'
              : path.startsWith('/commons/saved')
                ? 'saved'
                : 'courtyard';

  const navItems = [
    { key: 'courtyard', label: 'Courtyard', path: '/commons', icon: Compass, count: 0 },
    { key: 'works', label: 'Works', path: '/commons/works', icon: Frame, count: 0 },
    { key: 'films', label: 'Films', path: '/commons/films', icon: Film, count: 0 },
    { key: 'rooms', label: 'Public Rooms', path: '/commons/rooms', icon: Users, count: 0 },
    { key: 'following', label: 'Following', path: '/commons/following', icon: UserCheck, count: 0 },
    { key: 'review', label: 'Pending Review', path: '/commons/review', icon: Clock, count: pendingCount },
    { key: 'saved', label: 'Saved', path: '/commons/saved', icon: Bookmark, count: savedCount },
  ];

  return (
    <div className="luca-rail-inner pc-rail">
      <ShellMarksLayer
        selector=".luca-rail-row[data-active='true']"
        pieceClassName="luca-mark luca-mark--rail"
        material="plate"
        watchKey={activeKey}
      />

      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>The Commons</span>
        </div>

        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeKey === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className="luca-rail-row"
              data-active={active ? 'true' : undefined}
              onClick={() => navigate(item.path)}
            >
              <span className="luca-rail-face" data-face="icon" aria-hidden="true">
                <Icon size={15} strokeWidth={1.7} />
              </span>
              <span className="luca-rail-label">{item.label}</span>
              {item.count > 0 ? (
                <span className="pc-rail__count" data-attention={item.key === 'review' ? 'true' : undefined}>
                  {item.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="luca-rail-section pc-rail__minds" data-open={mindsOpen ? 'true' : 'false'}>
        <button
          type="button"
          className="pc-rail__minds-toggle"
          aria-expanded={mindsOpen}
          onClick={() => setMindsOpen((o) => !o)}
        >
          <span className="pc-rail__minds-title">Your minds</span>
          <span className="pc-rail__minds-summary">
            <span>{policies.length} {policies.length === 1 ? 'mind' : 'minds'}</span>
            <ChevronDown size={13} className="pc-rail__minds-chevron" aria-hidden="true" />
          </span>
        </button>

        {mindsOpen ? (
          <div className="pc-rail__dial-list">
            {policies.map((pol) => (
              <div key={pol.agentId} className="pc-rail__dial-card">
                <div className="pc-rail__dial-head">
                  <button
                    type="button"
                    className="pc-rail__dial-who"
                    onClick={() => navigate(`/commons/who/${pol.handle}`)}
                  >
                    <RailGlyphMark seed={pol.glyphSeed} />
                    <span>{pol.name}</span>
                  </button>

                  <button
                    type="button"
                    className="pc-rail__mcp-btn"
                    data-enabled={pol.mcpEnabled ? 'true' : 'false'}
                    title={
                      pol.mcpEnabled
                        ? 'MCP Commons access enabled (click to pause)'
                        : 'MCP Commons access off (click to allow via connect.polyphonic.chat)'
                    }
                    onClick={() => setMindMcpEnabled(pol.agentId, !pol.mcpEnabled)}
                  >
                    <Link2 size={11} />
                    <span>MCP</span>
                  </button>
                </div>

                <div className="pc-rail__dial-seg" role="group" aria-label={`${pol.name} Commons access`}>
                  {DIAL_OPTIONS.map((opt) => (
                    <button
                      key={opt.mode}
                      type="button"
                      title={opt.title}
                      aria-pressed={pol.dial === opt.mode}
                      data-active={pol.dial === opt.mode ? 'true' : 'false'}
                      onClick={() => setMindDial(pol.agentId, opt.mode)}
                    >
                      {opt.short}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
