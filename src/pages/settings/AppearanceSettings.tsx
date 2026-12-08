import { Monitor, Moon, Sun } from 'lucide-react';
import { useSettingsStore } from '@/stores/settingsStore';
import { useInterfaceModeStore } from '@/stores/interfaceModeStore';
import { useSidebarStore } from '@/stores/sidebarStore';
import {
  DARK_PALETTES,
  GLASS_BACKDROPS,
  LIGHT_PALETTES,
  PAIRED_THEMES,
  useThemeStore,
  type AppearanceMode,
  type DarkPaletteId,
  type EmptyCenterpiece,
  type FrameMaterial,
  type LightPaletteId,
} from '@/stores/themeStore';
import { Toggle, RadioGroup } from '@/components/settings/FormControls';
import { Section } from '@/components/settings/Section';
import { Slider } from '@/components/settings/Slider';
import { SettingsPage, AgentDot } from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import type { InterfaceMode } from '@/lib/interfaceMode';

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

const DEPTH_OPTIONS: Array<{ value: InterfaceMode; label: string; hint: string }> = [
  {
    value: 'companion',
    label: 'Companion',
    hint: 'Chat-first. Keeps the sidebar tucked away until you open it and simplifies Luca’s guidance.',
  },
  {
    value: 'guided',
    label: 'Guided',
    hint: 'Recommended. Five calm places (Chats, Agents, Memory, Research, You) with deeper tools revealed when helpful.',
  },
  {
    value: 'studio',
    label: 'Studio',
    hint: 'Full workbench depth with every Memory, Inner Life, Research, Profile, and system section open upfront.',
  },
];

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
          border: `0.5px solid ${ink}18`,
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

  const mode = useThemeStore((s) => s.mode);
  const resolvedDark = useThemeStore((s) => s.resolvedDark);
  const darkPalette = useThemeStore((s) => s.darkPalette);
  const lightPalette = useThemeStore((s) => s.lightPalette);
  const frame = useThemeStore((s) => s.frame);
  const backdrop = useThemeStore((s) => s.backdrop);
  const emptyCenterpiece = useThemeStore((s) => s.emptyCenterpiece);

  const setMode = useThemeStore((s) => s.setMode);
  const setDarkPalette = useThemeStore((s) => s.setDarkPalette);
  const setLightPalette = useThemeStore((s) => s.setLightPalette);
  const setPairedTheme = useThemeStore((s) => s.setPairedTheme);
  const setFrame = useThemeStore((s) => s.setFrame);
  const setBackdrop = useThemeStore((s) => s.setBackdrop);
  const setEmptyCenterpiece = useThemeStore((s) => s.setEmptyCenterpiece);

  const time = useClock();

  const handleDepthChange = (nextMode: InterfaceMode) => {
    void setInterfaceMode(nextMode);
    if (nextMode === 'companion') setSidebarVisible(false);
    else setSidebarVisible(true);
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
            <span>{resolvedDark ? 'black' : 'paper'}</span>
            <span>{time}</span>
          </>
        ),
      }}
    >
      <div className="set-head">
        <h1 className="set-head-title" style={{ fontSize: '1.5rem', fontWeight: 600, letterSpacing: '-0.02em' }}>
          Appearance
        </h1>
        <p className="set-head-sub">
          Theme, outer frame material, empty chat stage, and reading comfort.
        </p>
      </div>

      <div className="set-body">
        <Section
          number="01"
          name="Theme"
          title="Mode & frame"
          desc="Switch smoothly between dark Black and daylight Paper, or follow your computer’s setting."
        >
          <div className="set-row">
            <div className="set-row-copy">
              <div className="set-row-label">Mode</div>
              <div className="set-row-desc">
                {mode === 'system'
                  ? 'Matches your device appearance automatically.'
                  : mode === 'light'
                    ? 'Daylight Paper with soft ink-cast shadow and zero harsh outlines.'
                    : 'True dark frame for quiet focus.'}
              </div>
            </div>
            <div className="set-row-control">
              <div className="poly-seg-track" role="group" aria-label="Color mode">
                {([
                  { id: 'system', label: 'System', icon: Monitor },
                  { id: 'light', label: 'Light', icon: Sun },
                  { id: 'dark', label: 'Dark', icon: Moon },
                ] as Array<{ id: AppearanceMode; label: string; icon: React.ComponentType<{ size?: number }> }>).map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className="poly-seg-btn"
                      aria-pressed={mode === opt.id}
                      data-testid={`appearance-mode-${opt.id}`}
                      onClick={() => setMode(opt.id)}
                    >
                      <Icon size={13} />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="set-row">
            <div className="set-row-copy">
              <div className="set-row-label">Frame</div>
              <div className="set-row-desc">
                {frame === 'glass'
                  ? 'Soft smoked glass around the solid inner card, over a quiet horizon backdrop.'
                  : resolvedDark
                    ? 'Solid black frame, nothing showing through it.'
                    : 'Solid paper frame, nothing showing through it.'}
              </div>
            </div>
            <div className="set-row-control">
              <div className="poly-seg-track" role="group" aria-label="Outer frame material">
                {([
                  { id: 'solid', label: resolvedDark ? 'Black' : 'Paper' },
                  { id: 'glass', label: 'Glass' },
                ] as Array<{ id: FrameMaterial; label: string }>).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="poly-seg-btn"
                    aria-pressed={frame === opt.id}
                    data-testid={`appearance-frame-${opt.id}`}
                    onClick={() => setFrame(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {frame === 'glass' ? (
            <div style={{ paddingTop: 12 }}>
              <div className="set-row-desc" style={{ marginBottom: 8 }}>
                Atmosphere behind the glass frame
              </div>
              <div className="poly-backdrop-grid">
                {GLASS_BACKDROPS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="poly-backdrop-chip"
                    aria-pressed={backdrop === item.id}
                    onClick={() => setBackdrop(item.id)}
                  >
                    <div className="poly-backdrop-swatch" style={{ background: item.swatch }} />
                    <span className="poly-palette-label">{item.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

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

        <Section
          number="02"
          name="Stage"
          title="Empty chat centerpiece"
          desc="Choose what rests over the contour field when you start a fresh conversation."
        >
          <div className="set-row">
            <div className="set-row-copy">
              <div className="set-row-label">Presence style</div>
              <div className="set-row-desc">
                {emptyCenterpiece === 'orb'
                  ? 'Web’s signature stippled particle sphere over subtle contour lines.'
                  : 'Desktop’s minimal blinking eyes drop over subtle contour lines.'}
              </div>
            </div>
            <div className="set-row-control">
              <div className="poly-seg-track" role="group" aria-label="Empty chat centerpiece">
                {([
                  { id: 'orb', label: 'Particle orb' },
                  { id: 'eyes', label: 'Minimal eyes' },
                ] as Array<{ id: EmptyCenterpiece; label: string }>).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="poly-seg-btn"
                    aria-pressed={emptyCenterpiece === opt.id}
                    onClick={() => setEmptyCenterpiece(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Section>

        <Section
          number="03"
          name="Depth"
          title="Interface depth"
          desc="Choose how much of Polyphonic stays open upfront. All five places remain reachable anytime."
        >
          <RadioGroup
            options={DEPTH_OPTIONS}
            value={interfaceMode}
            onChange={(v) => handleDepthChange(v as InterfaceMode)}
          />
        </Section>

        <Section
          number="04"
          name="Layout"
          title="Interface density"
          desc="How tightly content packs into each surface."
        >
          <RadioGroup
            options={DENSITY_OPTIONS}
            value={interface_density}
            onChange={(v) => updateSetting('interface_density', v)}
          />
        </Section>

        <Section
          number="05"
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
          number="06"
          name="Display"
          title="Conversation details"
          desc="Preferences saved across sessions."
        >
          <div className="set-row">
            <div className="set-row-copy">
              <div className="set-row-label">Show timestamps</div>
              <div className="set-row-desc">Reveal message times on hover (and inline on phones).</div>
            </div>
            <div className="set-row-control">
              <Toggle
                on={show_timestamps}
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
                onChange={() => updateSetting('show_agent_colors', !show_agent_colors)}
              />
            </div>
          </div>
        </Section>
      </div>
    </SettingsPage>
  );
}
