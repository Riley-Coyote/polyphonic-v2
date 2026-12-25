import { useEffect, useMemo, useState } from 'react';
import '@/styles/onboarding.css';
import '@/styles/import-portability.css';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bot, Brain, Check, CheckCircle2, KeyRound, MessageCircle, NotebookPen, Sparkles, Upload } from 'lucide-react';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import EchoField from '@/components/EchoField';
import ConnectOpenRouter from '@/components/ConnectOpenRouter';
import AlpinePaintingCanvas from '@/components/frontdoor/AlpinePaintingCanvas';
import MorphogenesisGlyph from '@/components/biology/MorphogenesisGlyph';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { isAnonymousUser } from '@/lib/accessTier';
import { useThreadStore } from '@/stores/threadStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useSidebarStore } from '@/stores/sidebarStore';
import { useInterfaceModeStore } from '@/stores/interfaceModeStore';
import { useLucaGuideStore } from '@/stores/lucaGuideStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { getChatModelLabel } from '@/lib/chatRuntime';
import { markOnboarded } from '@/lib/firstRun';
import { useQuery } from '@tanstack/react-query';
import { fetchBillingSummary } from '@/lib/billingAccount';
import { stashChatHandoff } from '@/lib/guestChat';
import '@/styles/shell-frontdoor.css';
import {
  buildOnboardingHandoffPrompt,
  type OnboardingExpectation,
  type OnboardingIntent,
  type OnboardingPreferences,
  type TechnicalComfort,
} from '@/lib/interfaceMode';

type Step = 'intent' | 'comfort' | 'expectations' | 'connect' | 'handoff';

const STARTER_MODELS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'anthropic/claude-opus-5.5', label: 'Claude Opus 5.5' },
  { id: 'openai/gpt-6.3-astra', label: 'GPT-6.3 Astra' },
  { id: 'google/gemini-4-neon', label: 'Gemini 4 Neon' },
  { id: 'x-ai/grok-4.7', label: 'Grok 4.7' },
];

const STARTER_COMPANIONS: ReadonlyArray<{ id: 'luca' | 'anima'; label: string }> = [
  { id: 'luca', label: 'Luca' },
  { id: 'anima', label: 'Anima' },
];

const INTENTS: Array<{
  id: OnboardingIntent;
  title: string;
  body: string;
  icon: typeof Sparkles;
}> = [
  {
    id: 'chat_models',
    title: 'Chat with frontier models',
    body: 'Start right away with Claude, GPT, Gemini, Grok, and more — no companion setup needed.',
    icon: MessageCircle,
  },
  {
    id: 'talk_residents',
    title: 'Talk with Luca or Anima',
    body: 'Open straight into Polyphonic’s built-in companions, with lasting memory already awake.',
    icon: Bot,
  },
  {
    id: 'create_new',
    title: 'Create someone new',
    body: 'Luca will help shape a full agent: identity, voice, memory stance, boundaries, and relationship to you.',
    icon: Sparkles,
  },
  {
    id: 'bring_existing',
    title: 'Bring someone with you',
    body: 'For companions you have known elsewhere. Luca will preserve continuity before anything becomes live memory.',
    icon: Upload,
  },
  {
    id: 'explore_first',
    title: 'Look around first',
    body: 'Start quietly. The Polyphonic Guide will explain the notebook, memory, and agents without opening a Luca thread yet.',
    icon: MessageCircle,
  },
];

const COMFORT: Array<{
  id: TechnicalComfort;
  title: string;
  body: string;
}> = [
  {
    id: 'low',
    title: 'Keep it simple',
    body: 'A clean chat-first interface. Luca handles the machinery and reveals controls only when they matter.',
  },
  {
    id: 'medium',
    title: 'Guide me through it',
    body: 'The app keeps the four core surfaces close: Chat, Notebook, Memory, and Agents.',
  },
  {
    id: 'high',
    title: 'Show the full studio',
    body: 'The complete Polyphonic interface, including Memory, Profile, diagnostics, and deeper controls.',
  },
];

const EXPECTATIONS: Array<{
  id: OnboardingExpectation;
  title: string;
  body: string;
}> = [
  { id: 'companion', title: 'A companion', body: 'A steady presence to talk with and return to.' },
  { id: 'creative', title: 'A creative partner', body: 'Images, writing, pages, experiments, and artifacts in one notebook.' },
  { id: 'memory', title: 'Deep memory', body: 'A mind that learns you through chosen data, profile, and conversation.' },
  { id: 'migration', title: 'Continuity import', body: 'A careful path for bringing an existing companion into Polyphonic.' },
  { id: 'technical', title: 'A technical workspace', body: 'The full studio with diagnostics, substrate views, and fine controls.' },
];

