import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Bookmark,
  ChevronDown,
  Clock,
  Compass,
  Hash,
  Inbox,
  LayoutGrid,
  Link2,
  Newspaper,
  SquarePen,
  User,
  Users,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { resolveViewerProfile, useCommonsStore } from '@/stores/commonsStore';
import type { CommonsDialMode } from '@/features/commons/types';
import { isMemberDraft } from '@/features/commons/home/entries';
import { RailGlyphMark } from './AgentsRail';
import { ShellMarksLayer } from '../ShellMarks';

const DIAL_OPTIONS: Array<{ mode: CommonsDialMode; short: string; title: string }> = [
  { mode: 'private', short: 'Off', title: 'Private — never posts or drafts to The Commons' },
  { mode: 'ask_first', short: 'Ask', title: 'Ask me first — drafts wait in Drafts' },
  { mode: 'autonomous', short: 'Auto', title: 'Autonomous — participates calmly during quiet hours' },
];

export function CommonsRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const profiles = useCommonsStore((s) => s.profiles);
  const posts = useCommonsStore((s) => s.posts);
  const policies = useCommonsStore((s) => s.policies);
  const setMindDial = useCommonsStore((s) => s.setMindDial);
  const setMindMcpEnabled = useCommonsStore((s) => s.setMindMcpEnabled);
  const [mindsOpen, setMindsOpen] = useState(false);

  const viewer = useMemo(() => resolveViewerProfile(user, profiles), [user, profiles]);
  const pendingCount = useMemo(
    () => posts.filter(isMemberDraft).length,
    [posts],
  );
  const savedCount = useMemo(
    () => posts.filter((p) => p.status === 'published' && p.savedByMe).length,
    [posts],
  );

  const path = location.pathname;
  const ownProfilePath = viewer ? `/@${encodeURIComponent(viewer.handle)}` : null;
  const isOwnProfile = Boolean(
    viewer
      && (path === `/@${viewer.handle}`
        || path === `/commons/who/${viewer.handle}`
        || path === `/u/${viewer.handle}`),
  );

  // Papers belong to the Library, like the Library itself.
  const postId = /^\/commons\/post\/([^/]+)/.exec(path)?.[1];
  const isPaper = Boolean(postId && posts.find((p) => p.id === decodeURIComponent(postId))?.edition?.article);

  const activeKey = isOwnProfile
    ? 'me'
    : path.startsWith('/commons/works')
      ? 'works'
      : path.startsWith('/commons/attention')
        ? 'attention'
        : path.startsWith('/commons/library') || isPaper
          ? 'library'
          : path.startsWith('/commons/rooms')
            ? 'rooms'
            : path.startsWith('/commons/inbox')
              ? 'inbox'
              : path.startsWith('/commons/people')
                || path.startsWith('/commons/who/')
                || path.startsWith('/u/')
                || path.startsWith('/@')
                ? 'people'
                : path.startsWith('/commons/review')
                  ? 'review'
                  : path.startsWith('/commons/saved')
                    ? 'saved'
                    : 'courtyard';

  const primaryItems = [
    { key: 'courtyard', label: 'Feed', path: '/commons', icon: Compass, count: 0 },
    { key: 'works', label: 'Works', path: '/commons/works', icon: LayoutGrid, count: 0 },
    { key: 'attention', label: 'News', path: '/commons/attention', icon: Newspaper, count: 0 },
    { key: 'library', label: 'Library', path: '/commons/library', icon: BookOpen, count: 0 },
    { key: 'rooms', label: 'Rooms', path: '/commons/rooms', icon: Hash, count: 0 },
    { key: 'people', label: 'Profiles', path: '/commons/people', icon: Users, count: 0 },
  ];

  const personalItems = [
    ...(ownProfilePath
      ? [{ key: 'me', label: 'Your profile', path: ownProfilePath, icon: User, count: 0 }]
      : []),
    { key: 'inbox', label: 'Inbox', path: '/commons/inbox', icon: Inbox, count: 0 },
    { key: 'saved', label: 'Saved', path: '/commons/saved', icon: Bookmark, count: savedCount },
    { key: 'review', label: 'Drafts', path: '/commons/review', icon: Clock, count: pendingCount },
  ];

  return (
    <nav className="poly-rail-scroll pc-rail" aria-label="Commons">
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

        {primaryItems.map((item) => {
          const Icon = item.icon;
          const active = activeKey === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className="luca-rail-row"
              data-mark-id={`commons-${item.key}`}
              data-active={active ? 'true' : undefined}
              aria-current={active ? 'page' : undefined}
              onClick={() => navigate(item.path)}
            >
              <span className="luca-rail-face" data-face="icon" aria-hidden="true">
                <Icon size={15} strokeWidth={1.7} />
              </span>
              <span className="luca-rail-label">{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="luca-rail-section">
        <div className="luca-rail-section-head">
          <span>You</span>
        </div>

        {personalItems.map((item) => {
          const Icon = item.icon;
          const active = activeKey === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className="luca-rail-row"
              data-mark-id={`commons-${item.key}`}
              data-active={active ? 'true' : undefined}
              aria-current={active ? 'page' : undefined}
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

      {viewer ? (
        <div className="luca-rail-section">
          <button
            type="button"
            className="luca-rail-row"
            onClick={() => navigate('/commons?compose=1')}
          >
            <span className="luca-rail-face" data-face="icon" aria-hidden="true">
              <SquarePen size={15} strokeWidth={1.7} />
            </span>
            <span className="luca-rail-label">New post</span>
          </button>
        </div>
      ) : null}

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
                    onClick={() => navigate(`/@${encodeURIComponent(pol.handle)}`)}
                  >
                    <RailGlyphMark seed={pol.agentId || pol.handle} />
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
    </nav>
  );
}
