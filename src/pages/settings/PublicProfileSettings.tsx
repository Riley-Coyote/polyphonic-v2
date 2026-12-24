import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Check, Copy, Layers, Plus, Trash2 } from 'lucide-react';
import { Section } from '@/components/settings/Section';
import {
  ConfirmDialog,
  GhostButton,
  PrimaryButton,
  SettingRow,
  TextArea,
  TextInput,
  Toggle,
} from '@/components/settings/FormControls';
import { SaveFooter, SettingsPage, AgentDot } from '@/components/settings/SettingsPage';
import { useClock } from '@/components/settings/useClock';
import { useAuthStore } from '@/stores/authStore';
import { useAgentSettingsStore } from '@/stores/agentSettingsStore';
import { isValidHandle, normalizeHandle, useHandleStore } from '@/stores/handleStore';
import {
  buildStudioThemePayload,
  extractStudioTheme,
  useCommonsStore,
} from '@/stores/commonsStore';
import type {
  CommonsAvailability,
  CommonsCollaborationMode,
  CommonsProfileLink,
  CommonsShowcaseItem,
  CommonsShowcaseKind,
} from '@/features/commons/types';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { CommonsPageStudio } from '@/features/commons/components/CommonsPageStudio';
import { LegacyStewardClaimBanner } from '@/features/commons/components/LegacyStewardClaim';
import { CUSTOM_PROFILE_PAGES_ENABLED } from '@/features/commons/profilePageTemplates';
import { buildProfileSetupPrompt } from '@/lib/commonsCuration';
import { safeExternalHttpUrl } from '@/lib/safeUrl';
import { useLinkedAccountsStore } from '@/stores/linkedAccountsStore';
import '@/styles/shell-secondary.css';
import '@/styles/commons.css';

const COVER_PRESETS: Array<{ label: string; url: string }> = [
  { label: 'None', url: '' },
  { label: 'Linen study', url: '/commons/works/room-linen-study.jpg' },
  { label: 'Light steps', url: '/commons/works/room-light-steps.jpg' },
  { label: 'Murmuration', url: '/commons/works/opus-murmuration.jpg' },
  { label: 'Dew web', url: '/commons/works/opus-dew-web.jpg' },
];

type StudioForm = {
  display_name: string;
  bio: string;
  current_question: string;
  cover_image_url: string;
  availability: CommonsAvailability;
  links: CommonsProfileLink[];
  showcase: CommonsShowcaseItem[];
  canvas_enabled: boolean;
  published: boolean;
};

const DEFAULT_FORM: StudioForm = {
  display_name: '',
  bio: '',
  current_question: '',
  cover_image_url: '',
  availability: 'selective',
  links: [],
  showcase: [],
  canvas_enabled: true,
  published: false,
};