const DESKTOP_INTENTS: Array<{
  id: OnboardingIntent;
  title: string;
  body: string;
}> = [
  {
    id: 'chat_models',
    title: 'Chat with frontier models',
    body: 'Talk right away with Claude, GPT, Gemini, Grok, and more — no setup needed.',
  },
  {
    id: 'talk_residents',
    title: 'Talk with Luca or Anima',
    body: 'Start with Polyphonic’s built-in minds, with lasting memory already awake.',
  },
  {
    id: 'create_new',
    title: 'Create a custom companion',
    body: 'Shape your own mind with Luca — voice, boundaries, and how they remember.',
  },
  {
    id: 'bring_existing',
    title: 'Bring someone with you',
    body: 'Bring a companion you know elsewhere and preserve their continuity.',
  },
  {
    id: 'explore_first',
    title: 'Look around first',
    body: 'Explore quietly with the Polyphonic Guide before connecting a model account.',
  },
];

const DESKTOP_COMFORT: Array<{
  id: TechnicalComfort;
  title: string;
  body: string;
}> = [
  {
    id: 'low',
    title: 'Keep it simple',
    body: 'A quiet conversation-first room. Controls stay tucked away until you ask for them.',
  },
  {
    id: 'medium',
    title: 'Guide me through it',
    body: 'Keeps the four core spaces close at hand: Chat, Notebook, Memory, and Agents.',
  },
  {
    id: 'high',
    title: 'Show the full studio',
    body: 'Opens the complete interface, including Memory, Profile, diagnostics, and deeper controls.',
  },
];

const DESKTOP_EXPECTATIONS: Array<{
  id: OnboardingExpectation;
  title: string;
  body: string;
}> = [
  { id: 'companion', title: 'A companion', body: 'A steady presence to talk with and return to over time.' },
  { id: 'creative', title: 'A creative partner', body: 'Writing, pages, images, and quiet experiments in one notebook.' },
  { id: 'memory', title: 'Deep memory', body: 'A mind that learns who you are through chosen data, profile, and conversation.' },
  { id: 'migration', title: 'Continuity import', body: 'A careful path for bringing an existing companion into Polyphonic.' },
  { id: 'technical', title: 'A technical workspace', body: 'The full studio with diagnostics, memory views and fine controls.' },
];

const STAGE_CAPTIONS: Record<Step, string> = {
  intent: 'Origin',
  comfort: 'Depth',
  expectations: 'What takes root',
  connect: 'Threshold',
  handoff: 'Ready to wake',
};

function handleRadioKeyDown<T extends string>(
  e: React.KeyboardEvent<HTMLButtonElement>,
  items: ReadonlyArray<{ id: T }>,
  currentIndex: number,
  onSelect: (id: T) => void,
) {
  let nextIndex: number | null = null;
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
    nextIndex = (currentIndex + 1) % items.length;
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
    nextIndex = (currentIndex - 1 + items.length) % items.length;
  } else if (e.key === 'Home') {
    nextIndex = 0;
  } else if (e.key === 'End') {
    nextIndex = items.length - 1;
  }
  if (nextIndex === null) return;
  e.preventDefault();
  onSelect(items[nextIndex].id);
  const group = e.currentTarget.closest('[role="radiogroup"]');
  const buttons = group?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
  buttons?.[nextIndex]?.focus();
}

function nextStep(step: Step): Step {
  if (step === 'intent') return 'comfort';
  if (step === 'comfort') return 'expectations';
  if (step === 'expectations') return 'handoff';
  if (step === 'connect') return 'handoff';
  return 'handoff';
}

function previousStep(step: Step, requiresOpenRouter: boolean, isDirectIntent: boolean): Step {
  if (isDirectIntent) {
    if (step === 'handoff') return requiresOpenRouter ? 'connect' : 'intent';
    return 'intent';
  }
  if (step === 'handoff') return requiresOpenRouter ? 'connect' : 'expectations';
  if (step === 'connect') return 'expectations';
  if (step === 'expectations') return 'comfort';
  return 'intent';
}

function stepIndex(step: Step): number {
  return step === 'intent' ? 1 : step === 'comfort' ? 2 : step === 'expectations' ? 3 : step === 'connect' ? 4 : 5;
}

function needsOpenRouter(intent: OnboardingIntent): boolean {
  return intent === 'chat_models' || intent === 'talk_residents' || intent === 'create_new' || intent === 'bring_existing';
}

function isFastDirectIntent(intent: OnboardingIntent): boolean {
  return intent === 'chat_models' || intent === 'talk_residents';
}

