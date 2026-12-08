import { useEffect, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  BookmarkCheck,
  Database,
  FlaskConical,
  FolderCode,
  History,
  SearchCheck,
} from 'lucide-react';
import { THE_WELL_CATALOG, getWellCatalogStats } from '@/lib/theWellCatalog';
import { useAuthStore } from '@/stores/authStore';
import { useResearchStore } from '@/stores/researchStore';
import { useShellStore } from '@/stores/shellStore';
import { ShellMarksLayer } from '../ShellMarks';

const STARTER_QUERIES = [
  'smallest first probe',
  'shock fronts',
  'turbulence',
  'active matter',
  'magnetohydrodynamics',
];

export function ResearchRail() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const cards = useResearchStore((s) => s.cards);
  const selectedCardId = useResearchStore((s) => s.selectedCardId);
  const loadCards = useResearchStore((s) => s.loadCards);
  const setSelectedCardId = useResearchStore((s) => s.setSelectedCardId);
  const seedResearchQuery = useShellStore((s) => s.seedResearchQuery);

  useEffect(() => {
    if (user?.id) void loadCards(user.id);
  }, [user?.id, loadCards]);

  const savedCards = useMemo(() => cards.filter((c) => !c.archived), [cards]);
  const stats = useMemo(() => getWellCatalogStats(), []);
  const domains = useMemo(() => {
    const map = new Map<string, number>();
    for (const fam of THE_WELL_CATALOG) {
      map.set(fam.domain, (map.get(fam.domain) ?? 0) + 1);
    }
    return [...map.entries()];
  }, []);

  const path = location.pathname;
  const searchParams = new URLSearchParams(location.search);
  const activeQ = searchParams.get('q') || '';

  const runSeed = (q: string, family?: string | null) => {
    seedResearchQuery(q, family ?? null);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (family) params.set('family', family);
    navigate(`/research${params.toString() ? `?${params.toString()}` : ''}`);
  };

  return (
    <>
      <div className="poly-rail-scroll" data-testid="research-rail">
        <ShellMarksLayer
          selector=".luca-rail-row[data-active='true']"
          pieceClassName="luca-mark"
          material="plate"
          watchKey={`${path}:${activeQ}:${selectedCardId ?? ''}:${savedCards.length}`}
        />

        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>Research</span>
          </div>
          <button
            type="button"
            className="luca-rail-row"
            data-mark-id="well-home"
            data-active={path === '/research' && !activeQ && !selectedCardId ? 'true' : undefined}
            aria-current={path === '/research' && !activeQ && !selectedCardId ? 'page' : undefined}
            onClick={() => {
              setSelectedCardId(null);
              runSeed('');
            }}
          >
            <span className="luca-rail-face"><FlaskConical size={15} strokeWidth={1.6} /></span>
            <span className="luca-rail-label">The Deep Well</span>
            <span className="luca-rail-meta">{stats.familyCount}</span>
          </button>
        </div>

        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>Query seeds</span>
          </div>
          {STARTER_QUERIES.map((query) => (
            <button
              key={query}
              type="button"
              className="luca-rail-row"
              data-mark-id={`seed-${query}`}
              data-active={path === '/research' && activeQ === query ? 'true' : undefined}
              onClick={() => runSeed(query)}
            >
              <span className="luca-rail-face"><SearchCheck size={14} strokeWidth={1.6} /></span>
              <span className="luca-rail-label" style={{ fontSize: '0.8125rem' }}>{query}</span>
            </button>
          ))}
        </div>

        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>Domains</span>
          </div>
          {domains.map(([domain, count]) => (
            <button
              key={domain}
              type="button"
              className="luca-rail-row"
              data-mark-id={`dom-${domain}`}
              data-active={path === '/research' && activeQ.toLowerCase() === domain.toLowerCase() ? 'true' : undefined}
              onClick={() => runSeed(domain)}
            >
              <span className="luca-rail-face"><Database size={14} strokeWidth={1.6} /></span>
              <span className="luca-rail-label" style={{ fontSize: '0.8125rem' }}>{domain}</span>
              <span className="luca-rail-meta">{count}</span>
            </button>
          ))}
        </div>

        {savedCards.length > 0 ? (
          <div className="luca-rail-section">
            <div className="luca-rail-section-head">
              <span>Truth cards</span>
              <span className="luca-rail-meta">{savedCards.length}</span>
            </div>
            {savedCards.map((card) => (
              <button
                key={card.id}
                type="button"
                className="luca-rail-row"
                data-mark-id={`card-${card.id}`}
                data-active={path === '/research' && selectedCardId === card.id ? 'true' : undefined}
                onClick={() => {
                  setSelectedCardId(card.id);
                  navigate('/research');
                }}
              >
                <span className="luca-rail-face"><BookmarkCheck size={14} strokeWidth={1.6} /></span>
                <span className="luca-rail-label" style={{ fontSize: '0.8125rem' }}>{card.title}</span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="luca-rail-section">
          <div className="luca-rail-section-head">
            <span>Library & files</span>
          </div>
          <button
            type="button"
            className="luca-rail-row"
            data-mark-id="workspace-files"
            data-active={path.startsWith('/workspace') ? 'true' : undefined}
            onClick={() => navigate('/workspace')}
          >
            <span className="luca-rail-face"><FolderCode size={15} strokeWidth={1.6} /></span>
            <span className="luca-rail-label">Workspace files</span>
          </button>
          <button
            type="button"
            className="luca-rail-row"
            data-mark-id="checkpoints"
            data-active={path.startsWith('/checkpoints') ? 'true' : undefined}
            onClick={() => navigate('/checkpoints')}
          >
            <span className="luca-rail-face"><History size={15} strokeWidth={1.6} /></span>
            <span className="luca-rail-label">Checkpoints</span>
          </button>
        </div>
      </div>

      <div className="poly-rail-foot">
        <div className="poly-rail-foot-stat">
          <span>Mapped</span>
          <strong>{stats.totalSizeLabel}</strong>
        </div>
        <div className="poly-rail-foot-stat">
          <span>Saved cards</span>
          <strong>{savedCards.length}</strong>
        </div>
      </div>
    </>
  );
}