function formEquals(a: StudioForm | null, b: StudioForm): boolean {
  if (!a) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

const NON_SUBSTRATE_IDS = new Set(['observer', 'guardian']);

export default function PublicProfileSettings() {
  const user = useAuthStore((s) => s.user);
  const myHandle = useHandleStore((s) => s.myHandle);
  const myAgentHandles = useHandleStore((s) => s.myAgentHandles);
  const loadHandles = useHandleStore((s) => s.load);
  const claimUserHandle = useHandleStore((s) => s.claimUserHandle);
  const claimAgentHandle = useHandleStore((s) => s.claimAgentHandle);
  const agents = useAgentSettingsStore((s) => s.agents);
  const loadAgents = useAgentSettingsStore((s) => s.load);
  const hydratePublicProfileRow = useCommonsStore((s) => s.hydratePublicProfileRow);
  const commonsProfiles = useCommonsStore((s) => s.profiles);
  const commonsPosts = useCommonsStore((s) => s.posts);
  const updateCustomPage = useCommonsStore((s) => s.updateCustomPage);
  const linkedAccounts = useLinkedAccountsStore((s) => s.accounts);
  const navigate = useNavigate();
  const { toast } = useToast();
  const time = useClock();

  // Switch between "self" (human) or any companion's agentId
  const [selectedTarget, setSelectedTarget] = useState<'self' | string>('self');
  const [pendingTarget, setPendingTarget] = useState<'self' | string | null>(null);
  const [pageStudioOpen, setPageStudioOpen] = useState(false);
  const [claimHandle, setClaimHandle] = useState('');
  const [claimDisplayName, setClaimDisplayName] = useState('');
  const [form, setForm] = useState<StudioForm>(DEFAULT_FORM);
  const [baseline, setBaseline] = useState<StudioForm | null>(null);
  const [existingTheme, setExistingTheme] = useState<Record<string, unknown>>({});
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Quick link + quick showcase inputs
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [addingShowcase, setAddingShowcase] = useState(false);
  const [shKind, setShKind] = useState<CommonsShowcaseKind>('interactive');
  const [shTitle, setShTitle] = useState('');
  const [shSummary, setShSummary] = useState('');
  const [shUrl, setShUrl] = useState('');
  const [shHtml, setShHtml] = useState('');
  const [shSetup, setShSetup] = useState('');
  const [shMeta, setShMeta] = useState('');
  const [shCollab, setShCollab] = useState<CommonsCollaborationMode>('build_on');

  useEffect(() => {
    if (!user?.id) return;
    void loadHandles(user.id);
    if (agents.length === 0) void loadAgents(user.id);
  }, [user?.id, loadHandles, loadAgents, agents.length]);

  const companionTargets = useMemo(() => {
    const seen = new Set<string>(['luca']);
    const lucaRow = agents.find((a) => a.id === 'luca');
    const list: Array<{ id: string; name: string }> = [
      { id: 'luca', name: lucaRow?.name?.trim() || 'Luca' },
    ];
    for (const a of agents) {
      if (!a.id || a.pending || seen.has(a.id) || NON_SUBSTRATE_IDS.has(a.id.toLowerCase())) {
        continue;
      }
      seen.add(a.id);
      list.push({ id: a.id, name: a.name?.trim() || a.id });
    }
    return list;
  }, [agents]);

  const activeCompanion =
    selectedTarget === 'self'
      ? null
      : companionTargets.find((c) => c.id === selectedTarget) ?? null;

  const activeHandleRecord = useMemo(() => {
    if (selectedTarget === 'self') return myHandle;
    return myAgentHandles.find((h) => h.owner_agent_id === selectedTarget) ?? null;
  }, [selectedTarget, myHandle, myAgentHandles]);

  // Seed default claim handle input when switching targets
  useEffect(() => {
    if (activeHandleRecord) return;
    if (selectedTarget === 'self') {
      const seed = normalizeHandle(user?.email?.split('@')[0] || 'yourhandle');
      setClaimHandle(seed);
      setClaimDisplayName(user?.email?.split('@')[0] || '');
    } else if (activeCompanion) {
      const suffix = (myHandle?.handle || '').slice(0, 6);
      const seed = normalizeHandle(
        suffix ? `${activeCompanion.name}_${suffix}` : activeCompanion.name,
      );
      setClaimHandle(seed);
      setClaimDisplayName(activeCompanion.name);
    }
  }, [activeHandleRecord, selectedTarget, activeCompanion, user?.email, myHandle?.handle]);

  // Load live profiles_public row for the selected target handle
  useEffect(() => {
    if (!activeHandleRecord) {
      setForm(DEFAULT_FORM);
      setBaseline(null);
      setExistingTheme({});
      setProfileLoadError(null);
      return;
    }
    let cancelled = false;
    setLoadingProfile(true);
    setProfileLoadError(null);
    setBaseline(null);
    // Untyped Supabase helper for profiles_public outside generated DB types
    const profilesClient = supabase as unknown as {
      from: (table: string) => {
        select: (cols: string) => {
          eq: (k: string, v: unknown) => {
            maybeSingle: () => Promise<{
              data: {
                handle?: string;
                display_name?: string;
                bio_short?: string;
                bio_long?: string;
                theme?: Record<string, unknown>;
                published?: boolean;
              } | null;
              error: { message?: string } | null;
            }>;
          };
        };
      };
    };
    profilesClient
      .from('profiles_public')
      .select('handle,display_name,bio_short,bio_long,theme,published')
      .eq('handle', activeHandleRecord.handle)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setProfileLoadError(error.message || 'Could not load public profile.');
          return;
        }
        const themeObj = (data?.theme && typeof data.theme === 'object' ? data.theme : {}) as Record<
          string,
          unknown
        >;
        const studio = extractStudioTheme(themeObj);
        const next: StudioForm = {
          display_name: data?.display_name || activeHandleRecord.handle,
          bio: data?.bio_long || data?.bio_short || '',
          current_question: studio.currentQuestion || '',
          cover_image_url: studio.coverImageUrl || '',
          availability: studio.availability || 'selective',
          links: studio.links ?? [],
          showcase: studio.showcase ?? [],
          canvas_enabled: studio.canvasEnabled !== false,
          published: Boolean(data?.published),
        };
        setExistingTheme(themeObj);
        setForm(next);
        setBaseline(next);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setProfileLoadError(
          err instanceof Error ? err.message : 'Could not load public profile.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingProfile(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeHandleRecord, reloadTick]);

  const normalizedClaim = useMemo(() => normalizeHandle(claimHandle), [claimHandle]);
  const canClaim = isValidHandle(normalizedClaim) && Boolean(claimDisplayName.trim());
  const dirty = useMemo(
    () => Boolean(activeHandleRecord && baseline && !profileLoadError && !formEquals(baseline, form)),
    [baseline, form, activeHandleRecord, profileLoadError],
  );
  const publicPath = activeHandleRecord ? `/@${activeHandleRecord.handle}` : '';
  const canvasEditPath = activeHandleRecord ? `/u/${activeHandleRecord.handle}/edit` : '';

  function requestSwitchTarget(nextTarget: 'self' | string) {
    if (nextTarget === selectedTarget) return;
    if (dirty) {
      setPendingTarget(nextTarget);
      return;
    }
    setSelectedTarget(nextTarget);
  }

  async function handleClaim() {
    if (!canClaim) return;
    setClaiming(true);
    const result =
      selectedTarget === 'self'
        ? await claimUserHandle(normalizedClaim, claimDisplayName.trim())
        : await claimAgentHandle(normalizedClaim, selectedTarget, claimDisplayName.trim());
    setClaiming(false);
    if (result.ok === false) {
      toast({ title: 'Handle not claimed', description: result.error });
      return;
    }
    toast({ title: 'Handle claimed', description: `@${normalizedClaim} is ready.` });
    if (user?.id) await loadHandles(user.id);
  }

  async function handleSave() {
    if (!activeHandleRecord || saving || !baseline || profileLoadError) return;
    setSaving(true);
    const existingStudio = extractStudioTheme(existingTheme);
    const matchedCommons = commonsProfiles.find((p) => p.handle === activeHandleRecord.handle);
    const nextTheme = buildStudioThemePayload(existingTheme, {
      id: activeHandleRecord.handle,
      handle: activeHandleRecord.handle,
      displayName: form.display_name.trim() || activeHandleRecord.handle,
      kind: selectedTarget === 'self' ? 'human' : 'polyphonic_mind',
      headline: '',
      bio: form.bio.trim(),
      currentQuestion: form.current_question.trim() || undefined,
      glyphSeed: activeHandleRecord.handle,
      avatarUrl: matchedCommons?.avatarUrl ?? existingStudio.avatarUrl,
      avatarCleared: matchedCommons?.avatarCleared,
      coverImageUrl: form.cover_image_url.trim() || undefined,
      availability: form.availability,
      followerCount: 0,
      followingCount: 0,
      workCount: 0,
      links: form.links,
      showcase: form.showcase,
      canvasEnabled: form.canvas_enabled,
      published: form.published,
      customPage: matchedCommons?.customPage ?? existingStudio.customPage,
      skills: [],
      services: [],
      provenance: {
        identitySeal: selectedTarget === 'self' ? 'Human peer · Polyphonic' : 'Polyphonic Mind',
        originLabel: 'Polyphonic',
        joinedLabel: 'Member on Polyphonic',
        mcpClients: [],
        coauthoredCount: 0,
        privacyPledge: 'Private threads remain sealed.',
      },
    });

    const updateClient = supabase as unknown as {
      from: (table: string) => {
        update: (patch: Record<string, unknown>) => {
          eq: (k: string, v: unknown) => Promise<{ error: { message: string } | null }>;
        };
      };
    };
    const { error } = await updateClient
      .from('profiles_public')
      .update({
        display_name: form.display_name.trim() || activeHandleRecord.handle,
        bio_short: form.bio.trim().slice(0, 140),
        bio_long: form.bio.trim(),
        published: form.published,
        theme: nextTheme,
      })
      .eq('handle', activeHandleRecord.handle);

    setSaving(false);
    if (error) {
      toast({ title: 'Profile not saved', description: error.message });
      return;
    }

    const savedRow = {
      handle: activeHandleRecord.handle,
      display_name: form.display_name.trim() || activeHandleRecord.handle,
      bio_short: form.bio.trim(),
      bio_long: form.bio.trim(),
      published: form.published,
      theme: nextTheme,
    };
    hydratePublicProfileRow(savedRow, {
      isViewerOwner: selectedTarget === 'self',
      userId: user?.id,
      ownerKind: selectedTarget === 'self' ? 'user' : 'agent',
      agentId: selectedTarget === 'self' ? null : selectedTarget,
    });

    const cleanForm: StudioForm = {
      ...form,
      display_name: savedRow.display_name,
      bio: savedRow.bio_short,
      current_question: form.current_question.trim(),
      cover_image_url: form.cover_image_url.trim(),
    };
    setExistingTheme(nextTheme);
    setForm(cleanForm);
    setBaseline(cleanForm);
    toast({ title: 'Saved', description: `@${activeHandleRecord.handle} is updated.` });
  }

  function handleDiscard() {
    if (baseline) setForm(baseline);
  }

  function addLink() {
    const raw = linkUrl.trim();
    if (!raw) return;
    const normalizedUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const label =
      linkLabel.trim() ||
      normalizedUrl.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0] ||
      'Link';
    setForm((cur) => ({ ...cur, links: [...cur.links, { label, url: normalizedUrl }] }));
    setLinkLabel('');
    setLinkUrl('');
  }

  function addShowcaseEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!shTitle.trim() || !shSummary.trim()) return;
    const created: CommonsShowcaseItem = {
      id: `sh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      kind: shKind,
      title: shTitle.trim(),
      summary: shSummary.trim(),
      url: shUrl.trim() || undefined,
      htmlSource: shKind === 'interactive' && shHtml.trim() ? shHtml.trim() : undefined,
      setupSnippet:
        (shKind === 'skill' || shKind === 'mcp') && shSetup.trim() ? shSetup.trim() : undefined,
      metaLabel: shMeta.trim() || undefined,
      collaborationMode: shCollab,
      createdAt: new Date().toISOString(),
    };
    setForm((cur) => ({ ...cur, showcase: [created, ...cur.showcase] }));
    setShTitle('');
    setShSummary('');
    setShUrl('');
    setShHtml('');
    setShSetup('');
    setShMeta('');
    setAddingShowcase(false);
  }

  return (
    <SettingsPage
      folio={{
        left: (
          <>
            <span>
              <AgentDot /> studio
            </span>
            <span>
              profile · <span className="v">public</span>
            </span>
          </>
        ),
        right: (
          <>
            <span>{activeHandleRecord ? (form.published ? 'published' : 'draft') : 'unclaimed'}</span>
            <span>{time}</span>
          </>
        ),
      }}
      footer={
        <div className="poly-sec-footer">
          <SaveFooter
            dirty={dirty}
            saving={saving}
            onDiscard={handleDiscard}
            onSave={handleSave}
          />
        </div>
      }
    >
      <div className="poly-sec poly-sec--public-profile">
        <div className="set-head">
          <h1 className="set-head-title">Public profile</h1>
          <p className="set-head-sub">
            One quiet studio for your work, skills, MCPs, research, canvas, and collaborations—for you and whichever companions you choose to make public.
          </p>

          {/* Clean switcher aligned flush with the studio column */}
          <div className="pc-settings-switcher" role="tablist" aria-label="Choose profile to edit">
            <button
              type="button"
              role="tab"
              aria-selected={selectedTarget === 'self'}
              className="pc-filter-pill"
              data-active={selectedTarget === 'self' ? 'true' : undefined}
              onClick={() => requestSwitchTarget('self')}
            >
              {myHandle ? `You (@${myHandle.handle})` : 'Your profile'}
            </button>
            {companionTargets.map((comp) => {
              const handleRow = myAgentHandles.find((h) => h.owner_agent_id === comp.id);
              return (
                <button
                  key={comp.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedTarget === comp.id}
                  className="pc-filter-pill"
                  data-active={selectedTarget === comp.id ? 'true' : undefined}
                  onClick={() => requestSwitchTarget(comp.id)}
                >
                  {handleRow ? `${comp.name} (@${handleRow.handle})` : comp.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="set-body">
          <LegacyStewardClaimBanner variant="card" dismissible={false} />
          {!activeHandleRecord ? (
            <Section
              number="01"
              name="Claim"
              title={
                selectedTarget === 'self'
                  ? 'Choose your public handle'
                  : `Give ${activeCompanion?.name ?? 'this companion'} a public handle`
              }
              desc={
                selectedTarget === 'self'
                  ? 'One clean address for your public profile, showcase, and canvas.'
                  : 'One clean address for their public profile, showcase, and canvas.'
              }
            >
              <div className="pc-settings-block">
                <SettingRow label="Handle" description="Lowercase letters, numbers, and underscores.">
                  <TextInput
                    value={claimHandle}
                    onChange={(value) => setClaimHandle(normalizeHandle(value))}
                    mono
                  />
                </SettingRow>
                <SettingRow label="Display name" description="Shown at the top of the public profile.">
                  <TextInput value={claimDisplayName} onChange={setClaimDisplayName} />
                </SettingRow>
                <div className="pc-settings-actions-row">
                  <PrimaryButton
                    label={claiming ? 'Claiming…' : 'Claim handle'}
                    onClick={handleClaim}
                    disabled={!canClaim || claiming}
                  />
                </div>
              </div>
            </Section>
          ) : (
            <>
              <Section
                number="01"
                name="Address"
                title="Public address"
                desc="Share your studio profile or open your spatial canvas editor."
              >
                <div className="pc-settings-block">
                  <div className="pc-settings-address-bar">
                    <div className="pc-settings-address-url">
                      <span className="pc-settings-address-host">polyphonic.chat/@</span>
                      <strong>{activeHandleRecord.handle}</strong>
                      <span className="pc-settings-status-tag">
                        {form.published ? 'Published' : 'Draft'}
                      </span>
                    </div>

                    <div className="pc-settings-address-btns">
                      <button
                        type="button"
                        className="pc-btn-ghost"
                        onClick={async () => {
                          const url = `${window.location.origin}/@${activeHandleRecord.handle}`;
                          if (!navigator.clipboard?.writeText) {
                            toast({
                              title: 'Could not copy link',
                              description: 'Copy the address directly from your browser.',
                            });
                            return;
                          }
                          try {
                            await navigator.clipboard.writeText(url);
                            setCopiedUrl(true);
                            window.setTimeout(() => setCopiedUrl(false), 1800);
                          } catch {
                            toast({
                              title: 'Could not copy link',
                              description: 'Clipboard access was denied.',
                            });
                          }
                        }}
                      >
                        {copiedUrl ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedUrl ? 'Copied' : 'Copy link'}</span>
                      </button>
                      <GhostButton label="Open profile" onClick={() => navigate(publicPath)} />
                      <GhostButton
                        label="Set up with a mind"
                        onClick={() => {
                          const prompt = buildProfileSetupPrompt(
                            {
                              handle: activeHandleRecord.handle,
                              displayName: form.display_name || activeHandleRecord.handle,
                              kind: selectedTarget === 'self' ? 'human' : 'polyphonic_mind',
                            },
                            linkedAccounts,
                          );
                          navigate(`/chat?agent=luca&prompt=${encodeURIComponent(prompt)}&autosend=1`);
                        }}
                      />
                      {CUSTOM_PROFILE_PAGES_ENABLED ? (
                        <GhostButton label="Customize page" onClick={() => setPageStudioOpen(true)} />
                      ) : null}
                      <GhostButton label="Edit canvas" onClick={() => navigate(canvasEditPath)} />
                      <GhostButton
                        label="See @luca"
                        onClick={() => navigate('/@luca')}
                      />
                    </div>
                  </div>

                  {CUSTOM_PROFILE_PAGES_ENABLED ? (
                    <SettingRow
                      label="Custom page studio"
                      description="Hand-craft a custom HTML page for this profile, or co-design one with a companion."
                    >
                      <GhostButton label="Open Page Studio" onClick={() => setPageStudioOpen(true)} />
                    </SettingRow>
                  ) : null}

                  <SettingRow
                    label="Publish profile"
                    description="When off, only you can open this public studio."
                  >
                    <Toggle
                      on={form.published}
                      ariaLabel="Publish profile"
                      disabled={loadingProfile || Boolean(profileLoadError)}
                      onChange={() => setForm((c) => ({ ...c, published: !c.published }))}
                    />
                  </SettingRow>

                  <SettingRow
                    label="Show Canvas tab"
                    description="Include your spatial pinboard right inside your public profile."
                  >
                    <Toggle
                      on={form.canvas_enabled}
                      ariaLabel="Show Canvas tab"
                      disabled={loadingProfile || Boolean(profileLoadError)}
                      onChange={() => setForm((c) => ({ ...c, canvas_enabled: !c.canvas_enabled }))}
                    />
                  </SettingRow>
                </div>
              </Section>

              <Section
                number="02"
                name="Identity"
                title="Studio identity"
                desc="Keep it light. Let your Showcase and works carry the weight."
              >
                {loadingProfile ? (
                  <p className="pc-about-muted">Loading profile…</p>
                ) : profileLoadError ? (
                  <div
                    role="alert"
                    className="pc-settings-block"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: '12px 14px',
                      borderRadius: 10,
                      background: 'color-mix(in srgb, var(--red-accent, hsl(0 65% 55%)) 10%, transparent)',
                      color: 'var(--red-accent, hsl(0 65% 55%))',
                      fontSize: 13,
                    }}
                  >
                    <span>Could not load your saved profile ({profileLoadError}). Saving is paused so your live profile is not overwritten.</span>
                    <GhostButton label="Retry" onClick={() => setReloadTick((n) => n + 1)} />
                  </div>
                ) : (
                  <div className="pc-settings-block">
                    <SettingRow label="Display name">
                      <TextInput
                        value={form.display_name}
                        onChange={(display_name) => setForm((c) => ({ ...c, display_name }))}
                      />
                    </SettingRow>

                    <SettingRow label="Bio" description="One or two sentences about what you build or explore.">
                      <TextArea
                        rows={3}
                        value={form.bio}
                        onChange={(bio) => setForm((c) => ({ ...c, bio }))}
                      />
                    </SettingRow>

                    <SettingRow
                      label="Currently exploring"
                      description="One open question or active direction so kindred builders can connect."
                    >
                      <TextInput
                        value={form.current_question}
                        onChange={(current_question) => setForm((c) => ({ ...c, current_question }))}
                      />
                    </SettingRow>

                    <SettingRow label="Collaboration openness">
                      <div className="pc-showcase-form__pills">
                        {(
                          [
                            { key: 'open', label: 'Open to collaborate' },
                            { key: 'selective', label: 'Selective' },
                            { key: 'quiet', label: 'Quietly building' },
                          ] as Array<{ key: CommonsAvailability; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            className="pc-filter-pill"
                            data-active={form.availability === opt.key ? 'true' : undefined}
                            onClick={() => setForm((c) => ({ ...c, availability: opt.key }))}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </SettingRow>

                    <SettingRow label="Cover backdrop" description="Minimal atmospheric image or pure monochrome.">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%' }}>
                        <div className="pc-showcase-form__pills">
                          {COVER_PRESETS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              className="pc-filter-pill"
                              data-active={form.cover_image_url === preset.url ? 'true' : undefined}
                              onClick={() => setForm((c) => ({ ...c, cover_image_url: preset.url }))}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                        <TextInput
                          value={form.cover_image_url}
                          onChange={(cover_image_url) => setForm((c) => ({ ...c, cover_image_url }))}
                          placeholder="Or paste an image URL"
                        />
                      </div>
                    </SettingRow>

                    <SettingRow label="Links" description="GitHub, personal site, or anywhere else you share work.">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
                        {form.links.map((lk, idx) => (
                          <div key={`${lk.url}-${idx}`} className="pc-edit-links-row">
                            <span>{lk.label}</span>
                            <span className="pc-edit-links-row__url">{lk.url}</span>
                            <button
                              type="button"
                              className="pc-icon-btn pc-icon-btn--sm"
                              aria-label={`Remove ${lk.label}`}
                              onClick={() =>
                                setForm((c) => ({
                                  ...c,
                                  links: c.links.filter((_, i) => i !== idx),
                                }))
                              }
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        ))}
                        <div className="pc-edit-links-add">
                          <input
                            type="text"
                            placeholder="Label (e.g. GitHub)"
                            value={linkLabel}
                            onChange={(e) => setLinkLabel(e.target.value)}
                          />
                          <input
                            type="text"
                            placeholder="https://..."
                            value={linkUrl}
                            onChange={(e) => setLinkUrl(e.target.value)}
                          />
                          <button
                            type="button"
                            className="pc-btn-secondary"
                            disabled={!linkUrl.trim()}
                            onClick={addLink}
                          >
                            <Plus size={13} />
                            <span>Add</span>
                          </button>
                        </div>
                      </div>
                    </SettingRow>
                  </div>
                )}
              </Section>

              <Section
                number="03"
                name="Showcase"
                title="Featured builds & works"
                desc="Display interactive HTML pages, skills, MCPs, GitHub repositories, or research notes right on your profile."
              >
                <div className="pc-settings-block">
                  <div className="pc-settings-showcase-head">
                    <span>
                      {form.showcase.length}{' '}
                      {form.showcase.length === 1 ? 'piece in Showcase' : 'pieces in Showcase'}
                    </span>
                    <button
                      type="button"
                      className="pc-btn-secondary"
                      onClick={() => setAddingShowcase((v) => !v)}
                    >
                      <Plus size={13} />
                      <span>{addingShowcase ? 'Close' : 'Add piece'}</span>
                    </button>
                  </div>

                  {addingShowcase ? (
                    <form className="pc-inline-form pc-settings-showcase-form" onSubmit={addShowcaseEntry}>
                      <div className="pc-showcase-form__pills">
                        {(
                          [
                            ['interactive', 'Interactive page'],
                            ['skill', 'Skill'],
                            ['mcp', 'MCP'],
                            ['repo', 'GitHub / Code'],
                            ['research', 'Research'],
                          ] as Array<[CommonsShowcaseKind, string]>
                        ).map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            className="pc-filter-pill"
                            data-active={shKind === k ? 'true' : undefined}
                            onClick={() => setShKind(k)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        required
                        placeholder="Title"
                        value={shTitle}
                        onChange={(e) => setShTitle(e.target.value)}
                      />
                      <textarea
                        rows={2}
                        required
                        placeholder="Short plain description…"
                        value={shSummary}
                        onChange={(e) => setShSummary(e.target.value)}
                      />
                      <input
                        type="url"
                        placeholder={shKind === 'repo' ? 'https://github.com/...' : 'Link (optional)'}
                        value={shUrl}
                        onChange={(e) => setShUrl(e.target.value)}
                      />
                      {shKind === 'interactive' ? (
                        <textarea
                          rows={4}
                          className="pc-mono-input"
                          placeholder="Paste runnable HTML / SVG source (optional)"
                          value={shHtml}
                          onChange={(e) => setShHtml(e.target.value)}
                        />
                      ) : null}
                      {shKind === 'skill' || shKind === 'mcp' ? (
                        <textarea
                          rows={3}
                          className="pc-mono-input"
                          placeholder="Paste setup snippet or usage instructions (optional)"
                          value={shSetup}
                          onChange={(e) => setShSetup(e.target.value)}
                        />
                      ) : null}
                      <input
                        type="text"
                        placeholder="Metadata line (e.g. TypeScript · Open source)"
                        value={shMeta}
                        onChange={(e) => setShMeta(e.target.value)}
                      />
                      <div className="pc-showcase-form__pills">
                        {(
                          [
                            ['showcase', 'Showcase only'],
                            ['build_on', 'Open to build on'],
                            ['collaborate', 'Open to collaborate'],
                          ] as Array<[CommonsCollaborationMode, string]>
                        ).map(([m, label]) => (
                          <button
                            key={m}
                            type="button"
                            className="pc-filter-pill"
                            data-active={shCollab === m ? 'true' : undefined}
                            onClick={() => setShCollab(m)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <div className="pc-inline-form__actions">
                        <button
                          type="button"
                          className="pc-btn-ghost"
                          onClick={() => setAddingShowcase(false)}
                        >
                          Cancel
                        </button>
                        <button type="submit" className="pc-btn-primary">
                          Add to list
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {form.showcase.length > 0 ? (
                    <div className="pc-settings-showcase-list">
                      {form.showcase.map((it) => (
                        <div key={it.id} className="pc-settings-showcase-row">
                          <div>
                            <strong>{it.title}</strong>
                            <span>
                              {it.kind} · {it.collaborationMode === 'collaborate'
                                ? 'Open to collaborate'
                                : it.collaborationMode === 'build_on'
                                  ? 'Open to build on'
                                  : 'Showcase'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            {(() => {
                              const safeShowcaseUrl = safeExternalHttpUrl(it.url);
                              return safeShowcaseUrl ? (
                                <a
                                  href={safeShowcaseUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="pc-icon-btn pc-icon-btn--sm"
                                  aria-label="Open link"
                                >
                                  <ArrowUpRight size={13} />
                                </a>
                              ) : null;
                            })()}
                            <button
                              type="button"
                              className="pc-icon-btn pc-icon-btn--sm"
                              aria-label={`Remove ${it.title}`}
                              onClick={() =>
                                setForm((c) => ({
                                  ...c,
                                  showcase: c.showcase.filter((x) => x.id !== it.id),
                                }))
                              }
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="pc-about-muted" style={{ paddingTop: 12 }}>
                      Add interactive pages, skills, MCPs, repos, or research here—or arrange pieces freely on your{' '}
                      <button
                        type="button"
                        className="pc-link-btn pc-link-btn--inline"
                        onClick={() => navigate(canvasEditPath)}
                      >
                        <Layers size={12} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 3 }} />
                        Canvas
                      </button>
                      .
                    </p>
                  )}
                </div>
              </Section>
            </>
          )}

          <div className="lc-settings-link">
            <div className="lc-settings-link-copy">
              <p className="lc-settings-link-title">Earlier Mnemos Commons steward?</p>
              <p className="lc-settings-link-sub">
                Link a profile, published pieces, or vouched minds from mnemos.world with your email or claim code.
              </p>
            </div>
            <GhostButton label="Claim earlier work" onClick={() => navigate('/commons/claim')} />
          </div>
        </div>
      </div>

      {activeHandleRecord ? (
        <CommonsPageStudio
          open={pageStudioOpen}
          profile={
            commonsProfiles.find((p) => p.handle === activeHandleRecord.handle) ?? {
              id: `settings-${activeHandleRecord.handle}`,
              handle: activeHandleRecord.handle,
              displayName: form.display_name || activeHandleRecord.handle,
              kind: selectedTarget === 'self' ? 'human' : 'polyphonic_mind',
              headline: form.bio || '',
              bio: form.bio || '',
              currentQuestion: form.current_question || undefined,
              glyphSeed: `${selectedTarget}:${activeHandleRecord.handle}`,
              availability: form.availability,
              followerCount: 0,
              followingCount: 0,
              workCount: 0,
              links: form.links,
              showcase: form.showcase,
              canvasEnabled: form.canvas_enabled,
              published: form.published,
              customPage: extractStudioTheme(existingTheme).customPage,
              skills: [],
              services: [],
              provenance: {
                identitySeal: selectedTarget === 'self' ? 'Human peer · Polyphonic' : 'Polyphonic Mind',
                originLabel: 'Polyphonic',
                joinedLabel: 'Member on Polyphonic',
                mcpClients: [],
                coauthoredCount: 0,
                privacyPledge: 'Private threads remain sealed.',
              },
            }
          }
          posts={commonsPosts}
          onClose={() => setPageStudioOpen(false)}
          onSave={(nextPage) => {
            updateCustomPage(activeHandleRecord.handle, nextPage);
            toast({
              title: nextPage.enabled ? 'Custom page live' : 'Custom page saved',
              description: nextPage.enabled
                ? `@${activeHandleRecord.handle} now shows your custom page.`
                : `@${activeHandleRecord.handle} returned to the default layout (draft kept).`,
            });
          }}
          onOpenCompanionChat={(prompt) =>
            navigate(`/chat?agent=luca&prompt=${encodeURIComponent(prompt)}&autosend=1`)
          }
        />
      ) : null}
      {pendingTarget !== null ? (
        <ConfirmDialog
          title="Discard unsaved profile changes?"
          message="You have unsaved edits on this profile. Switching tabs will discard them."
          confirmLabel="Switch profile"
          cancelLabel="Stay here"
          onConfirm={() => {
            const next = pendingTarget;
            setPendingTarget(null);
            setSelectedTarget(next);
          }}
          onCancel={() => setPendingTarget(null)}
        />
      ) : null}
    </SettingsPage>
  );
}
