import { useEffect } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useSettingsStore } from '@/stores/settingsStore';
import { useInterfaceModeStore } from '@/stores/interfaceModeStore';
import { useSidebarStore } from '@/stores/sidebarStore';
import { useShellVersionStore, type ShellVersion } from '@/stores/shellVersionStore';
import { usePortraitGateStore } from '@/stores/portraitGateStore';
import { useLiveMindStore, type CompanionMarkMode } from '@/stores/liveMindStore';
import {
  DARK_PALETTES,
  LIGHT_PALETTES,
  PAIRED_THEMES,
  useThemeStore,
  type AppearanceMode,
  type DarkPaletteId,
  type EmptyStageBg,
  type LightPaletteId,
  type LivingInkMode,
} from '@/stores/themeStore';
import { Toggle, RadioGroup } from '@/components/settings/FormControls';
import { Section } from '@/components/settings/Section';
import { Slider } from '@/components/settings/Slider';
import { SettingsPage, AgentDot } from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import type { InterfaceMode } from '@/lib/interfaceMode';
import { SegTrack } from '@/components/ui/luca/SegTrack';
import { useOrbToneStore, type OrbTone } from '@/stores/orbToneStore';
import { AgentOrb } from '@/components/shell/AgentOrb';

const DENSITY_OPTIONS = [
  {
    value: 'compact',
    label: 'Compact',
    hint: 'Maximum density. Useful on smaller displays.',
  },
  {
    value: 'default',
    label: 'Default',
    hint: 'Balanced spacing. The recommended setting.',
  },
  {
    value: 'comfortable',
    label: 'Comfortable',
    hint: 'Extra breathing room between elements.',
  },
];

function getDepthOptions(
  shellVersion: ShellVersion,
  portraitUnlocked: boolean,
): Array<{ value: InterfaceMode; label: string; hint: string }> {
  if (shellVersion === 'classic') {
    return [
      {
        value: 'companion',
        label: 'Companion',
        hint: 'Chat-first. Keeps the sidebar tucked away until you open it and simplifies Luca’s guidance.',
      },
      {
        value: 'guided',
        label: 'Guided',
        hint: 'Recommended. Balanced sidebar with deeper diagnostic views revealed when helpful.',
      },
      {
        value: 'studio',
        label: 'Studio',
        hint: 'Full workbench depth with every Memory, Inner Life, Research, Profile, and system section open upfront.',
      },
    ];
  }
  return [
    {
      value: 'companion',
      label: 'Companion',
      hint: 'Chat-first. Keeps the sidebar tucked away until you open it and simplifies Luca’s guidance.',
    },
    {
      value: 'guided',
      label: 'Guided',
      hint: portraitUnlocked
        ? 'Recommended. Calm places (Chats, Agents, Memory, You) with deeper tools revealed when helpful.'
        : 'Recommended. Three calm places (Chats, Agents, Memory) with deeper tools revealed when helpful.',
    },
    {
      value: 'studio',
      label: 'Studio',
      hint: portraitUnlocked
        ? 'Full workbench depth with every Memory, Inner Life, Portrait, and system section open upfront.'
        : 'Full workbench depth with every Memory, Inner Life, and system section open upfront.',
    },
  ];
}