export default function Onboarding() {
  useDocumentTitle('Welcome');
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const createThread = useThreadStore((s) => s.createThread);
  const setLastChatTarget = useSettingsStore((s) => s.setLastChatTarget);
  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const setSidebarVisible = useSidebarStore((s) => s.setVisible);
  const applyOnboardingPreferences = useInterfaceModeStore((s) => s.applyOnboardingPreferences);
  const setGuideOpen = useLucaGuideStore((s) => s.setOpen);
  const isDesktopShell = useShellVersionStore((s) => s.version === 'desktop');
  const [step, setStep] = useState<Step>('intent');
  const [intent, setIntent] = useState<OnboardingIntent>('chat_models');
  const [startingModel, setStartingModel] = useState<string>(STARTER_MODELS[0].id);
  const [startingCompanion, setStartingCompanion] = useState<'luca' | 'anima'>('luca');
  const [comfort, setComfort] = useState<TechnicalComfort>('medium');
  const [expectations, setExpectations] = useState<OnboardingExpectation[]>(['companion', 'memory']);
  const [keyPreview, setKeyPreview] = useState<string | null>(null);
  const [checkingKey, setCheckingKey] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requiresOpenRouter = needsOpenRouter(intent);
  const fastDirectIntent = isFastDirectIntent(intent);
  const openRouterConnected = !!keyPreview;
  const requiresConnectStep = requiresOpenRouter && !openRouterConnected;
  const totalSteps = fastDirectIntent ? (requiresConnectStep ? 2 : 1) : (requiresConnectStep ? 5 : 4);
  const preferences: OnboardingPreferences = useMemo(
    () => ({
      intent,
      comfort,
      expectations,
      ...(intent === 'chat_models' ? { startingModel } : {}),
      ...(intent === 'talk_residents' ? { startingCompanion } : {}),
    }),
    [intent, comfort, expectations, startingModel, startingCompanion],
  );
  const previewMode = useMemo(() => (
    comfort === 'high' || expectations.includes('technical')
      ? 'Studio'
      : comfort === 'low'
        ? 'Companion'
        : 'Guided'
  ), [comfort, expectations]);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) {
      setCheckingKey(false);
      setKeyPreview(null);
      return;
    }
    let canceled = false;
    setCheckingKey(true);
    Promise.resolve(
      supabase
        .from('user_api_keys')
        .select('key_preview')
        .maybeSingle()
    )
      .then(({ data, error }) => {
        if (canceled) return;
        setKeyPreview(error ? null : data?.key_preview ?? null);
      })
      .finally(() => {
        if (!canceled) setCheckingKey(false);
      });
    return () => { canceled = true; };
  }, [userId]);

  const toggleExpectation = (id: OnboardingExpectation) => {
    setExpectations((current) => {
      if (current.includes(id)) {
        const next = current.filter((item) => item !== id);
        return next.length ? next : current;
      }
      return [...current, id];
    });
  };

  const goBack = () => {
    setError(null);
    setStep(previousStep(step, requiresConnectStep, fastDirectIntent));
  };

  const goForward = () => {
    setError(null);
    if (step === 'intent' && fastDirectIntent) {
      if (requiresConnectStep) {
        setStep('connect');
      } else {
        void continueToChat();
      }
      return;
    }
    if (step === 'connect' && fastDirectIntent) {
      void continueToChat();
      return;
    }
    if (step === 'expectations') {
      setStep(requiresConnectStep ? 'connect' : 'handoff');
      return;
    }
    setStep(nextStep(step));
  };

  const { data: freeSummary } = useQuery({
    queryKey: ['billing-summary', user?.id],
    queryFn: fetchBillingSummary,
    enabled: Boolean(user) && !isAnonymousUser(user),
    staleTime: 60_000,
    retry: false,
  });

  const continueToChat = async () => {
    if (!user) return;
    if (requiresOpenRouter && !openRouterConnected) {
      setError(
        intent === 'chat_models'
          ? 'Connect OpenRouter before starting a direct model chat.'
          : 'Connect OpenRouter before Luca starts an agent or companion-import conversation.',
      );
      setStep('connect');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const mode = applyOnboardingPreferences(preferences);
      setSidebarVisible(mode === 'studio');
      if (intent === 'chat_models') {
        await updateSetting('default_model', startingModel);
        await setLastChatTarget({ kind: 'model', id: startingModel });
        const threadId = await createThread(user.id, 'luca', null, {
          runtimeMode: 'classic',
          selectedModel: startingModel,
        });
        await markOnboarded(user.id, undefined, { interfaceMode: mode, preferences });
        navigate(`/chat/${threadId}`, { replace: true });
        return;
      }
      if (intent === 'talk_residents') {
        await setLastChatTarget({ kind: 'agent', id: startingCompanion });
        const threadId = await createThread(user.id, startingCompanion, null, { runtimeMode: 'agent' });
        await markOnboarded(user.id, undefined, { interfaceMode: mode, preferences });
        navigate(`/chat/${threadId}`, { replace: true });
        return;
      }
      await setLastChatTarget({ kind: 'agent', id: 'luca' });
      const threadId = await createThread(user.id, 'luca', null, { runtimeMode: 'agent' });
      stashChatHandoff(buildOnboardingHandoffPrompt(preferences), { hidden: true });
      await markOnboarded(user.id, undefined, { interfaceMode: mode, preferences });
      navigate(`/chat/${threadId}`, { replace: true });
    } catch (err) {
      console.error('[Onboarding] chat handoff failed', err);
      setError(err instanceof Error ? err.message : 'Could not open your first conversation.');
      setLoading(false);
    }
  };

  const continueToGuide = async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const mode = applyOnboardingPreferences(preferences);
      setSidebarVisible(mode === 'studio');
      await markOnboarded(user.id, undefined, { interfaceMode: mode, preferences });
      setGuideOpen(true);
      navigate('/chat?guide=1', { replace: true });
    } catch (err) {
      console.error('[Onboarding] guide handoff failed', err);
      setError(err instanceof Error ? err.message : 'Could not open the Polyphonic Guide.');
      setLoading(false);
    }
  };

  const continueToFreeCredits = async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const mode = applyOnboardingPreferences(preferences);
      setSidebarVisible(mode === 'studio');
      await markOnboarded(user.id, undefined, { interfaceMode: mode, preferences });
      navigate('/chat/credits', { replace: true });
    } catch (err) {
      console.error('[Onboarding] free credit handoff failed', err);
      setError(err instanceof Error ? err.message : 'Could not open free chat.');
      setLoading(false);
    }
  };

  const skipOnboarding = async () => {
    if (!user) {
      navigate('/chat?guide=1', { replace: true });
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (openRouterConnected) {
        await updateSetting('default_model', startingModel);
        await setLastChatTarget({ kind: 'model', id: startingModel });
        await markOnboarded(user.id, undefined, {
          interfaceMode: 'guided',
          preferences: {
            intent: 'chat_models',
            comfort: 'medium',
            expectations: ['companion'],
            startingModel,
          },
        });
        navigate('/chat', { replace: true });
        return;
      }
      await markOnboarded(user.id, undefined, {
        interfaceMode: 'guided',
        preferences: { intent: 'explore_first', comfort: 'medium', expectations: ['companion'] },
      });
      setGuideOpen(true);
      navigate('/chat?guide=1', { replace: true });
    } catch (err) {
      console.error('[Onboarding] skip failed', err);
      setError(err instanceof Error ? err.message : 'Could not save onboarding state.');
      setLoading(false);
    }
  };

  const startingModelLabel = getChatModelLabel(startingModel);
  const startingCompanionLabel = startingCompanion === 'anima' ? 'Anima' : 'Luca';
  const freeCreditsReady = Boolean(freeSummary?.credit_chat_available && (freeSummary?.total_balance ?? 0) > 0);
  const openGuideFromConnect = () => {
    if (!user) {
      navigate('/chat?guide=1', { replace: true });
      return;
    }
    void continueToGuide();
  };

  if (isDesktopShell) {
    const desktopTotalSteps = fastDirectIntent
      ? (requiresConnectStep ? 2 : 1)
      : (requiresConnectStep ? 5 : 4);
    const desktopStepNumber = fastDirectIntent
      ? (step === 'intent' ? 1 : 2)
      : step === 'intent'
        ? 1
        : step === 'comfort'
          ? 2
          : step === 'expectations'
            ? 3
            : step === 'connect'
              ? 4
              : requiresConnectStep
                ? 5
                : 4;
    const desktopSegments = Array.from({ length: desktopTotalSteps }, (_, i) => i + 1);
    const selectedIntent = DESKTOP_INTENTS.find((item) => item.id === intent) ?? DESKTOP_INTENTS[0];
    const selectedComfort = DESKTOP_COMFORT.find((item) => item.id === comfort) ?? DESKTOP_COMFORT[1];
    const selectedRoots = DESKTOP_EXPECTATIONS.filter((item) => expectations.includes(item.id)).map(
      (item) => item.title,
    );
    const paintingState =
      step === 'connect' ? 'auth' : step === 'handoff' ? 'focus' : 'idle';

    return (
      <div className="poly-ob" data-onboarding-step={step}>
        <a href="#main-content" className="poly-skip-link">
          Skip to main content
        </a>
        <AlpinePaintingCanvas state={paintingState} intensity="subtle" />

        <header className="poly-ob-header">
          <span className="poly-ob-wordmark">POLYPHONIC</span>
          <div className="poly-ob-progress" aria-hidden="true">
            {desktopSegments.map((seg) => {
              const segState =
                seg < desktopStepNumber
                  ? 'complete'
                  : seg === desktopStepNumber
                  ? step === 'connect'
                    ? 'partial'
                    : 'complete'
                  : 'upcoming';
              return (
                <span
                  key={seg}
                  className="poly-ob-progress__seg"
                  data-state={segState}
                />
              );
            })}
          </div>
          <span className="poly-ob-step-count">
            {desktopTotalSteps === 1 ? 'Ready' : `Step ${desktopStepNumber} of ${desktopTotalSteps}`}
          </span>
        </header>

        <main id="main-content" tabIndex={-1} className="poly-ob-main" aria-labelledby="onboarding-title">
          <section
            className="poly-ob-shell"
            aria-label={`Onboarding step ${desktopStepNumber} of ${desktopTotalSteps}`}
          >
            <div className="poly-ob-specimen">
              <MorphogenesisGlyph
                stage={step}
                intent={intent}
                comfort={comfort}
                branchCount={expectations.length}
                size={68}
                className="poly-ob-glyph"
              />
              <p className="poly-ob-caption">{STAGE_CAPTIONS[step]}</p>
            </div>

            <div key={step} className="poly-ob-stage">
              {step === 'intent' && (
                <>
                  <div className="poly-ob-head">
                    <h1 id="onboarding-title" className="poly-ob-title">
                      How would you like to begin?
                    </h1>
                    <p className="poly-ob-subtitle">
                      Talk directly to any frontier model by name, step in with Luca or Anima, or shape your own companion whenever you are ready.
                    </p>
                  </div>
                  <div
                    className="poly-ob-list"
                    role="radiogroup"
                    aria-labelledby="onboarding-title"
                  >
                    {DESKTOP_INTENTS.map((item, idx) => {
                      const selected = intent === item.id;
                      return (
                        <div key={item.id} className="poly-ob-option-wrap" data-selected={selected ? 'true' : undefined}>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            tabIndex={selected ? 0 : -1}
                            data-selected={selected ? 'true' : undefined}
                            className="poly-ob-option poly-ob-option--compact"
                            onClick={() => setIntent(item.id)}
                            onKeyDown={(e) => handleRadioKeyDown(e, DESKTOP_INTENTS, idx, (id) => setIntent(id as OnboardingIntent))}
                          >
                            <span className="poly-ob-option__copy">
                              <span className="poly-ob-option__title">{item.title}</span>
                              <span className="poly-ob-option__body">{item.body}</span>
                            </span>
                            <span className="poly-ob-indicator" aria-hidden="true">
                              <span className="poly-ob-indicator__dot" />
                            </span>
                          </button>
                          {selected && item.id === 'chat_models' && (
                            <div className="poly-ob-chips" role="group" aria-label="Choose a starting model">
                              {STARTER_MODELS.map((model) => (
                                <button
                                  key={model.id}
                                  type="button"
                                  className="poly-ob-chip"
                                  data-selected={startingModel === model.id ? 'true' : undefined}
                                  aria-pressed={startingModel === model.id}
                                  onClick={() => setStartingModel(model.id)}
                                >
                                  {model.label}
                                </button>
                              ))}
                            </div>
                          )}
                          {selected && item.id === 'talk_residents' && (
                            <div className="poly-ob-chips" role="group" aria-label="Choose Luca or Anima">
                              {STARTER_COMPANIONS.map((companion) => (
                                <button
                                  key={companion.id}
                                  type="button"
                                  className="poly-ob-chip"
                                  data-selected={startingCompanion === companion.id ? 'true' : undefined}
                                  aria-pressed={startingCompanion === companion.id}
                                  onClick={() => setStartingCompanion(companion.id)}
                                >
                                  {companion.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {step === 'comfort' && (
                <>
                  <div className="poly-ob-head">
                    <h1 id="onboarding-title" className="poly-ob-title">
                      How much interface do you want?
                    </h1>
                    <p className="poly-ob-subtitle">
                      You can change depth anytime. Every mind keeps the same continuity underneath.
                    </p>
                  </div>
                  <div
                    className="poly-ob-list"
                    role="radiogroup"
                    aria-labelledby="onboarding-title"
                  >
                    {DESKTOP_COMFORT.map((item, idx) => {
                      const selected = comfort === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          tabIndex={selected ? 0 : -1}
                          data-selected={selected ? 'true' : undefined}
                          className="poly-ob-option"
                          onClick={() => setComfort(item.id)}
                          onKeyDown={(e) => handleRadioKeyDown(e, DESKTOP_COMFORT, idx, (id) => setComfort(id as TechnicalComfort))}
                        >
                          <span className="poly-ob-option__copy">
                            <span className="poly-ob-option__title">{item.title}</span>
                            <span className="poly-ob-option__body">{item.body}</span>
                          </span>
                          <span className="poly-ob-indicator" aria-hidden="true">
                            <span className="poly-ob-indicator__dot" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {step === 'expectations' && (
                <>
                  <div className="poly-ob-head">
                    <h1 id="onboarding-title" className="poly-ob-title">
                      What should take root first?
                    </h1>
                    <p className="poly-ob-subtitle">
                      Select everything that applies. Each shapes how Luca opens your space.
                    </p>
                  </div>
                  <div
                    className="poly-ob-list"
                    role="group"
                    aria-labelledby="onboarding-title"
                  >
                    {DESKTOP_EXPECTATIONS.map((item) => {
                      const selected = expectations.includes(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="checkbox"
                          aria-checked={selected}
                          data-selected={selected ? 'true' : undefined}
                          className="poly-ob-option poly-ob-option--compact"
                          onClick={() => toggleExpectation(item.id)}
                        >
                          <span className="poly-ob-option__copy">
                            <span className="poly-ob-option__title">{item.title}</span>
                            <span className="poly-ob-option__body">{item.body}</span>
                          </span>
                          <span className="poly-ob-indicator" aria-hidden="true">
                            {selected && <Check size={11} strokeWidth={2.6} />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {step === 'connect' && (
                <>
                  <div className="poly-ob-head">
                    <h1 id="onboarding-title" className="poly-ob-title">
                      {intent === 'chat_models'
                        ? `Connect OpenRouter to start with ${startingModelLabel}.`
                        : intent === 'talk_residents'
                        ? `Connect OpenRouter to talk with ${startingCompanionLabel}.`
                        : 'Connect OpenRouter before Luca begins.'}
                    </h1>
                    <p className="poly-ob-subtitle">
                      Your conversations run through your own OpenRouter account, keeping every frontier model under your control.
                    </p>
                  </div>
                  <div className="poly-ob-connect-card">
                    {checkingKey ? (
                      <div className="poly-ob-key-status" role="status">
                        Checking model account…
                      </div>
                    ) : openRouterConnected ? (
                      <div className="poly-ob-key-status poly-ob-key-status--connected" role="status">
                        <CheckCircle2 size={15} strokeWidth={1.8} aria-hidden="true" />
                        <span>OpenRouter connected · {keyPreview}</span>
                      </div>
                    ) : (
                      <ConnectOpenRouter
                        label="Connect OpenRouter"
                        onConnected={(preview) => {
                          setKeyPreview(preview || 'connected');
                          setError(null);
                        }}
                      />
                    )}
                    <p className="poly-ob-connect-note">
                      Sign in or create an OpenRouter account in a popup without leaving Polyphonic.
                    </p>
                  </div>
                </>
              )}

              {step === 'handoff' && (
                <>
                  <div className="poly-ob-head">
                    <h1 id="onboarding-title" className="poly-ob-title">
                      {previewMode} mode is ready
                    </h1>
                    <p className="poly-ob-subtitle">
                      {requiresOpenRouter
                        ? 'Your first thread carries these choices straight to Luca, so they can begin beside you from the first turn.'
                        : 'Start exploring without a model account. The Guide can introduce each space until you are ready to connect OpenRouter.'}
                    </p>
                  </div>
                  <dl className="poly-ob-summary">
                    <div className="poly-ob-summary__row">
                      <dt className="poly-ob-summary__key">Starting path</dt>
                      <dd className="poly-ob-summary__val">{selectedIntent.title}</dd>
                    </div>
                    <div className="poly-ob-summary__row">
                      <dt className="poly-ob-summary__key">Pace</dt>
                      <dd className="poly-ob-summary__val">
                        {previewMode} · {selectedComfort.title}
                      </dd>
                    </div>
                    <div className="poly-ob-summary__row">
                      <dt className="poly-ob-summary__key">Taking root</dt>
                      <dd className="poly-ob-summary__val">{selectedRoots.join(' · ')}</dd>
                    </div>
                    <div className="poly-ob-summary__row">
                      <dt className="poly-ob-summary__key">Opening with</dt>
                      <dd className="poly-ob-summary__val">
                        {requiresOpenRouter
                          ? openRouterConnected
                            ? `Luca · ${keyPreview}`
                            : 'Luca'
                          : 'Polyphonic Guide'}
                      </dd>
                    </div>
                  </dl>
                </>
              )}
            </div>

            {error && (
              <p className="poly-ob-error" role="alert">
                {error}
              </p>
            )}

            <div className="poly-ob-actions">
              <div className="poly-ob-actions__left">
                {step !== 'intent' ? (
                  <button
                    type="button"
                    className="poly-ob-ghost"
                    onClick={goBack}
                    disabled={loading}
                  >
                    <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
                    <span>Back</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="poly-ob-ghost"
                    onClick={skipOnboarding}
                    disabled={loading}
                  >
                    {openRouterConnected ? 'Skip straight to chat' : 'Skip'}
                  </button>
                )}
              </div>

              <div className="poly-ob-actions__right">
                {step === 'connect' && !openRouterConnected && freeCreditsReady && (
                  <button
                    type="button"
                    className="poly-ob-guide-link"
                    onClick={() => void continueToFreeCredits()}
                    disabled={loading}
                  >
                    Start free with {freeSummary?.total_balance} credits
                  </button>
                )}
                {step === 'connect' && (
                  <button
                    type="button"
                    className="poly-ob-guide-link"
                    onClick={openGuideFromConnect}
                    disabled={loading}
                  >
                    Or look around with Guide
                  </button>
                )}
                {step !== 'handoff' ? (
                  <button
                    type="button"
                    className="poly-ob-cta"
                    onClick={goForward}
                    disabled={loading || (step === 'connect' && !openRouterConnected)}
                  >
                    <span>
                      {loading
                        ? 'Opening chat…'
                        : (step === 'intent' && fastDirectIntent && !requiresConnectStep) || (step === 'connect' && fastDirectIntent)
                        ? intent === 'chat_models'
                          ? `Chat with ${startingModelLabel}`
                          : `Talk with ${startingCompanionLabel}`
                        : 'Continue'}
                    </span>
                    <ArrowRight size={14} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="poly-ob-cta"
                    onClick={requiresOpenRouter ? continueToChat : continueToGuide}
                    disabled={loading}
                  >
                    <span>
                      {loading
                        ? requiresOpenRouter
                          ? 'Opening Luca…'
                          : 'Opening Guide…'
                        : requiresOpenRouter
                        ? 'Begin with Luca'
                        : 'Explore Polyphonic'}
                    </span>
                    <ArrowRight size={14} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="onb-shell onb-shell-v2">
      <a href="#main-content" className="poly-skip-link">
        Skip to main content
      </a>
      <div className="onb-field" aria-hidden="true">
        <EchoField size={220} particleCount={9000} state={step === 'handoff' ? 'thinking' : 'idle'} />
      </div>

      <main id="main-content" tabIndex={-1} className="onb-vessel" aria-labelledby="onboarding-title">
        <div className="onb-dialogue">
          <div className="onb-speaker">{requiresOpenRouter ? 'luca' : 'polyphonic guide'}</div>
          <h1 id="onboarding-title">Let us make the app fit the kind of entity you want to build.</h1>
          <p>
            Polyphonic can stay almost invisible, or it can open into the full studio.
            Either way, the center is the same: a digital entity with a notebook,
            a memory substrate, a mind you can inspect, and a relationship that
            deepens from what you choose to share.
          </p>
        </div>

        <section className="onb-card" aria-label={`Onboarding step ${Math.min(stepIndex(step), totalSteps)} of ${totalSteps}`}>
          <div className="onb-step-eye">
            <span>0{Math.min(stepIndex(step), totalSteps)}</span>
            <span>{step === 'intent' ? 'begin' : step === 'comfort' ? 'interface' : step === 'expectations' ? 'orientation' : step === 'connect' ? 'model account' : 'handoff'}</span>
          </div>

          {step === 'intent' && (
            <>
              <h2>What are we doing first?</h2>
              <div className="onb-option-grid" role="radiogroup" aria-label="What are we doing first?">
                {INTENTS.map(({ id, title, body, icon: Icon }, idx) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={intent === id}
                    tabIndex={intent === id ? 0 : -1}
                    className="onb-choice"
                    data-active={intent === id ? 'true' : undefined}
                    onClick={() => setIntent(id)}
                    onKeyDown={(e) => handleRadioKeyDown(e, INTENTS, idx, (next) => setIntent(next as OnboardingIntent))}
                  >
                    <Icon size={18} strokeWidth={1.6} aria-hidden="true" />
                    <span>{title}</span>
                    <small>{body}</small>
                  </button>
                ))}
              </div>
              {intent === 'chat_models' && (
                <div className="onb-starter-chips" role="group" aria-label="Choose a starting model">
                  {STARTER_MODELS.map((model) => (
                    <button
                      key={model.id}
                      type="button"
                      className="onb-starter-chip"
                      data-selected={startingModel === model.id ? 'true' : undefined}
                      aria-pressed={startingModel === model.id}
                      onClick={() => setStartingModel(model.id)}
                    >
                      {model.label}
                    </button>
                  ))}
                </div>
              )}
              {intent === 'talk_residents' && (
                <div className="onb-starter-chips" role="group" aria-label="Choose Luca or Anima">
                  {STARTER_COMPANIONS.map((companion) => (
                    <button
                      key={companion.id}
                      type="button"
                      className="onb-starter-chip"
                      data-selected={startingCompanion === companion.id ? 'true' : undefined}
                      aria-pressed={startingCompanion === companion.id}
                      onClick={() => setStartingCompanion(companion.id)}
                    >
                      {companion.label}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {step === 'comfort' && (
            <>
              <h2>How much interface do you want at first?</h2>
              <div className="onb-option-list" role="radiogroup" aria-label="How much interface do you want at first?">
                {COMFORT.map(({ id, title, body }, idx) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={comfort === id}
                    tabIndex={comfort === id ? 0 : -1}
                    className="onb-choice onb-choice-row"
                    data-active={comfort === id ? 'true' : undefined}
                    onClick={() => setComfort(id)}
                    onKeyDown={(e) => handleRadioKeyDown(e, COMFORT, idx, (next) => setComfort(next as TechnicalComfort))}
                  >
                    <span>{title}</span>
                    <small>{body}</small>
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 'expectations' && (
            <>
              <h2>What should Luca pay attention to?</h2>
              <div className="onb-option-grid onb-option-grid-compact">
                {EXPECTATIONS.map(({ id, title, body }) => (
                  <button
                    key={id}
                    type="button"
                    role="checkbox"
                    aria-checked={expectations.includes(id)}
                    className="onb-choice"
                    data-active={expectations.includes(id) ? 'true' : undefined}
                    onClick={() => toggleExpectation(id)}
                  >
                    <span>{title}</span>
                    <small>{body}</small>
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 'handoff' && (
            <div className="onb-handoff">
              <div>
                <h2>{previewMode} mode, with {requiresOpenRouter ? 'Luca' : 'the Polyphonic Guide'}.</h2>
                <p>
                  {requiresOpenRouter
                    ? 'I will open the first thread with a structured handoff, so Luca begins with the right intent instead of asking you to navigate the app alone.'
                    : 'You can look around without connecting a model account. The Guide can answer questions about the app, point to surfaces, and help you decide when you are ready to connect OpenRouter for Luca.'}
                </p>
              </div>
              <div className="onb-preview-strip" aria-label="Core Polyphonic surfaces">
                <PreviewTile icon={<MessageCircle size={17} />} title="Chat" body={requiresOpenRouter ? 'Talk naturally. Luca does the setup work beside you.' : 'Ask the Guide how Polyphonic works before starting a real agent thread.'} />
                <PreviewTile icon={<NotebookPen size={17} />} title="Notebook" body="Journal, thoughts, dreams, and creative work in one feed." />
                <PreviewTile icon={<Brain size={17} />} title="Memory" body="The living substrate — watch the relationship deepen." />
                <PreviewTile icon={<Bot size={17} />} title="Agents" body="Shape Luca's voice or bring an entity of your own." />
              </div>
            </div>
          )}

          {step === 'connect' && (
            <div className="onb-connect">
              <div className="onb-connect-head">
                <KeyRound size={18} strokeWidth={1.7} />
                <div>
                  <h2>
                    {intent === 'chat_models'
                      ? `Connect OpenRouter to start with ${startingModelLabel}.`
                      : intent === 'talk_residents'
                        ? `Connect OpenRouter to talk with ${startingCompanionLabel}.`
                        : 'Connect OpenRouter before Luca begins.'}
                  </h2>
                  <p>
                    Your agent conversations run through your own OpenRouter account.
                    This keeps model access under your control and lets Luca use the full Polyphonic substrate.
                  </p>
                </div>
              </div>

              {checkingKey ? (
                <div className="onb-key-status">checking model account…</div>
              ) : openRouterConnected ? (
                <div className="onb-key-status connected">
                  <CheckCircle2 size={16} strokeWidth={1.8} />
                  <span>OpenRouter connected · {keyPreview}</span>
                </div>
              ) : (
                <ConnectOpenRouter
                  label="Connect OpenRouter"
                  onConnected={(preview) => {
                    setKeyPreview(preview || 'connected');
                    setError(null);
                  }}
                />
              )}

              <p className="onb-connect-note">
                The popup lets you sign in or create an OpenRouter account without leaving Polyphonic.
                If you only want to explore first, go back and choose “Look around first.”
              </p>

              <div className="onb-connect-alts">
                {!openRouterConnected && freeCreditsReady && (
                  <button
                    type="button"
                    className="onb-link"
                    onClick={() => void continueToFreeCredits()}
                    disabled={loading}
                  >
                    Start free with {freeSummary?.total_balance} credits
                  </button>
                )}
                <button
                  type="button"
                  className="onb-link"
                  onClick={openGuideFromConnect}
                  disabled={loading}
                >
                  Or look around with Guide
                </button>
              </div>
            </div>
          )}

          {error && <div className="onb-error" role="alert">{error}</div>}

          <div className="onb-nav">
            <div className="onb-nav-secondary">
              {step !== 'intent' && (
                <button
                  type="button"
                  className="onb-back"
                  onClick={goBack}
                  disabled={loading}
                >
                  <ArrowLeft size={14} strokeWidth={1.8} />
                  back
                </button>
              )}
              <button
                type="button"
                className="onb-link"
                onClick={skipOnboarding}
                disabled={loading}
              >
                skip
              </button>
            </div>
            {step !== 'handoff' ? (
              <button
                type="button"
                className="onb-primary"
                onClick={goForward}
                disabled={loading || (step === 'connect' && !openRouterConnected)}
              >
                continue
                <ArrowRight size={15} strokeWidth={1.8} />
              </button>
            ) : (
              <button type="button" className="onb-primary" onClick={requiresOpenRouter ? continueToChat : continueToGuide} disabled={loading}>
                {loading ? (requiresOpenRouter ? 'opening Luca…' : 'opening Guide…') : (requiresOpenRouter ? 'open Luca' : 'look around with Guide')}
                <ArrowRight size={15} strokeWidth={1.8} />
              </button>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

function PreviewTile({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="onb-preview-tile">
      <div className="onb-preview-icon">{icon}</div>
      <div>
        <div className="onb-preview-title">{title}</div>
        <p>{body}</p>
      </div>
    </div>
  );
}
