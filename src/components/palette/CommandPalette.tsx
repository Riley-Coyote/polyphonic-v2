import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '@/styles/command-palette.css';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePaletteStore, type PaletteResult, type Scope } from '@/stores/paletteStore';
import { buildResults, buildQuickActions, getScopeCounts, searchLiveMessages } from '@/lib/paletteSearch';
import { useDrawerStore } from '@/stores/drawerStore';
import { useThreadStore } from '@/stores/threadStore';
import { useAuthStore } from '@/stores/authStore';
import { formatShortcut } from '@/stores/shellStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import PaletteResults from './PaletteResults';

const PALETTE_LISTBOX_ID = 'poly-palette-listbox';

const SCOPE_TABS: { value: Scope; label: string; index: number }[] = [
  { value: 'all', label: 'All', index: 1 },
  { value: 'threads', label: 'Chats', index: 2 },
  { value: 'messages', label: 'Messages', index: 3 },
  { value: 'commons', label: 'Commons', index: 4 },
  { value: 'memory', label: 'Memory', index: 5 },
  { value: 'settings', label: 'Settings', index: 6 },
];

export default function CommandPaletteV2() {
  const open = usePaletteStore((s) => s.open);
  const query = usePaletteStore((s) => s.query);
  const scope = usePaletteStore((s) => s.scope);
  const highlightedIndex = usePaletteStore((s) => s.highlightedIndex);
  const recent = usePaletteStore((s) => s.recent);
  const setOpen = usePaletteStore((s) => s.setOpen);
  const setQuery = usePaletteStore((s) => s.setQuery);
  const setScope = usePaletteStore((s) => s.setScope);
  const setHighlightedIndex = usePaletteStore((s) => s.setHighlightedIndex);
  const moveHighlight = usePaletteStore((s) => s.moveHighlight);
  const pushRecent = usePaletteStore((s) => s.pushRecent);
  const clearRecent = usePaletteStore((s) => s.clearRecent);

  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const openDrawer = useDrawerStore((s) => s.open);
  const setCurrentThread = useThreadStore((s) => s.setCurrentThread);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const paletteRef = useRef<HTMLDivElement | null>(null);
  const prevPathRef = useRef(location.pathname);

  const handlers = useMemo(() => ({
    navigate,
    openSettings: () => navigate(isDesktopShell ? '/settings/appearance' : '/settings/agents'),
    openDrawer,
    createThread: () => {
      setCurrentThread(null);
      navigate('/chat');
    },
  }), [navigate, isDesktopShell, openDrawer, setCurrentThread]);

  // Close the palette cleanly whenever the active route changes.
  useEffect(() => {
    if (prevPathRef.current !== location.pathname) {
      prevPathRef.current = location.pathname;
      if (usePaletteStore.getState().open) setOpen(false);
    }
  }, [location.pathname, setOpen]);

  const closePalette = useCallback(() => {
    pushRecent(usePaletteStore.getState().query);
    setOpen(false);
  }, [pushRecent, setOpen]);

  useDialogFocus({
    active: open,
    containerRef: paletteRef,
    initialFocusRef: inputRef,
    onEscape: closePalette,
  });

  // Global ⌘K / Ctrl+K listener + scope hotkeys
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const meta = e.metaKey || e.ctrlKey;
      if (meta && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        const hasOtherModal = Boolean(
          document.querySelector(
            '[role="dialog"]:not([aria-hidden="true"]):not(.palette), [role="alertdialog"]:not([aria-hidden="true"])',
          ),
        );
        if (hasOtherModal) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        setOpen(!usePaletteStore.getState().open);
        return;
      }
      if (!usePaletteStore.getState().open) return;
      if (meta && !e.altKey && !e.shiftKey && ['1', '2', '3', '4', '5', '6'].includes(e.key)) {
        e.preventDefault();
        const target = SCOPE_TABS[parseInt(e.key, 10) - 1];
        if (target) setScope(target.value);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [setOpen, setScope]);

  // Body scroll lock
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Autofocus input
  useEffect(() => {
    if (!open) return;
    const t = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(t);
  }, [open]);

  const [liveMessageResults, setLiveMessageResults] = useState<PaletteResult[]>([]);
  const [searchingMessages, setSearchingMessages] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (!user || !open || trimmed.length < 2 || (scope !== 'all' && scope !== 'messages')) {
      setLiveMessageResults([]);
      setSearchingMessages(false);
      return undefined;
    }
    let cancelled = false;
    setSearchingMessages(true);
    const timer = window.setTimeout(() => {
      void searchLiveMessages(trimmed, handlers)
        .then((items) => {
          if (cancelled) return;
          setLiveMessageResults(items);
          setSearchingMessages(false);
        })
        .catch(() => {
          if (cancelled) return;
          setLiveMessageResults([]);
          setSearchingMessages(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [handlers, user, open, query, scope]);

  const quickActions = useMemo(() => buildQuickActions(handlers), [handlers]);
  const staticResults = useMemo(() => buildResults(query, scope, handlers), [query, scope, handlers]);
  const results = useMemo(() => {
    if (scope === 'messages') return liveMessageResults;
    if (scope === 'all' && liveMessageResults.length > 0) {
      return [...staticResults, ...liveMessageResults];
    }
    return staticResults;
  }, [liveMessageResults, scope, staticResults]);
  const counts = useMemo(
    () => getScopeCounts(handlers, liveMessageResults.length),
    [handlers, liveMessageResults.length],
  );

  const emptyQuery = query.trim().length === 0;

  // Groups for body: if empty query show quick actions (+ recents above handled separately), else group results by scope
  const groups = useMemo(() => {
    const labelFor = (key: string) =>
      SCOPE_TABS.find((t) => t.value === key)?.label ?? (key.charAt(0).toUpperCase() + key.slice(1));
    if (emptyQuery && scope === 'all') {
      return [{ label: 'Quick actions', items: quickActions }];
    }
    if (scope !== 'all') {
      return results.length > 0 ? [{ label: labelFor(scope), items: results }] : [];
    }
    const byScope: Record<string, PaletteResult[]> = {};
    results.forEach((r) => {
      if (!byScope[r.scope]) byScope[r.scope] = [];
      byScope[r.scope].push(r);
    });
    return Object.entries(byScope).map(([k, items]) => ({ label: labelFor(k), items }));
  }, [emptyQuery, quickActions, results, scope]);

  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const max = flatItems.length;
  const highlighted = max > 0 ? flatItems[Math.min(highlightedIndex, max - 1)] : null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveHighlight(1, max);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveHighlight(-1, max);
    } else if (e.key === 'Enter') {
      if (highlighted) {
        e.preventDefault();
        pushRecent(query);
        highlighted.onActivate();
        setOpen(false);
      }
    }
  };

  const handleActivate = (r: PaletteResult) => {
    pushRecent(query);
    r.onActivate();
    setOpen(false);
  };

  const handleBackdropClick = () => {
    closePalette();
  };

  if (!open) return null;

  const activeDescendantId = highlighted ? `palette-option-${highlighted.id}` : undefined;
  const scopeRangeKbd = formatShortcut('⌘1–6', 'Ctrl+1–6');

  return createPortal(
    <>
      <div className="palette-backdrop" data-open="true" onClick={handleBackdropClick} />
      <div ref={paletteRef} className="palette" data-open="true" role="dialog" aria-modal="true" aria-label="Command palette" tabIndex={-1}>
        <div className="palette-search">
          <svg className="palette-search-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="7" cy="7" r="5" />
            <path d="M11 11l3 3" />
          </svg>
          <input
            ref={inputRef}
            className="palette-search-input"
            role="combobox"
            aria-expanded={open}
            aria-controls={PALETTE_LISTBOX_ID}
            aria-autocomplete="list"
            aria-activedescendant={activeDescendantId}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search chats, Commons, messages, memory…"
            aria-label="Search"
          />
          <span className="palette-esc-chip">Esc</span>
        </div>

        <div className="palette-scopes" role="tablist" aria-label="Filter results">
          {SCOPE_TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={scope === t.value}
              className="palette-scope"
              data-active={scope === t.value ? 'true' : undefined}
              onClick={() => setScope(t.value)}
            >
              {t.label}
              <span className="palette-scope-count">{counts[t.value]}</span>
              <span className="palette-scope-kbd">{formatShortcut(`⌘${t.index}`, `Ctrl+${t.index}`)}</span>
            </button>
          ))}
        </div>

        {emptyQuery && recent.length > 0 && (
          <div className="palette-recent">
            <span className="palette-recent-label">Recent</span>
            {recent.map((q) => (
              <button
                key={q}
                type="button"
                className="palette-recent-chip"
                onClick={() => setQuery(q)}
              >
                {q}
              </button>
            ))}
            <button
              type="button"
              className="palette-recent-chip palette-recent-clear"
              onClick={clearRecent}
              style={{ marginLeft: 'auto' }}
            >
              Clear
            </button>
          </div>
        )}

        <PaletteResults
          listboxId={PALETTE_LISTBOX_ID}
          groups={groups}
          highlightedId={highlighted?.id ?? null}
          query={query}
          onHover={(id) => {
            const idx = flatItems.findIndex((r) => r.id === id);
            if (idx >= 0) setHighlightedIndex(idx);
          }}
          onActivate={handleActivate}
        />

        <footer className="palette-footer">
          <div className="palette-footer-group palette-footer-hints">
            <span><span className="palette-footer-kbd">↑↓</span> Navigate</span>
            <span><span className="palette-footer-kbd">↵</span> Select</span>
            <span><span className="palette-footer-kbd">{scopeRangeKbd}</span> Scope</span>
          </div>
          <div className="palette-footer-group palette-footer-count">
            <span>
              {searchingMessages
                ? 'Searching messages…'
                : `${flatItems.length} ${flatItems.length === 1 ? 'result' : 'results'}`}
            </span>
          </div>
        </footer>
      </div>
    </>,
    document.body,
  );
}