export function MiniCardPreview({
  frame,
  card,
  ink,
  muted,
  split,
}: {
  frame: string;
  card: string;
  ink: string;
  muted: string;
  split?: { frame: string; card: string; ink: string; muted: string };
}) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  if (split) {
    return (
      <div className="poly-palette-preview" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
        <div style={{ background: frame, padding: '8px 0 4px 10px', display: 'flex' }}>
          <div style={{ flex: 1, background: card, borderTopLeftRadius: 5, borderBottomLeftRadius: 5, padding: '7px 6px' }}>
            <div style={{ width: '75%', height: 4, borderRadius: 2, background: ink, opacity: 0.85, marginBottom: 4 }} />
            <div style={{ width: '52%', height: 3, borderRadius: 2, background: muted, opacity: 0.6 }} />
          </div>
        </div>
        <div style={{ background: split.frame, padding: '8px 4px 4px 0', display: 'flex' }}>
          <div style={{ flex: 1, background: split.card, borderTopRightRadius: 5, borderBottomRightRadius: 5, padding: '7px 6px' }}>
            <div style={{ width: '75%', height: 4, borderRadius: 2, background: split.ink, opacity: 0.85, marginBottom: 4 }} />
            <div style={{ width: '52%', height: 3, borderRadius: 2, background: split.muted, opacity: 0.6 }} />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      className="poly-palette-preview"
      style={{ background: frame, padding: '9px 5px 5px 12px', display: 'flex' }}
    >
      <div
        style={{
          flex: 1,
          background: card,
          borderRadius: 6,
          display: 'grid',
          gridTemplateColumns: '26px 1fr',
          overflow: 'hidden',
          border: `1px solid ${ink}12`,
          boxShadow: isDesktopShell ? 'none' : undefined,
        }}
      >
        <div style={{ borderRight: `0.5px solid ${ink}16`, padding: '7px 5px', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ height: 3, borderRadius: 2, background: muted, opacity: 0.5 }} />
          <div style={{ height: 3, borderRadius: 2, background: ink, opacity: 0.7 }} />
          <div style={{ height: 3, borderRadius: 2, background: muted, opacity: 0.35 }} />
        </div>
        <div style={{ padding: '8px 8px', display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ width: '68%', height: 4, borderRadius: 2, background: ink, opacity: 0.88 }} />
          <div style={{ width: '48%', height: 3, borderRadius: 2, background: muted, opacity: 0.55 }} />
          <div style={{ width: '42%', height: 8, borderRadius: 4, background: `${ink}14`, marginLeft: 'auto', marginTop: 'auto' }} />
        </div>
      </div>
    </div>
  );
}

function OrbToneRow() {
  const tone = useOrbToneStore((s) => s.tone);
  const setTone = useOrbToneStore((s) => s.setTone);
  return (
    <div className="set-row">
      <div className="set-row-copy">
        <div className="set-row-label">Agent orbs</div>
        <div className="set-row-desc">
          How every mind's ink orb reads in the rail, feeds and inbox. The open conversation's orb stays white.
        </div>
      </div>
      <div className="set-row-control" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ display: 'inline-flex', gap: 6 }} aria-hidden="true">
          <AgentOrb residentKey="luca" size={20} />
          <AgentOrb residentKey="opus" size={20} />
        </span>
        <SegTrack aria-label="Agent orb tone">
          {([
            { id: 'white', label: 'White' },
            { id: 'dark', label: 'Dark' },
          ] as Array<{ id: OrbTone; label: string }>).map((opt) => {
            const active = tone === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                className="poly-seg-btn"
                data-testid={`appearance-orb-tone-${opt.id}`}
                onClick={() => setTone(opt.id)}
              >
                {opt.label}
              </button>
            );
          })}
        </SegTrack>
      </div>
    </div>
  );
}

let pendingShellFocusId: ShellVersion | null = null;

export default function AppearanceSettings() {
  const {
    font_size,
    show_agent_colors,
    show_timestamps,
    interface_density,
    updateSetting,
  } = useSettingsStore();
  const interfaceMode = useInterfaceModeStore((s) => s.mode);
  const setInterfaceMode = useInterfaceModeStore((s) => s.setMode);
  const setSidebarVisible = useSidebarStore((s) => s.setVisible);
  const shellVersion = useShellVersionStore((s) => s.version);
  const setShellVersion = useShellVersionStore((s) => s.setVersion);
  const portraitUnlocked = usePortraitGateStore((s) => s.unlocked);

  const mode = useThemeStore((s) => s.mode);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const darkPalette = useThemeStore((s) => s.darkPalette);
  const lightPalette = useThemeStore((s) => s.lightPalette);
  const emptyStageBg = useThemeStore((s) => s.emptyStageBg);
  const livingInkMode = useThemeStore((s) => s.livingInkMode);

  const setMode = useThemeStore((s) => s.setMode);
  const setDarkPalette = useThemeStore((s) => s.setDarkPalette);
  const setLightPalette = useThemeStore((s) => s.setLightPalette);
  const setPairedTheme = useThemeStore((s) => s.setPairedTheme);
  const setEmptyStageBg = useThemeStore((s) => s.setEmptyStageBg);
  const setLivingInkMode = useThemeStore((s) => s.setLivingInkMode);
  const companionMarkMode = useLiveMindStore((s) => s.companionMarkMode);
  const setCompanionMarkMode = useLiveMindStore((s) => s.setCompanionMarkMode);
  const effectiveStageBg: EmptyStageBg = emptyStageBg === 'liquid' ? 'horizon' : emptyStageBg;

  const time = useClock();
  const depthOptions = getDepthOptions(shellVersion, portraitUnlocked);
  const isDesktopShell = shellVersion === 'desktop';

  useEffect(() => {
    if (pendingShellFocusId !== shellVersion) return;
    const targetId = pendingShellFocusId;
    pendingShellFocusId = null;
    const focusTarget = () => {
      const btn = document.querySelector<HTMLButtonElement>(
        `[data-testid="appearance-shell-${targetId}"]`,
      );
      if (btn && document.activeElement !== btn) {
        btn.focus({ preventScroll: true });
      }
    };
    focusTarget();
    const raf = requestAnimationFrame(focusTarget);
    return () => cancelAnimationFrame(raf);
  }, [shellVersion]);

  const handleDepthChange = (nextMode: InterfaceMode) => {
    void setInterfaceMode(nextMode);
    if (nextMode === 'companion') setSidebarVisible(false);
    else setSidebarVisible(true);
  };

  let sectionCounter = 0;
  const nextSectionNum = () => {
    sectionCounter += 1;
    return String(sectionCounter).padStart(2, '0');
  };

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span><AgentDot /> luca</span>
            <span>settings · <span className="v">appearance</span></span>
          </>
        ),
        right: (
          <>
            <span>{isDesktopShell ? (resolvedDark ? 'black' : 'paper') : 'classic'}</span>
            <span>{time}</span>
          </>
        ),
      }}
    >
      <div className="set-head">
        <h1
          className="set-head-title"
          style={{
            fontSize: isDesktopShell ? 'var(--text-page)' : '1.5rem',
            fontWeight: 600,
            letterSpacing: '-0.02em',
          }}
        >
          Appearance
        </h1>
        {!isDesktopShell ? (
          <p className="set-head-sub">
            Interface version, depth, density, and reading comfort.
          </p>
        ) : null}
      </div>

      <div className="set-body">
        <Section
          number={nextSectionNum()}
          name="Interface"
          title="Interface version"
          desc="Switch anytime between the new desktop-style workspace and Classic Polyphonic. Your threads, agents, and memories stay identical."
        >
          <div className="set-row">
            <div className="set-row-copy">
              <div className="set-row-label">Interface</div>
              <div className="set-row-desc">
                {isDesktopShell
                  ? 'New L-frame desktop shell with Black & Paper palettes and streamlined places.'
                  : 'Classic dark terminal shell with the expandable left rail and every legacy sidebar section.'}
              </div>
            </div>
            <div className="set-row-control">
              <SegTrack aria-label="Interface version">
                {([
                  { id: 'desktop', label: 'New (Desktop shell)' },
                  { id: 'classic', label: 'Classic' },
                ] as Array<{ id: ShellVersion; label: string }>).map((opt) => {
                  const active = shellVersion === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      tabIndex={active ? 0 : -1}
                      className="poly-seg-btn"
                      data-testid={`appearance-shell-${opt.id}`}
                      onClick={() => {
                        if (opt.id !== shellVersion) {
                          pendingShellFocusId = opt.id;
                          void setShellVersion(opt.id);
                        }
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </SegTrack>
            </div>
          </div>
        </Section>

        {isDesktopShell ? (
          <Section
            number={nextSectionNum()}
            name="Theme"
            title="Mode & palette"
            desc="Black by night, Paper by day, or follow your computer’s setting."
          >
          <div className="set-row">
            <div className="set-row-copy">
              <div className="set-row-label">Mode</div>
              <div className="set-row-desc">
                {mode === 'system'
                  ? 'Black by night, Paper by day.'
                  : mode === 'light'
                    ? 'Daylight Paper with soft shadow and clean surfaces.'
                    : 'True matte black for quiet focus.'}
              </div>
            </div>
            <div className="set-row-control">
              <SegTrack aria-label="Color mode">
                {([
                  { id: 'system', label: 'System', icon: Monitor },
                  { id: 'light', label: 'Light', icon: Sun },
                  { id: 'dark', label: 'Dark', icon: Moon },
                ] as Array<{ id: AppearanceMode; label: string; icon: React.ComponentType<{ size?: number; 'aria-hidden'?: boolean }> }>).map((opt) => {
                  const Icon = opt.icon;
                  const active = mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      tabIndex={active ? 0 : -1}
                      className="poly-seg-btn"
                      data-testid={`appearance-mode-${opt.id}`}
                      onClick={() => setMode(opt.id)}
                    >
                      <Icon size={13} aria-hidden={true} />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </SegTrack>
            </div>
          </div>

          <div style={{ paddingTop: 18 }}>
            <div className="set-row-desc" style={{ marginBottom: 10 }}>
              {mode === 'system' ? 'Paired dark & light palettes' : resolvedDark ? 'Dark palette' : 'Light palette'}
            </div>
            <div
              className={`poly-palette-grid${mode !== 'system' && !resolvedDark ? ' poly-palette-grid--3' : ''}`}
              data-testid="settings-theme"
            >
              {mode === 'system'
                ? PAIRED_THEMES.map((pair) => {
                    const d = DARK_PALETTES[pair.dark].preview;
                    const l = LIGHT_PALETTES[pair.light].preview;
                    const active = darkPalette === pair.dark && lightPalette === pair.light;
                    return (
                      <button
                        key={pair.id}
                        type="button"
                        className="poly-palette-tile"
                        aria-pressed={active}
                        data-testid={`theme-pair-${pair.id}`}
                        onClick={() => setPairedTheme(pair.dark, pair.light)}
                      >
                        <MiniCardPreview {...d} split={l} />
                        <span className="poly-palette-label">{pair.label}</span>
                      </button>
                    );
                  })
                : resolvedDark
                  ? (Object.values(DARK_PALETTES)).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="poly-palette-tile"
                        aria-pressed={darkPalette === p.id}
                        data-testid={`theme-option-${p.id}`}
                        onClick={() => setDarkPalette(p.id as DarkPaletteId)}
                      >
                        <MiniCardPreview {...p.preview} />
                        <span className="poly-palette-label">{p.label}</span>
                      </button>
                    ))
                  : (Object.values(LIGHT_PALETTES)).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="poly-palette-tile"
                        aria-pressed={lightPalette === p.id}
                        data-testid={`theme-option-${p.id}`}
                        onClick={() => setLightPalette(p.id as LightPaletteId)}
                      >
                        <MiniCardPreview {...p.preview} />
                        <span className="poly-palette-label">{p.label}</span>
                      </button>
                    ))}
            </div>
          </div>
          </Section>
        ) : null}

        {isDesktopShell ? (
          <Section
            number={nextSectionNum()}
            name="Stage"
            title="Chat stage & presence"
            desc="Choose the ambient backdrop on new chats and the emblem at the top of active conversations."
          >
            <div className="set-row">
              <div className="set-row-copy">
                <div className="set-row-label">Empty stage backdrop</div>
                <div className="set-row-desc">
                  {effectiveStageBg === 'horizon'
                    ? 'A soft horizon behind a new chat.'
                    : effectiveStageBg === 'contours'
                      ? 'Subtle engraved topographic contour lines.'
                      : 'Plain quiet card floor with no ambient surface.'}
                </div>
              </div>
              <div className="set-row-control">
                <SegTrack aria-label="Empty stage backdrop">
                  {([
                    { id: 'horizon', label: 'Horizon' },
                    { id: 'contours', label: 'Contours' },
                    { id: 'quiet', label: 'Quiet' },
                  ] as Array<{ id: EmptyStageBg; label: string }>).map((opt) => {
                    const active = effectiveStageBg === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        tabIndex={active ? 0 : -1}
                        className="poly-seg-btn"
                        data-testid={`appearance-stage-bg-${opt.id}`}
                        onClick={() => setEmptyStageBg(opt.id)}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </SegTrack>
              </div>
            </div>
            <div className="set-row">
              <div className="set-row-copy">
                <div className="set-row-label">Chat header emblem</div>
                <div className="set-row-desc">
                  {companionMarkMode === 'dust'
                    ? 'Synaptic lens that glimmers with live recall and opens the full mind on click.'
                    : 'Monochrome fluid ink sphere pinned above the conversation.'}
                </div>
              </div>
              <div className="set-row-control">
                <SegTrack aria-label="Chat header emblem">
                  {([
                    { id: 'orb', label: 'Fluid ink' },
                    { id: 'dust', label: 'Synaptic lens' },
                  ] as Array<{ id: CompanionMarkMode; label: string }>).map((opt) => {
                    const active = companionMarkMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        tabIndex={active ? 0 : -1}
                        className="poly-seg-btn"
                        data-testid={`appearance-companion-mark-${opt.id}`}
                        onClick={() => setCompanionMarkMode(opt.id)}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </SegTrack>
              </div>
            </div>
          </Section>
        ) : null}

        <Section
          number={nextSectionNum()}
          name="Depth"
          title="Interface depth"
          desc={
            isDesktopShell
              ? 'Choose how much of Polyphonic stays open upfront. Your core places remain reachable anytime.'
              : 'Choose how much of Polyphonic stays open upfront.'
          }
        >
          <RadioGroup
            ariaLabel="Interface depth"
            options={depthOptions}
            value={interfaceMode}
            onChange={(v) => handleDepthChange(v as InterfaceMode)}
          />
        </Section>

        <Section
          number={nextSectionNum()}
          name="Layout"
          title="Interface density"
          desc="How tightly content packs into each surface."
        >
          <RadioGroup
            ariaLabel="Interface density"
            options={DENSITY_OPTIONS}
            value={interface_density}
            onChange={(v) => updateSetting('interface_density', v)}
          />
        </Section>

        <Section
          number={nextSectionNum()}
          name="Typography"
          title="Font size"
          desc="Base size for message and reading text. Code blocks scale proportionally."
        >
          <div className="set-row">
            <div className="set-row-copy">
              <div className="set-row-label">Message font size</div>
              <div className="set-row-desc">Adjust between 12 and 18 pixels.</div>
            </div>
            <div className="set-row-control">
              <Slider
                value={font_size}
                min={12}
                max={18}
                suffix="px"
                ariaLabel="Message font size"
                onChange={(v) => updateSetting('font_size', v)}
              />
            </div>
          </div>
        </Section>

        <Section
          number={nextSectionNum()}
          name="Display"
          title="Conversation details"
          desc="Preferences saved across sessions."
        >
          <div className="set-row">
            <div className="set-row-copy">
              <div className="set-row-label">Living Ink</div>
              <div className="set-row-desc">
                {livingInkMode === 'full'
                  ? 'Full expressive ink with rich pigment, wet sheen, and gentle text cadence.'
                  : livingInkMode === 'calm'
                    ? 'Keeps color and typographic emphasis while turning off text motion and shimmer.'
                    : 'Plain monochrome text with all Living Ink styling turned off.'}
              </div>
            </div>
            <div className="set-row-control">
              <SegTrack aria-label="Living Ink mode">
                {([
                  { id: 'full', label: 'Full' },
                  { id: 'calm', label: 'Calm' },
                  { id: 'plain', label: 'Plain' },
                ] as Array<{ id: LivingInkMode; label: string }>).map((opt) => {
                  const active = livingInkMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      tabIndex={active ? 0 : -1}
                      className="poly-seg-btn"
                      data-testid={`appearance-living-ink-${opt.id}`}
                      onClick={() => setLivingInkMode(opt.id)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </SegTrack>
            </div>
          </div>
          <OrbToneRow />
          <div className="set-row">
            <div className="set-row-copy">
              <div className="set-row-label">Show timestamps</div>
              <div className="set-row-desc">Reveal message times on hover (and inline on phones).</div>
            </div>
            <div className="set-row-control">
              <Toggle
                on={show_timestamps}
                ariaLabel="Show timestamps"
                onChange={() => updateSetting('show_timestamps', !show_timestamps)}
              />
            </div>
          </div>
          <div className="set-row">
            <div className="set-row-copy">
              <div className="set-row-label">Agent colors</div>
              <div className="set-row-desc">Tint agent labels gently in multi-voice threads.</div>
            </div>
            <div className="set-row-control">
              <Toggle
                on={show_agent_colors}
                ariaLabel="Agent colors"
                onChange={() => updateSetting('show_agent_colors', !show_agent_colors)}
              />
            </div>
          </div>
        </Section>
      </div>
    </SettingsPage>
  );
}
