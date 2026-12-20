import '@/components/settings/account-premium.css';
import '@/components/settings/provider-connections.css';
import '@/styles/shell-billing.css';
import '@/styles/shell-secondary.css';
import '@/styles/shell-groups.css';
import '@/styles/shell-overlays.css';

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  AtSign,
  Bell,
  BellOff,
  Bot,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Image,
  Link as LinkIcon,
  LogOut,
  MessagesSquare,
  Mic,
  MicOff,
  NotebookText,
  PanelRightOpen,
  Pause,
  PhoneOff,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Slider } from '@/components/ui/slider';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { AuthCard, AuthCardEyebrow, AuthCardSubtitle, AuthCardTitle } from '@/components/auth/AuthCard';
import { SegTrack } from '@/components/ui/luca/SegTrack';
import { Section } from '@/components/settings/Section';
import { RadioGroup, SettingRow, Toggle } from '@/components/settings/FormControls';
import { CodeBlock as SettingsCodeBlock, PairCodeDisplay } from '@/components/settings/CodeBlock';
import { DeviceRow } from '@/components/settings/DeviceRow';
import { ModelCard } from '@/components/settings/ModelCard';
import { ELEVENLABS_VOICES, VoicePicker } from '@/components/voice/VoicePicker';
import CodeBlock from '@/components/rich/CodeBlock';
import ArtifactCard from '@/components/canvas/ArtifactCard';
import ArtifactChip from '@/components/canvas/ArtifactChip';
import ArtifactRenderer from '@/components/canvas/ArtifactRenderer';
import CouncilPanel, { type CouncilTrace } from '@/components/messages/CouncilPanel';
import SubAgentRow from '@/components/subagents/SubAgentRow';
import UndoToast from '@/components/subagents/UndoToast';
import BrowserCard from '@/components/computeruse/BrowserCard';
import PermissionInline from '@/components/permissions/PermissionInline';
import PermissionModal from '@/components/permissions/PermissionModal';
import ConnectionBanner from '@/components/states/ConnectionBanner';
import AgentOfflinePrompt from '@/components/states/AgentOfflinePrompt';
import AgentErroredCard from '@/components/states/AgentErroredCard';
import AttachmentChip from '@/components/attachments/AttachmentChip';
import PaletteResults from '@/components/palette/PaletteResults';
import {
  buildPaletteEntries,
  ComposerTokenPalette,
  ComposerTokenTray,
  paletteOptionId,
} from '@/components/composer/ComposerTokenPalette';
import {
  BUILT_IN_SLASH_COMMANDS,
  detectComposerTrigger,
  replaceTriggerRange,
  type ComposerAttachedToken,
  type ComposerMentionAgent,
  type ComposerSkillItem,
  type ComposerSlashCommand,
} from '@/lib/composerTokens';
import { BILLING_PLANS, BILLING_SHARED_BENEFITS, type BillingInterval } from '@/lib/billingAccount';
import { topupQuote } from '@/lib/topupQuantity';
import type { Attachment } from '@/stores/attachmentStore';
import type { Artifact } from '@/stores/artifactStore';
import { useCanvasStore, CANVAS_MAX_WIDTH, CANVAS_MIN_WIDTH } from '@/stores/canvasStore';
import type { BrowserSession } from '@/stores/browserSessionStore';
import { useConnectionStore } from '@/stores/connectionStore';
import { usePermissionModalStore } from '@/stores/permissionModalStore';
import { useSubAgentStore, type SubAgent } from '@/stores/subAgentStore';
import type { PaletteResult, Scope } from '@/stores/paletteStore';
import coastDawnUrl from '@/dev/preview-assets/coast-dawn.jpg';
import sunlitLinenUrl from '@/dev/preview-assets/sunlit-linen.jpg';
import type { GroupMessage, GroupRoomAgent } from '@/lib/groupRooms';

const LazyCirclePanels = lazy(() => import('@/features/circles/CirclePanels'));
const LazyCirclePresetPicker = lazy(() => import('@/features/circles/CirclePresetPicker'));
const LazyConnectedAppsView = lazy(() =>
  import('@/pages/settings/ConnectedAppsSettings').then((m) => ({ default: m.ConnectedAppsView })),
);

export type AuditScreenId =
  | 'account-billing'
  | 'credit-chat'
  | 'billing-checkout'
  | 'billing-return'
  | 'group-room'
  | 'settings-suite'
  | 'rich-overlays'
  | 'empty-states'
  | 'frontdoor'
  | 'onboarding'
  | 'oauth-consent'
  | 'link-imessage'
  | 'access-gate'
  | 'reset-password'
  | 'connect'
  | 'legal-privacy'
  | 'legal-terms'
  | 'legal-trust';

export type AccountSubTab = 'overview' | 'plans' | 'activity' | 'account';
export type GroupSideTab = 'members' | 'agents' | 'presets' | 'cast' | 'sessions' | 'board' | 'memory' | 'settings';
export type SettingsSuiteSub =
  | 'general'
  | 'models'
  | 'connected'
  | 'voice'
  | 'routines'
  | 'runtime'
  | 'checks'
  | 'projects'
  | 'import';
export type RichOverlayKind = 'canvas' | 'palette' | 'voice' | 'permission' | 'dialog' | 'notice';

export const AUDIT_SCREENS: readonly AuditScreenId[] = [
  'account-billing',
  'credit-chat',
  'billing-checkout',
  'billing-return',
  'group-room',
  'settings-suite',
  'rich-overlays',
  'empty-states',
];

export const AUDIT_MENU_ITEMS: ReadonlyArray<{ id: AuditScreenId; label: string; sub?: string }> = [
  { id: 'frontdoor', label: 'Front door' },
  { id: 'onboarding', label: 'Onboarding' },
  { id: 'account-billing', label: 'Account & billing', sub: 'overview' },
  { id: 'credit-chat', label: 'Credit chat' },
  { id: 'billing-checkout', label: 'Checkout (standalone)' },
  { id: 'billing-return', label: 'Billing return' },
  { id: 'group-room', label: 'Group room' },
  { id: 'settings-suite', label: 'Settings suite', sub: 'models' },
  { id: 'rich-overlays', label: 'Rich prose & overlays' },
  { id: 'empty-states', label: 'Empty & error states' },
];

const ACCOUNT_TABS: readonly AccountSubTab[] = ['overview', 'plans', 'activity', 'account'];
const GROUP_TABS: readonly GroupSideTab[] = ['members', 'agents', 'presets', 'cast', 'sessions', 'board', 'memory', 'settings'];
const SETTINGS_SUITE_TABS: ReadonlyArray<{ id: SettingsSuiteSub; label: string }> = [
  { id: 'general', label: 'General' },
  { id: 'models', label: 'Models & keys' },
  { id: 'connected', label: 'Connected apps' },
  { id: 'voice', label: 'Voice' },
  { id: 'routines', label: 'Routines' },
  { id: 'runtime', label: 'Local runtime' },
  { id: 'checks', label: 'Background checks' },
  { id: 'projects', label: 'Projects' },
  { id: 'import', label: 'Import & export' },
];

export function isAuditScreen(screen: string): screen is AuditScreenId {
  return (AUDIT_SCREENS as readonly string[]).includes(screen);
}

export function isStandaloneAuditScreen(screen: string): screen is 'billing-checkout' | 'billing-return' {
  return screen === 'billing-checkout' || screen === 'billing-return';
}

export function normalizeAccountSub(raw: string | null): AccountSubTab {
  return raw && (ACCOUNT_TABS as readonly string[]).includes(raw) ? (raw as AccountSubTab) : 'overview';
}

export function normalizeGroupSub(raw: string | null): GroupSideTab | null {
  return raw && (GROUP_TABS as readonly string[]).includes(raw) ? (raw as GroupSideTab) : null;
}

export function normalizeSettingsSuiteSub(raw: string | null): SettingsSuiteSub {
  if (raw && SETTINGS_SUITE_TABS.some((t) => t.id === raw)) {
    return raw as SettingsSuiteSub;
  }
  return 'models';
}

export function auditLipTitle(screen: AuditScreenId, sub: string | null): string {
  switch (screen) {
    case 'account-billing':
      return 'Account';
    case 'credit-chat':
      return 'Credit chat';
    case 'billing-checkout':
      return 'Checkout';
    case 'billing-return':
      return 'Billing';
    case 'group-room':
      return 'Launch crew';
    case 'settings-suite': {
      const normalized = normalizeSettingsSuiteSub(sub);
      return SETTINGS_SUITE_TABS.find((t) => t.id === normalized)?.label ?? 'Models & keys';
    }
    case 'rich-overlays':
      return 'Field study notes';
    case 'empty-states':
      return 'Status & empty states';
  }
}

interface NavigateFn {
  (screen: AuditScreenId | 'chat-empty' | 'classic-chat', extra?: Record<string, string | null>): void;
}

interface AuditCommonProps {
  sub: string | null;
  overlay: string | null;
  isMobile: boolean;
  onSubChange: (next: string | null) => void;
  onOverlayChange: (next: string | null) => void;
  onNavigate: NavigateFn;
  onAnnounce: (text: string) => void;
}

const SAMPLE_LEDGER: ReadonlyArray<{
  id: string;
  title: string;
  date: string;
  kind: 'credit' | 'debit';
  delta: number;
}> = [
  { id: 'l-1', title: 'Monthly plan grant · Plus', date: 'Dec 1, 2026', kind: 'credit', delta: 12000 },
  { id: 'l-2', title: 'Credit top-up · 500 credits', date: 'Dec 4, 2026', kind: 'credit', delta: 500 },
  { id: 'l-3', title: 'Luca · Extended reading reply', date: 'Dec 9, 2026', kind: 'debit', delta: -18 },
  { id: 'l-4', title: 'Anima · Dawn basalt study image', date: 'Dec 10, 2026', kind: 'debit', delta: -12 },
  { id: 'l-5', title: 'Luca · Quick draft check', date: 'Dec 10, 2026', kind: 'debit', delta: -4 },
  { id: 'l-6', title: 'Luca · Research summary reply', date: 'Dec 11, 2026', kind: 'debit', delta: -16 },
];

function SandboxBanner() {
  return (
    <div
      className="poly-pay-banner poly-pay-banner--test w-full border-b px-4 py-2 text-center text-sm"
      style={{
        borderColor: 'var(--border-subtle)',
        color: 'var(--amber-soft)',
        background: 'var(--surface-1)',
      }}
    >
      All payments made in the preview are in test mode.{' '}
      <a
        href="#test-mode-info"
        onClick={(event) => event.preventDefault()}
        className="underline font-medium"
      >
        Read more
      </a>
    </div>
  );
}

/* ==========================================================================
 * 1. ACCOUNT & BILLING (`?screen=account-billing`)
 * ========================================================================== */

export function AccountBillingAuditScreen({
  sub,
  overlay,
  onSubChange,
  onOverlayChange,
  onNavigate,
  onAnnounce,
}: AuditCommonProps) {
  const tab = normalizeAccountSub(sub);
  const [interval, setInterval] = useState<BillingInterval>('year');
  const [pack, setPack] = useState<'topup_500' | 'topup_1000'>('topup_1000');
  const [quantity, setQuantity] = useState(2);
  const [securityNotice, setSecurityNotice] = useState(
    'Security updates and sign-in confirmations are sent to riley@polyphonic.chat.',
  );

  const quote = topupQuote(pack, quantity);
  const topupOpen = overlay === 'topup';
  const deleteOpen = overlay === 'delete-account';
  const visibleLedger = tab === 'activity' ? SAMPLE_LEDGER : SAMPLE_LEDGER.slice(0, 3);

  const tabLabel: Record<AccountSubTab, string> = {
    overview: 'Overview',
    plans: 'Plans',
    activity: 'Activity',
    account: 'Account',
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      {tab === 'overview' ? <SandboxBanner /> : null}
      <div className="account-workspace">
        <div className="account-topline">
          <Settings2 size={14} aria-hidden="true" />
          <span>Settings</span>
          <ChevronRight size={12} aria-hidden="true" />
          <span>Account</span>
        </div>

        <header className="account-header">
          <div>
            <h1>Your account.</h1>
            <p>Your plan, your credits, your space to think.</p>
          </div>
          <span className="account-tag">
            <ShieldCheck size={13} aria-hidden="true" />
            Private workspace
          </span>
        </header>

        <div className="account-profile">
          <div className="account-avatar" aria-hidden="true">R</div>
          <div className="account-profile-copy">
            <strong>Riley</strong>
            <p>riley@polyphonic.chat</p>
          </div>
          <span className="account-tag">Annual plan · Active</span>
        </div>

        <nav className="account-nav" aria-label="Account sections" role="tablist">
          {ACCOUNT_TABS.map((item) => (
            <Button
              key={item}
              variant="ghost"
              className="account-tab"
              role="tab"
              id={`audit-account-tab-${item}`}
              aria-selected={tab === item}
              aria-controls="audit-account-panel"
              onClick={() => onSubChange(item)}
            >
              {tabLabel[item]}
            </Button>
          ))}
        </nav>

        <div id="audit-account-panel" role="tabpanel" aria-labelledby={`audit-account-tab-${tab}`}>
          {tab === 'overview' ? (
            <>
              <div className="account-heading">
                <div>
                  <h2>Your subscription</h2>
                  <p>A clear view of your plan and available credits.</p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="account-button account-button-ghost account-button-icon"
                  aria-label="Refresh balance"
                  title="Refresh balance"
                  onClick={() => onAnnounce('Balance is up to date')}
                >
                  <RefreshCw size={16} aria-hidden="true" />
                </Button>
              </div>

              <div className="account-overview">
                <div>
                  <span className="account-small">Available balance</span>
                  <div className="account-balance-number">
                    12,450<small>credits</small>
                  </div>
                  <p className="account-small">Across all your linked minds.</p>
                  <div
                    className="account-meter"
                    role="progressbar"
                    aria-label="Monthly credits remaining"
                    aria-valuemin={0}
                    aria-valuemax={12000}
                    aria-valuenow={10200}
                  >
                    <div className="account-meter-fill" style={{ width: '74%' }} />
                    <div className="account-meter-fill account-meter-topup" style={{ width: '16%' }} />
                  </div>
                  <div className="account-breakdown">
                    <span>Monthly credits <strong>10,200</strong></span>
                    <span>Top-up credits <strong>2,250</strong></span>
                  </div>
                  <div className="account-actions">
                    <Button
                      className="account-button account-button-primary"
                      onClick={() => onOverlayChange('topup')}
                    >
                      <Plus size={14} aria-hidden="true" />
                      Add credits
                    </Button>
                    <Button
                      variant="outline"
                      className="account-button account-button-muted"
                      onClick={() => onNavigate('credit-chat')}
                    >
                      <ArrowUpRight size={14} aria-hidden="true" />
                      Chat with credits
                    </Button>
                  </div>
                </div>

                <div className="account-plan-summary">
                  <div className="account-plan-title">
                    <strong>Plus</strong>
                    <span className="account-tag">Active</span>
                  </div>
                  <div className="account-definition">
                    <span>Monthly allowance</span>
                    <span>12,000 credits</span>
                  </div>
                  <div className="account-definition">
                    <span>Next renewal</span>
                    <span>Jan 11, 2027</span>
                  </div>
                  <div className="account-definition">
                    <span>Credits refresh</span>
                    <span>Jan 1, 2027</span>
                  </div>
                  <div className="account-actions">
                    <Button
                      variant="outline"
                      className="account-button account-button-muted"
                      onClick={() => onNavigate('billing-checkout')}
                    >
                      Manage subscription
                      <ArrowUpRight aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </div>

              <div className="account-topup-band">
                <div>
                  <h3>
                    <Wallet size={17} aria-hidden="true" />
                    A little extra, whenever you need it.
                  </h3>
                  <p>Choose your credit amount. Keep your plan exactly as it is.</p>
                </div>
                <Button
                  variant="outline"
                  className="account-button account-button-muted"
                  onClick={() => onOverlayChange('topup')}
                >
                  Buy credits
                  <ArrowUpRight aria-hidden="true" />
                </Button>
              </div>
            </>
          ) : null}

          {tab === 'plans' ? (
            <>
              <div className="account-heading">
                <div>
                  <h2>A plan for your pace</h2>
                  <p>Every annual plan still refreshes credits monthly.</p>
                </div>
                <div className="account-segment" role="group" aria-label="Billing interval">
                  {(['month', 'year'] as const).map((mode) => (
                    <Button
                      key={mode}
                      variant="ghost"
                      className="account-button"
                      aria-pressed={interval === mode}
                      onClick={() => setInterval(mode)}
                    >
                      {mode === 'month' ? 'Monthly' : 'Yearly · save'}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="account-plan-grid">
                {BILLING_PLANS.map((plan) => {
                  const price = interval === 'month' ? plan.monthlyPrice : plan.yearlyPrice;
                  const current = plan.id === 'plus';
                  return (
                    <article
                      key={plan.id}
                      className={`account-plan-card${plan.id === 'plus' ? ' featured' : ''}`}
                    >
                      <div className="account-small">
                        {current
                          ? 'Your current plan'
                          : plan.id === 'line_pass'
                            ? 'Your key. Your models.'
                            : plan.id === 'pro'
                              ? 'More room to explore'
                              : 'A thoughtful start'}
                      </div>
                      <h3>{plan.name}</h3>
                      <div className="account-plan-price">
                        {price.split('/')[0]}
                        <small> / {interval === 'month' ? 'month' : 'year'}</small>
                      </div>
                      <p>{plan.detail}</p>
                      <div className="account-plan-benefit">
                        <Check size={13} aria-hidden="true" />
                        {plan.creditsLabel}
                      </div>
                      {[...BILLING_SHARED_BENEFITS, plan.id === 'line_pass' ? 'Use your own provider account' : 'Frontier AI · no key required'].map(benefit => (
                        <div className="account-plan-benefit" key={benefit}>
                          <Check size={13} aria-hidden="true" />
                          {benefit}
                        </div>
                      ))}
                      <Button
                        variant={plan.id === 'plus' ? 'default' : 'outline'}
                        className={`account-button ${
                          plan.id === 'plus' ? 'account-button-primary' : 'account-button-muted'
                        }`}
                        onClick={() => onNavigate('billing-checkout')}
                      >
                        {current ? 'Manage plan' : `Switch to ${plan.name}`}
                        <ArrowUpRight aria-hidden="true" />
                      </Button>
                    </article>
                  );
                })}
              </div>
              <p className="account-small" style={{ marginTop: 22 }}>
                Monthly credits reset each cycle. Top-ups stay available while your plan or Line Pass is active.
              </p>
            </>
          ) : null}

          {tab === 'overview' || tab === 'activity' ? (
            <div className="account-activity">
              <div className="account-heading">
                <div>
                  <h2>{tab === 'activity' ? 'Credit activity' : 'Recent activity'}</h2>
                  <p>Grants, top-ups, and completed replies.</p>
                </div>
                {tab === 'overview' ? (
                  <Button
                    variant="ghost"
                    className="account-button account-button-ghost"
                    onClick={() => onSubChange('activity')}
                  >
                    View activity
                    <ArrowUpRight aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
              {visibleLedger.map((item) => (
                <div className="account-activity-row" key={item.id}>
                  <div className="account-activity-title">
                    {item.title}
                    <div className="account-activity-meta">
                      {item.date} · {item.kind === 'debit' ? 'Usage' : 'Credits added'}
                    </div>
                  </div>
                  <span
                    className={`account-activity-delta ${
                      item.kind === 'debit'
                        ? 'account-activity-delta--debit'
                        : 'account-activity-delta--credit'
                    }`}
                  >
                    {item.delta >= 0 ? '+' : ''}
                    {item.delta.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          {tab === 'account' ? (
            <>
              <div className="account-heading">
                <div>
                  <h2>Account &amp; security</h2>
                  <p>Your sign-in details and account controls.</p>
                </div>
              </div>
              <div className="account-settings-row">
                <div>
                  <h3>Email address</h3>
                  <p>riley@polyphonic.chat</p>
                </div>
                <span className="account-tag">
                  <ShieldCheck size={12} aria-hidden="true" />
                  Signed in
                </span>
              </div>
              <div className="account-settings-row">
                <div>
                  <h3>Password</h3>
                  <p>Send a password reset link to your primary email address.</p>
                </div>
                <Button
                  variant="outline"
                  className="account-button account-button-muted"
                  onClick={() => setSecurityNotice('Preview only — reset link would be sent to riley@polyphonic.chat.')}
                >
                  Send reset link
                </Button>
              </div>
              <div className="account-settings-row">
                <div>
                  <h3>Other devices</h3>
                  <p>Sign out browsers and phones other than this one.</p>
                </div>
                <Button
                  variant="outline"
                  className="account-button account-button-muted"
                  onClick={() => setSecurityNotice('Preview only — other active sessions remain unchanged offline.')}
                >
                  Sign out others
                </Button>
              </div>
              <p className="account-notice" role="status">
                {securityNotice}
              </p>
              <div className="account-settings-row">
                <div>
                  <h3>End this session</h3>
                  <p>Sign out on this device. Your conversations, memories, and connected services stay intact.</p>
                </div>
                <Button
                  variant="outline"
                  className="account-button account-button-muted"
                  onClick={() => onAnnounce('Sign out is disabled in offline preview')}
                >
                  <LogOut aria-hidden="true" />
                  Sign out
                </Button>
              </div>
              <div className="account-settings-row">
                <div>
                  <h3>Delete account</h3>
                  <p>
                    Permanently delete your account and associated data. Cancel any subscription first. Required financial records may be retained.
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="account-button account-button-danger text-destructive"
                  onClick={() => onOverlayChange('delete-account')}
                >
                  <Trash2 aria-hidden="true" />
                  Delete account
                </Button>
              </div>
            </>
          ) : null}
        </div>

        <footer className="account-footer">
          <span>
            <ShieldCheck size={13} className="inline mr-2" aria-hidden="true" />
            Secure payments by Stripe
          </span>
          <Button variant="link" className="account-button" onClick={() => onSubChange('account')}>
            Account &amp; security
            <ArrowUpRight aria-hidden="true" />
          </Button>
        </footer>

        <Dialog open={topupOpen} onOpenChange={(open) => onOverlayChange(open ? 'topup' : null)}>
          <DialogContent className="account-topup-dialog account-confirm-dialog">
            <DialogTitle>Add credits</DialogTitle>
            <DialogDescription>
              Choose how much room you need. Your subscription stays the same.
            </DialogDescription>
            <div className="account-topup-selection">
              <div className="account-segment" role="group" aria-label="Credit pack size">
                {(['topup_500', 'topup_1000'] as const).map((id) => (
                  <Button
                    key={id}
                    variant="ghost"
                    className="account-button"
                    aria-pressed={pack === id}
                    onClick={() => {
                      setPack(id);
                      setQuantity(1);
                    }}
                  >
                    {id === 'topup_1000' ? '1,000-credit packs' : '500-credit packs'}
                  </Button>
                ))}
              </div>
              <div className="account-topup-total">
                <div>
                  <strong>{quote.credits.toLocaleString()}</strong>
                  <span className="account-small"> credits</span>
                </div>
                <strong>${(quote.cents / 100).toLocaleString()}</strong>
              </div>
              <Slider
                aria-label="Credit quantity"
                value={[quantity]}
                onValueChange={(values) => setQuantity(values[0] ?? 1)}
                min={1}
                max={10}
                step={1}
              />
              <div className="account-topup-presets">
                {[1, 2, 5, 10].map((count) => (
                  <Button
                    key={count}
                    variant="outline"
                    className="account-button"
                    aria-pressed={quantity === count}
                    onClick={() => setQuantity(count)}
                  >
                    {topupQuote(pack, count).credits.toLocaleString()}
                  </Button>
                ))}
              </div>
              <p className="account-small">
                {pack === 'topup_1000' ? '$25 per 1,000 credits' : '$15 per 500 credits'} · one-time purchase. Taxes calculated at checkout.
              </p>
            </div>
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                className="account-button account-button-muted rounded-full"
                onClick={() => onOverlayChange(null)}
              >
                Cancel
              </Button>
              <Button
                className="account-button account-button-primary rounded-full"
                onClick={() => {
                  onOverlayChange(null);
                  onNavigate('billing-checkout');
                }}
              >
                Continue · ${(quote.cents / 100).toLocaleString()}
                <ArrowUpRight aria-hidden="true" />
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={deleteOpen} onOpenChange={(open) => onOverlayChange(open ? 'delete-account' : null)}>
          <DialogContent className="account-confirm-dialog">
            <DialogTitle>Delete account?</DialogTitle>
            <DialogDescription>
              This permanently deletes your account and associated data. Cancel your subscription first so charges cannot continue. Required financial records may be retained.
            </DialogDescription>
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                className="account-button account-button-muted rounded-full"
                onClick={() => onOverlayChange(null)}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                className="account-button account-button-danger-solid rounded-full"
                onClick={() => {
                  onOverlayChange(null);
                  onAnnounce('Preview only — account was not deleted');
                }}
              >
                Delete permanently
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}

/* ==========================================================================
 * 2. CREDIT CHAT (`?screen=credit-chat`, optional `?sub=empty`)
 * ========================================================================== */

const CREDIT_MODELS = {
  'opus-4.7': { name: 'Claude Opus 4.7', credits: 4 },
  'sonnet-4.6': { name: 'Claude Sonnet 4.6', credits: 1 },
} as const;

type CreditModelKey = keyof typeof CREDIT_MODELS;

const INITIAL_CREDIT_MESSAGES: ReadonlyArray<{ id: string; role: 'user' | 'assistant'; content: string }> = [
  {
    id: 'cc-1',
    role: 'user',
    content: 'Help me tighten this note for tomorrow morning so it feels clear and unhurried.',
  },
  {
    id: 'cc-2',
    role: 'assistant',
    content:
      'Share the draft whenever you’re ready. I’ll keep your wording intact, cut the extra preamble, and flag any sentence that tries to carry two ideas at once.',
  },
  {
    id: 'cc-3',
    role: 'user',
    content: 'Anima already trimmed the opening paragraph, so I mostly want a calmer closing line.',
  },
  {
    id: 'cc-4',
    role: 'assistant',
    content:
      'Good — since they already handled the opening, end on one concrete step and a quiet time window rather than a recap. Something like: “Take a look when you have a free ten minutes before noon, and leave any notes directly beside the photos.”',
  },
];

export function CreditChatAuditScreen({
  sub,
  onSubChange,
  onNavigate,
}: AuditCommonProps) {
  const isEmpty = sub === 'empty';
  const [model, setModel] = useState<CreditModelKey>('opus-4.7');
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState(INITIAL_CREDIT_MESSAGES);

  const selectedModel = CREDIT_MODELS[model];
  const visibleMessages = isEmpty ? [] : messages;

  const handleSubmit = () => {
    const content = draft.trim();
    if (!content || isEmpty) return;
    setMessages((prev) => [
      ...prev,
      { id: `cc-u-${Date.now()}`, role: 'user', content },
    ]);
    setDraft('');
  };

  return (
    <div className="poly-credit-chat flex h-full min-h-0 flex-1 flex-col bg-background text-foreground">
      <header className="poly-credit-chat__header flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="poly-credit-chat__identity flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="poly-credit-chat__icon-btn rounded-full"
            title="Account Settings"
            onClick={() => onNavigate('account-billing', { sub: 'overview' })}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span className="sr-only">Account Settings</span>
          </Button>
          <div>
            <h1 className="text-base font-medium">Luca</h1>
            <p className="text-xs text-muted-foreground">Account credits · Memory on</p>
          </div>
        </div>
        <div className="poly-credit-chat__controls flex items-center gap-3">
          <button
            type="button"
            className="poly-credit-chat__balance flex items-center gap-2 text-sm"
            onClick={() => onNavigate('account-billing', { sub: 'overview' })}
          >
            <Wallet size={14} aria-hidden="true" />
            {isEmpty ? '0 credits' : '12,450 credits'}
          </button>
          <Button
            variant="ghost"
            size="icon"
            className="poly-credit-chat__icon-btn rounded-full"
            title={isEmpty ? 'Show active conversation' : 'Preview empty state'}
            onClick={() => onSubChange(isEmpty ? null : 'empty')}
          >
            <Plus size={16} aria-hidden="true" />
            <span className="sr-only">New credit chat</span>
          </Button>
        </div>
      </header>

      <div className="poly-credit-chat__main min-h-0 flex-1 overflow-y-auto">
        <div className="poly-credit-chat__stream mx-auto max-w-3xl px-5 py-8">
          {visibleMessages.length === 0 ? (
            <div className="poly-credit-chat__empty py-16">
              <h2 className="text-3xl font-medium">What’s on your mind?</h2>
            </div>
          ) : (
            visibleMessages.map((message) => (
              <article
                key={message.id}
                className={`poly-credit-chat__turn ${
                  message.role === 'user'
                    ? 'poly-credit-chat__turn--user'
                    : 'poly-credit-chat__turn--assistant'
                } mb-8`}
              >
                <h2 className="poly-credit-chat__author mb-2 text-xs text-muted-foreground">
                  {message.role === 'user' ? 'You' : 'Luca'}
                </h2>
                <p className="poly-credit-chat__body whitespace-pre-wrap break-words text-sm leading-7">
                  {message.content}
                </p>
              </article>
            ))
          )}
        </div>
      </div>

      <form
        className="poly-credit-chat__dock mx-auto w-full max-w-3xl px-5 pb-6"
        onSubmit={(event) => {
          event.preventDefault();
          handleSubmit();
        }}
      >
        {isEmpty ? (
          <p role="alert" className="poly-credit-chat__error mb-3 text-sm text-destructive">
            Not enough credits. Add credits or change your plan in Account Settings.
          </p>
        ) : null}
        <div className="poly-credit-chat__meta mb-3 flex items-center gap-3">
          <Select value={model} onValueChange={(value) => setModel(value as CreditModelKey)}>
            <SelectTrigger
              className="poly-credit-chat__model-trigger w-44 rounded-full"
              aria-label="Credit chat model"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="poly-credit-chat__model-menu">
              {(Object.entries(CREDIT_MODELS) as Array<[CreditModelKey, { name: string; credits: number }]>).map(
                ([key, info]) => (
                  <SelectItem key={key} value={key}>
                    {info.name}
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
          <span className="poly-credit-chat__rate text-xs text-muted-foreground">
            {selectedModel.credits} {selectedModel.credits === 1 ? 'credit' : 'credits'} / reply
          </span>
        </div>
        <div className="poly-credit-chat__composer flex items-end gap-3">
          <Textarea
            rows={1}
            aria-label="Message Luca"
            placeholder="Message Luca…"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                handleSubmit();
              }
            }}
            className="resize-none"
          />
          <Button
            type="submit"
            size="icon"
            className="poly-credit-chat__send mb-1 shrink-0 rounded-full"
            aria-label="Send message"
            disabled={isEmpty || !draft.trim()}
          >
            <ArrowUp size={18} aria-hidden="true" />
          </Button>
        </div>
      </form>
    </div>
  );
}

/* ==========================================================================
 * 3. STANDALONE BILLING CHECKOUT (`?screen=billing-checkout`, `?sub=error`)
 * ========================================================================== */

export function BillingCheckoutAuditScreen({
  sub,
  onNavigate,
}: Pick<AuditCommonProps, 'sub' | 'onNavigate'>) {
  const isError = sub === 'error';

  return (
    <div
      className="poly-billing-standalone poly-billing-standalone--checkout relative min-h-screen w-full overflow-x-hidden"
      style={{ background: 'var(--floor)' }}
    >
      {/* Canary canvas: shell-billing.css enforces `display: none !important` on direct hidden canvases. */}
      <canvas
        aria-hidden="true"
        data-testid="audit-particle-canvas"
        style={{
          position: 'fixed',
          inset: 0,
          width: '100%',
          height: '100%',
          background: 'magenta',
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />
      <SandboxBanner />
      <header className="poly-billing-standalone__header relative px-6 md:px-10 py-5" style={{ zIndex: 3 }}>
        <a
          href="#account-billing"
          aria-label="Polyphonic"
          className="consent-wordmark"
          onClick={(event) => {
            event.preventDefault();
            onNavigate('account-billing', { sub: 'overview' });
          }}
        >
          POLYPHONIC
        </a>
      </header>
      <main
        className="poly-billing-standalone__main relative mx-auto w-full px-4 sm:px-6 pb-12"
        style={{ zIndex: 1, maxWidth: 520 }}
      >
        <div className="poly-billing-card mx-auto pt-8" style={{ maxWidth: isError ? 440 : 480 }}>
          <AuthCard>
            <AuthCardEyebrow>Polyphonic · Subscription</AuthCardEyebrow>
            {isError ? (
              <>
                <AuthCardTitle>This link needs a refresh.</AuthCardTitle>
                <AuthCardSubtitle>
                  This checkout link expired. Return to Account Settings or ask Luca for a fresh one.
                </AuthCardSubtitle>
                <a
                  href="#account-billing"
                  className="consent-quiet"
                  onClick={(event) => {
                    event.preventDefault();
                    onNavigate('account-billing', { sub: 'overview' });
                  }}
                >
                  Back to Account Settings
                </a>
              </>
            ) : (
              <>
                <AuthCardTitle>Plus · Annual plan</AuthCardTitle>
                <AuthCardSubtitle>
                  300 credits refreshed each month. Billed once a year with automatic renewal.
                </AuthCardSubtitle>
                <div
                  className="poly-billing-checkout-frame rounded-2xl overflow-hidden"
                  style={{ marginTop: 18, padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}
                  aria-label="Checkout summary preview"
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                    <span style={{ fontSize: 'var(--text-ui)', fontWeight: 500, color: 'hsl(var(--mn-ink))' }}>
                      Plus annual subscription
                    </span>
                    <span style={{ fontSize: 'var(--text-reading)', fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: 'hsl(var(--mn-ink))' }}>
                      $200.00
                    </span>
                  </div>
                  <div style={{ borderTop: '0.5px solid var(--luca-plate-rule)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {[
                      { label: 'Email', value: 'riley@polyphonic.chat' },
                      { label: 'Payment method', value: 'Card ending in 4242 (test)' },
                      { label: 'Billing cycle', value: 'Yearly · $15.83 / month equivalent' },
                    ].map((row) => (
                      <div key={row.label} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <span style={{ fontSize: 'var(--text-meta)', color: 'hsl(var(--mn-ink-faint))' }}>
                          {row.label}
                        </span>
                        <div
                          style={{
                            padding: '9px 12px',
                            borderRadius: 'var(--r-control)',
                            background: 'hsl(var(--mn-raised))',
                            fontSize: 'var(--text-ui)',
                            fontVariantNumeric: 'tabular-nums',
                            color: 'hsl(var(--mn-ink))',
                          }}
                        >
                          {row.value}
                        </div>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="consent-allow"
                    style={{ width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', marginTop: 4 }}
                    onClick={() => onNavigate('billing-return')}
                  >
                    Preview completed checkout
                  </button>
                  <p className="consent-quiet" style={{ margin: 0, textAlign: 'center' }}>
                    Offline placeholder — no payment frame or request is loaded.
                  </p>
                </div>
                <a
                  href="#account-billing"
                  className="consent-quiet"
                  onClick={(event) => {
                    event.preventDefault();
                    onNavigate('account-billing', { sub: 'plans' });
                  }}
                >
                  Back to Account Settings
                </a>
              </>
            )}
          </AuthCard>
        </div>
      </main>
    </div>
  );
}

/* ==========================================================================
 * 4. STANDALONE BILLING RETURN (`?screen=billing-return`)
 * ========================================================================== */

export function BillingReturnAuditScreen({
  onNavigate,
}: Pick<AuditCommonProps, 'onNavigate'>) {
  return (
    <div className="poly-billing-standalone poly-billing-standalone--return relative min-h-screen w-full overflow-x-hidden bg-background">
      <canvas
        aria-hidden="true"
        data-testid="audit-particle-canvas"
        style={{
          position: 'fixed',
          inset: 0,
          width: '100%',
          height: '100%',
          background: 'magenta',
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />
      <SandboxBanner />
      <header className="poly-billing-standalone__header relative z-10 px-6 py-5 md:px-10">
        <a
          href="#chat-empty"
          aria-label="Polyphonic"
          className="consent-wordmark"
          onClick={(event) => {
            event.preventDefault();
            onNavigate('chat-empty');
          }}
        >
          POLYPHONIC
        </a>
      </header>
      <main className="poly-billing-standalone__main relative z-10 flex min-h-[calc(100vh-110px)] w-full items-center justify-center px-4 pb-12 sm:px-6">
        <div className="poly-billing-card w-full max-w-md">
          <AuthCard>
            <AuthCardEyebrow>Polyphonic · Billing</AuthCardEyebrow>
            <AuthCardTitle>You’re all set</AuthCardTitle>
            <AuthCardSubtitle>
              Your annual plan is active and your monthly credits are ready across your Polyphonic workspace.
            </AuthCardSubtitle>
            <div className="consent-actions" style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch' }}>
              <span className="consent-meta">
                <Check size={14} aria-hidden="true" />
                Plan and credits updated
              </span>
              <a
                href="#chat-empty"
                className="consent-allow"
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginTop: 8, textDecoration: 'none' }}
                onClick={(event) => {
                  event.preventDefault();
                  onNavigate('chat-empty');
                }}
              >
                Return to Polyphonic
              </a>
            </div>
            <p className="consent-quiet">
              A receipt has been sent to riley@polyphonic.chat.
            </p>
            <a
              href="#account-billing"
              className="consent-quiet"
              onClick={(event) => {
                event.preventDefault();
                onNavigate('account-billing', { sub: 'overview' });
              }}
            >
              View plan &amp; balance in Account Settings
            </a>
          </AuthCard>
        </div>
      </main>
    </div>
  );
}

/* ==========================================================================
 * 5. GROUP ROOM (`?screen=group-room`, optional `?sub=members|agents|memory|settings`)
 * ========================================================================== */

const GROUP_COMMAND_IDS = new Set(['image', 'edit', 'search', 'remember', 'details', 'clear']);
const GROUP_ROOM_COMMANDS: readonly ComposerSlashCommand[] = BUILT_IN_SLASH_COMMANDS.filter((cmd) =>
  GROUP_COMMAND_IDS.has(cmd.id),
);

const GROUP_PREVIEW_SKILLS: readonly ComposerSkillItem[] = [
  {
    id: 'editorial-tighten',
    name: 'Editorial tighten',
    description: 'Cut filler and sharpen rhythm without changing your voice',
    triggerKeywords: ['edit', 'prose', 'trim'],
  },
  {
    id: 'primary-sources',
    name: 'Primary source check',
    description: 'Trace claims back to original notes and mark gaps plainly',
    triggerKeywords: ['cite', 'verify', 'facts'],
  },
  {
    id: 'coastal-sketch',
    name: 'Coastal sketch notes',
    description: 'Restrained graphite and muted slate framing for visual studies',
    triggerKeywords: ['art', 'draw', 'image'],
  },
];

const GROUP_MENTION_TARGETS: readonly ComposerMentionAgent[] = [
  { id: 'luca', name: 'Luca', role: 'Agent', model: 'Claude Opus 4.7', working: true, kind: 'agent' },
  { id: 'anima', name: 'Anima', role: 'Agent', model: 'Claude Sonnet 4.6', working: true, kind: 'agent' },
  { id: 'sam', name: 'Sam', role: 'Member', kind: 'member' },
  { id: 'maya', name: 'Maya Lin', role: 'Member', kind: 'member' },
];

interface GroupPreviewMessage {
  id: string;
  sender: string;
  kind: 'agent' | 'member';
  color?: 'ochre' | 'blue' | 'sage';
  self?: boolean;
  time: string;
  body: string;
}

const INITIAL_GROUP_MESSAGES: readonly GroupPreviewMessage[] = [
  {
    id: 'gm-1',
    sender: 'Luca',
    kind: 'agent',
    color: 'ochre',
    time: '9:12 AM',
    body: 'I pulled together the release checklist and trimmed the open questions down to two items before lunch.',
  },
  {
    id: 'gm-2',
    sender: 'Anima',
    kind: 'agent',
    color: 'blue',
    time: '9:13 AM',
    body: 'The dawn basalt frame reads cleanest at narrow widths. I left the afternoon linen study beside it so everyone can compare warmth.',
  },
  {
    id: 'gm-3',
    sender: 'Sam',
    kind: 'member',
    color: 'sage',
    time: '9:15 AM',
    body: 'Both look calm on my phone. Once the linen upload settles, let’s drop the final caption in here and call it ready.',
  },
  {
    id: 'gm-4',
    sender: 'You',
    kind: 'member',
    self: true,
    time: '9:16 AM',
    body: 'Sounds good. @Luca can you keep track of Sam’s copy change while @Anima finishes the pairing check?',
  },
  {
    id: 'gm-5',
    sender: 'Luca',
    kind: 'agent',
    color: 'ochre',
    time: '9:17 AM',
    body: 'On it. I saved the note to this room and will nudge you once they share the updated crop.',
  },
];

const INITIAL_GROUP_ATTACHMENTS: readonly Attachment[] = [
  {
    id: 'gatt-1',
    name: 'coast-dawn.jpg',
    size: 347_000,
    mime: 'image/jpeg',
    status: 'ready',
    url: coastDawnUrl,
    progress: 100,
  },
  {
    id: 'gatt-2',
    name: 'sunlit-linen.jpg',
    size: 257_000,
    mime: 'image/jpeg',
    status: 'uploading',
    url: sunlitLinenUrl,
    progress: 64,
  },
];

export function GroupRoomAuditScreen({
  sub,
  isMobile,
  onSubChange,
  onAnnounce,
}: AuditCommonProps) {
  const initialGroupSub = normalizeGroupSub(sub);
  const [rightPanel, setRightPanel] = useState<GroupSideTab>(initialGroupSub ?? 'members');
  const [desktopSideOpen, setDesktopSideOpen] = useState(true);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(Boolean(initialGroupSub));
  const [messages, setMessages] = useState<GroupPreviewMessage[]>([...INITIAL_GROUP_MESSAGES]);
  const [composer, setComposer] = useState(() => {
    if (typeof window === 'undefined') return '';
    const pal = new URLSearchParams(window.location.search).get('palette');
    if (pal === 'slash') return '/';
    if (pal === 'mention') return '@';
    return '';
  });
  const [caret, setCaret] = useState(() => (composer ? composer.length : 0));
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [attachedTokens, setAttachedTokens] = useState<ComposerAttachedToken[]>([]);
  const [pendingAttachments, setPendingAttachments] = useState<Attachment[]>([...INITIAL_GROUP_ATTACHMENTS]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [roomAgents, setRoomAgents] = useState([
    { id: 'luca', name: 'Luca', color: 'ochre' as const, policy: 'Members may mention' },
    { id: 'anima', name: 'Anima', color: 'blue' as const, policy: 'Members may mention' },
  ]);
  const [addAgentId, setAddAgentId] = useState('');
  const [addPolicy, setAddPolicy] = useState<'owner' | 'members' | 'blocked'>('members');
  const [memoryItems, setMemoryItems] = useState([
    {
      id: 'gmem-1',
      visibility: 'Room',
      status: 'pending' as 'pending' | 'approved' | 'rejected',
      content: 'Use the dawn basalt frame as the lead preview image for Launch crew notes.',
    },
    {
      id: 'gmem-2',
      visibility: 'Room',
      status: 'approved' as 'pending' | 'approved' | 'rejected',
      content: 'Morning check-ins wrap with one short next step before noon.',
    },
  ]);
  const [muted, setMuted] = useState(false);
  const [inviteHandle, setInviteHandle] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const parsed = normalizeGroupSub(sub);
    if (parsed) {
      setRightPanel(parsed);
      if (isMobile) setMobilePanelOpen(true);
      else setDesktopSideOpen(true);
    }
  }, [sub, isMobile]);

  const rawTrigger = detectComposerTrigger(composer, caret);
  const activeTrigger = rawTrigger && dismissedAt !== rawTrigger.start ? rawTrigger : null;
  const paletteEntries = activeTrigger
    ? buildPaletteEntries({
        kind: activeTrigger.kind,
        query: activeTrigger.query,
        commands: GROUP_ROOM_COMMANDS,
        skills: GROUP_PREVIEW_SKILLS,
        agents: GROUP_MENTION_TARGETS,
        hasTokens: attachedTokens.length > 0,
        hasThread: true,
      })
    : [];
  const safeIndex = paletteEntries.length > 0 ? Math.min(paletteIndex, paletteEntries.length - 1) : 0;
  const listboxId = 'group-audit-composer-palette';
  const sideVisible = isMobile ? mobilePanelOpen : desktopSideOpen;

  const selectTab = (next: GroupSideTab) => {
    setRightPanel(next);
    onSubChange(next);
  };

  const applyDraft = (nextValue: string, nextCaret: number) => {
    setComposer(nextValue);
    setCaret(nextCaret);
    setDismissedAt(null);
    setPaletteIndex(0);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const insertGlyph = (glyph: '/' | '@') => {
    const pos = Math.min(caret, composer.length);
    const needsSpace = pos > 0 && !/\s/.test(composer[pos - 1]);
    const insertion = `${needsSpace ? ' ' : ''}${glyph}`;
    applyDraft(`${composer.slice(0, pos)}${insertion}${composer.slice(pos)}`, pos + insertion.length);
  };

  const addToken = (token: ComposerAttachedToken) => {
    setAttachedTokens((prev) => (prev.some((t) => t.id === token.id) ? prev : [...prev, token]));
  };

  const handlePickCommand = (cmd: ComposerSlashCommand) => {
    const stripped = activeTrigger ? replaceTriggerRange(composer, activeTrigger, '') : { value: composer, caret: composer.length };
    if (cmd.id === 'details') {
      applyDraft(stripped.value, stripped.caret);
      if (isMobile) setMobilePanelOpen(true);
      else setDesktopSideOpen(true);
      return;
    }
    if (cmd.id === 'clear') {
      applyDraft(stripped.value, stripped.caret);
      setAttachedTokens([]);
      return;
    }
    if (cmd.mode === 'prefill') {
      const prefill = cmd.prefill ?? '';
      const replaced = activeTrigger ? replaceTriggerRange(composer, activeTrigger, prefill) : { value: prefill, caret: prefill.length };
      applyDraft(replaced.value, replaced.caret);
      return;
    }
    const labels: Record<string, string> = {
      image: 'Generate image',
      edit: 'Edit image',
      search: 'Web search',
    };
    const label = labels[cmd.id] ?? cmd.label;
    applyDraft(stripped.value, stripped.caret);
    addToken({ id: `command:${cmd.id}`, kind: 'command', label, value: label });
  };

  const handlePickSkill = (skill: ComposerSkillItem) => {
    const stripped = activeTrigger ? replaceTriggerRange(composer, activeTrigger, '') : { value: composer, caret: composer.length };
    applyDraft(stripped.value, stripped.caret);
    addToken({ id: `skill:${skill.id}`, kind: 'skill', label: skill.name, value: skill.name });
  };

  const handlePickAgent = (agent: ComposerMentionAgent) => {
    const replaced = activeTrigger
      ? replaceTriggerRange(composer, activeTrigger, `@${agent.name} `)
      : { value: `${composer}@${agent.name} `, caret: composer.length + agent.name.length + 2 };
    applyDraft(replaced.value, replaced.caret);
    addToken({ id: `agent:${agent.id}`, kind: 'agent', label: agent.name, value: agent.name, agentId: agent.id });
  };

  const handleSend = () => {
    const body = composer.trim();
    if (!body) return;
    setMessages((prev) => [
      ...prev,
      { id: `gm-${Date.now()}`, sender: 'You', kind: 'member', self: true, time: 'Now', body },
    ]);
    setComposer('');
    setCaret(0);
    setAttachedTokens([]);
  };

  const handleComposerKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (activeTrigger) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDismissedAt(activeTrigger.start);
        return;
      }
      if (paletteEntries.length > 0) {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setPaletteIndex((safeIndex + 1) % paletteEntries.length);
          return;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          setPaletteIndex((safeIndex - 1 + paletteEntries.length) % paletteEntries.length);
          return;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault();
          const picked = paletteEntries[safeIndex];
          if (picked.type === 'command') handlePickCommand(picked.command);
          else if (picked.type === 'skill') handlePickSkill(picked.skill);
          else if (picked.type === 'agent') handlePickAgent(picked.agent);
          return;
        }
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  };

  const panelLabels: Record<GroupSideTab, string> = {
    members: 'Members',
    agents: 'Agents',
    presets: 'Presets',
    cast: 'Cast',
    sessions: 'Sessions',
    board: 'Board',
    memory: 'Memory',
    settings: 'Settings',
  };

  const circleRoomAgents: GroupRoomAgent[] = useMemo(
    () =>
      roomAgents.map((a) => ({
        id: `preview-ra-${a.id}`,
        room_id: 'preview-group-room',
        owner_user_id: 'preview-user',
        agent_id: a.id,
        display_name: a.name,
        avatar_color: a.color,
        mention_policy: 'members_may_mention',
        state: 'active',
        added_by_user_id: 'preview-user',
        added_at: '2026-12-19T10:00:00.000Z',
        removed_at: null,
        updated_at: '2026-12-19T10:00:00.000Z',
      })),
    [roomAgents],
  );

  const circleRoomMessages: GroupMessage[] = useMemo(
    () =>
      messages.map((m) => ({
        id: m.id,
        room_id: 'preview-group-room',
        role: m.kind === 'agent' ? 'assistant' : 'user',
        sender_user_id: m.kind === 'member' ? 'preview-user' : null,
        sender_agent_id: m.kind === 'agent' ? m.sender.toLowerCase() : null,
        sender_agent_owner_user_id: m.kind === 'agent' ? 'preview-user' : null,
        content: m.body,
        attachments: [],
        attachment_ids: [],
        reply_to_id: null,
        metadata: null,
        state: 'visible',
        created_at: '2026-12-20T09:15:00.000Z',
        updated_at: '2026-12-20T09:15:00.000Z',
        deleted_at: null,
      })),
    [messages],
  );

  return (
    <div className="groups-page">
      <section className="groups-room" aria-label="Launch crew room">
        <header className="groups-room__header">
          <div className="groups-room__heading">
            <div className="groups-room__title-group">
              <h2>Launch crew</h2>
              <span className="groups-kicker">2 people · {roomAgents.length} agents</span>
            </div>
          </div>
          <div className="groups-header-actions">
            <button
              type="button"
              className="groups-chip-button"
              data-active={sideVisible && rightPanel === 'members' ? 'true' : undefined}
              aria-label="2 members"
              onClick={() => {
                selectTab('members');
                if (isMobile) setMobilePanelOpen(true);
                else setDesktopSideOpen(true);
              }}
            >
              <Users size={14} aria-hidden="true" /> 2
            </button>
            <button
              type="button"
              className="groups-chip-button"
              data-active={sideVisible && rightPanel === 'agents' ? 'true' : undefined}
              aria-label={`${roomAgents.length} agents`}
              onClick={() => {
                selectTab('agents');
                if (isMobile) setMobilePanelOpen(true);
                else setDesktopSideOpen(true);
              }}
            >
              <Bot size={14} aria-hidden="true" /> {roomAgents.length}
            </button>
            <button
              type="button"
              className="groups-icon-button"
              aria-expanded={sideVisible}
              aria-label="Toggle room panel"
              onClick={() => {
                if (isMobile) setMobilePanelOpen((v) => !v);
                else setDesktopSideOpen((v) => !v);
              }}
            >
              <PanelRightOpen size={15} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="groups-transcript" aria-label="Room transcript">
          {messages.map((message) => (
            <article
              key={message.id}
              className="groups-message"
              data-self={message.self ? 'true' : undefined}
            >
              <div className="groups-message__meta">
                {!message.self ? (
                  <span
                    className="groups-author-dot"
                    data-kind={message.kind}
                    data-color={message.color ?? 'sage'}
                    aria-hidden="true"
                  />
                ) : null}
                <span>{message.sender}</span>
                <time>{message.time}</time>
              </div>
              <div
                className="groups-message__body"
                data-assistant={message.kind === 'agent' ? 'true' : undefined}
              >
                {message.body}
              </div>
              <div className="groups-message__actions">
                <button type="button" onClick={() => onAnnounce('Saved as private memory preview')}>
                  <Brain size={12} aria-hidden="true" /> Private
                </button>
                <button type="button" onClick={() => onAnnounce('Suggested for room memory preview')}>
                  <Users size={12} aria-hidden="true" /> Room
                </button>
              </div>
            </article>
          ))}
        </div>

        <footer className="groups-composer">
          <div className="groups-cmp-anchor">
            {activeTrigger ? (
              <ComposerTokenPalette
                open
                kind={activeTrigger.kind}
                query={activeTrigger.query}
                commands={GROUP_ROOM_COMMANDS}
                skills={GROUP_PREVIEW_SKILLS}
                agents={GROUP_MENTION_TARGETS}
                hasTokens={attachedTokens.length > 0}
                hasThread
                highlightedIndex={safeIndex}
                onHighlightChange={setPaletteIndex}
                onSelectCommand={handlePickCommand}
                onSelectSkill={handlePickSkill}
                onSelectAgent={handlePickAgent}
                onSelectContext={() => {}}
                listboxId={listboxId}
              />
            ) : null}
            {pendingAttachments.length > 0 ? (
              <div className="groups-att-row att-chips-row" aria-label="Pending attachments">
                {pendingAttachments.map((att) => (
                  <AttachmentChip
                    key={att.id}
                    attachment={att}
                    onRemove={() =>
                      setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                    }
                  />
                ))}
              </div>
            ) : null}
            {attachedTokens.length > 0 ? (
              <ComposerTokenTray
                tokens={attachedTokens}
                onRemove={(id) => setAttachedTokens((prev) => prev.filter((item) => item.id !== id))}
              />
            ) : null}
            <div className="groups-cmp-pill" data-multiline={composer.includes('\n') ? 'true' : undefined}>
              <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="groups-cmp-add"
                    aria-label="Add files, commands, or mentions"
                    title="Add files & options"
                  >
                    <Plus size={16} strokeWidth={1.65} aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="start" sideOffset={10} className="groups-cmp-menu">
                  <DropdownMenuItem onSelect={() => setPendingAttachments([...INITIAL_GROUP_ATTACHMENTS])}>
                    <Image size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
                    <span>Sample photos</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => insertGlyph('/')}>
                    <Sparkles size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
                    <span>Commands &amp; skills</span>
                    <span className="groups-cmp-menu__hint" aria-hidden="true">/</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => insertGlyph('@')}>
                    <AtSign size={15} strokeWidth={1.65} className="mr-2" aria-hidden="true" />
                    <span>Mention agent or member</span>
                    <span className="groups-cmp-menu__hint" aria-hidden="true">@</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <textarea
                ref={textareaRef}
                rows={1}
                value={composer}
                onChange={(event) => {
                  setComposer(event.target.value);
                  setCaret(event.currentTarget.selectionStart ?? event.target.value.length);
                  setDismissedAt(null);
                  setPaletteIndex(0);
                }}
                onSelect={(event) => {
                  setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length);
                }}
                onKeyDown={handleComposerKeyDown}
                placeholder="Message the room… type / or @"
                aria-label="Message the room"
                aria-expanded={Boolean(activeTrigger)}
                aria-controls={activeTrigger ? listboxId : undefined}
                aria-activedescendant={
                  activeTrigger && paletteEntries.length > 0
                    ? paletteOptionId(listboxId, safeIndex)
                    : undefined
                }
                aria-autocomplete="list"
              />
              <button
                type="button"
                className="groups-cmp-send"
                aria-label="Send message"
                disabled={!composer.trim()}
                onClick={handleSend}
              >
                <ArrowUp size={16} strokeWidth={2.1} aria-hidden="true" />
              </button>
            </div>
          </div>
        </footer>
      </section>

      <aside
        className="groups-side"
        data-open={mobilePanelOpen ? 'true' : undefined}
        style={!desktopSideOpen && !mobilePanelOpen ? { display: 'none' } : undefined}
      >
        <div className="groups-side__tabs" role="tablist" aria-label="Room panels">
          {GROUP_TABS.map((panel) => (
            <button
              key={panel}
              type="button"
              role="tab"
              aria-selected={rightPanel === panel}
              data-active={rightPanel === panel ? 'true' : undefined}
              onClick={() => selectTab(panel)}
            >
              {panelLabels[panel]}
            </button>
          ))}
          <button
            type="button"
            className="groups-side__close"
            aria-label="Close panel"
            onClick={() => {
              setDesktopSideOpen(false);
              setMobilePanelOpen(false);
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        {rightPanel === 'members' ? (
          <div className="groups-panel">
            <div className="groups-panel__header">
              <Users size={16} aria-hidden="true" />
              <h3>Members</h3>
            </div>
            {[
              { id: 'riley', name: 'Riley', role: 'Owner', online: true },
              { id: 'sam', name: 'Sam', role: 'Member', online: true },
              { id: 'maya', name: 'Maya', role: 'Member · invited', online: false },
            ].map((member) => (
              <div key={member.id} className="groups-member-row">
                <span className="groups-presence" data-online={member.online ? 'true' : undefined} />
                <div>
                  <strong>{member.name}</strong>
                  <small>{member.role}</small>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {rightPanel === 'agents' ? (
          <div className="groups-panel">
            <div className="groups-panel__header">
              <Bot size={16} aria-hidden="true" />
              <h3>Agents</h3>
            </div>
            <div className="groups-agent-add">
              <select
                value={addAgentId}
                onChange={(event) => setAddAgentId(event.target.value)}
                aria-label="Agent"
              >
                <option value="">Select agent</option>
                <option value="heron">Heron</option>
                <option value="kestrel">Kestrel</option>
              </select>
              <select
                value={addPolicy}
                onChange={(event) => setAddPolicy(event.target.value as 'owner' | 'members' | 'blocked')}
                aria-label="Mention policy"
              >
                <option value="owner">Owner only</option>
                <option value="members">Members may mention</option>
                <option value="blocked">No summons</option>
              </select>
              <button
                type="button"
                className="groups-chip-button"
                onClick={() => {
                  if (!addAgentId || roomAgents.some((a) => a.id === addAgentId)) return;
                  const label = addAgentId.charAt(0).toUpperCase() + addAgentId.slice(1);
                  const policyLabel =
                    addPolicy === 'owner'
                      ? 'Owner only'
                      : addPolicy === 'blocked'
                        ? 'No summons'
                        : 'Members may mention';
                  setRoomAgents((prev) => [...prev, { id: addAgentId, name: label, color: 'ochre', policy: policyLabel }]);
                  setAddAgentId('');
                }}
              >
                <Plus size={13} aria-hidden="true" /> Add
              </button>
            </div>
            {roomAgents.map((agent) => (
              <div key={agent.id} className="groups-agent-row">
                <div className="groups-agent-dot" data-color={agent.color} />
                <div>
                  <strong>{agent.name}</strong>
                  <small>{agent.policy}</small>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${agent.name}`}
                  onClick={() => setRoomAgents((prev) => prev.filter((a) => a.id !== agent.id))}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {rightPanel === 'presets' ? (
          <div style={{ padding: 14 }}>
            <Suspense fallback={<div className="groups-loading" style={{ padding: 16 }}>Loading presets…</div>}>
              <LazyCirclePresetPicker
                onCreateCircle={async (preset, customTitle) => {
                  onAnnounce(`Created "${customTitle}" (${preset.label}) in preview`);
                }}
              />
            </Suspense>
          </div>
        ) : null}

        {rightPanel === 'cast' || rightPanel === 'sessions' || rightPanel === 'board' ? (
          <Suspense fallback={<div className="groups-loading" style={{ padding: 16 }}>Loading studio…</div>}>
            <LazyCirclePanels
              mode={rightPanel}
              roomId="preview-group-room"
              isManager
              selfUserId="preview-user"
              roomAgents={circleRoomAgents}
              messages={circleRoomMessages}
            />
          </Suspense>
        ) : null}

        {rightPanel === 'memory' ? (
          <div className="groups-panel">
            <div className="groups-panel__header">
              <Brain size={16} aria-hidden="true" />
              <h3>Memory</h3>
            </div>
            {memoryItems.map((item) => (
              <div key={item.id} className="groups-memory-row" data-status={item.status}>
                <small>{item.visibility} · {item.status}</small>
                <p>{item.content}</p>
                {item.status === 'pending' ? (
                  <div className="groups-row-actions">
                    <button
                      type="button"
                      aria-label="Approve memory"
                      onClick={() =>
                        setMemoryItems((prev) =>
                          prev.map((m) => (m.id === item.id ? { ...m, status: 'approved' } : m)),
                        )
                      }
                    >
                      <Check size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Reject memory"
                      onClick={() =>
                        setMemoryItems((prev) =>
                          prev.map((m) => (m.id === item.id ? { ...m, status: 'rejected' } : m)),
                        )
                      }
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {rightPanel === 'settings' ? (
          <div className="groups-panel">
            <div className="groups-panel__header">
              <LinkIcon size={16} aria-hidden="true" />
              <h3>Room</h3>
            </div>
            <div className="groups-invite-box">
              <input
                value={inviteHandle}
                onChange={(event) => setInviteHandle(event.target.value)}
                placeholder="@handle"
                aria-label="Invite handle"
              />
              <button
                type="button"
                className="groups-chip-button"
                onClick={() => {
                  onAnnounce('Preview only — invite link ready');
                  setInviteHandle('');
                }}
              >
                <LinkIcon size={13} aria-hidden="true" /> Invite
              </button>
            </div>
            <button
              type="button"
              className="groups-copy-url"
              onClick={() => onAnnounce('Invite link copied')}
            >
              <Copy size={13} aria-hidden="true" /> polyphonic.chat/join/launch-crew
            </button>
            <button
              type="button"
              className="groups-settings-row"
              onClick={() => setMuted((v) => !v)}
            >
              {muted ? <BellOff size={14} aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}
              {muted ? 'Muted' : 'Notifications on'}
            </button>
            <button
              type="button"
              className="groups-settings-row groups-settings-row--danger"
              onClick={() => onAnnounce('Preview only — stayed in Launch crew')}
            >
              <LogOut size={14} aria-hidden="true" /> Leave room
            </button>
          </div>
        ) : null}
      </aside>
    </div>
  );
}

/* ==========================================================================
 * 6. SETTINGS SUITE (`?screen=settings-suite&sub=general|models|voice|routines|runtime|checks|projects|import`)
 * ========================================================================== */

const FIXED_PAIR_NOW = Date.parse('2026-12-11T09:00:00.000Z');
const SAMPLE_PAIR_CODES = ['482916', '739204', '156842'] as const;

const BACKGROUND_CHECK_ROWS: ReadonlyArray<{
  id: string;
  name: string;
  tone: 'green' | 'amber' | 'idle';
  lastRun: string;
  cadence: string;
  duration: string;
  note?: string;
}> = [
  { id: 'c-1', name: 'Quiet-hour memory reflection', tone: 'green', lastRun: '4m ago', cadence: 'Every 6 hours', duration: '1.8 s' },
  { id: 'c-2', name: 'Morning coastal check-in', tone: 'green', lastRun: '1h ago', cadence: 'Daily · 8:00 AM', duration: '2.4 s' },
  { id: 'c-3', name: 'Shared graph link upkeep', tone: 'green', lastRun: '2h ago', cadence: 'Every 4 hours', duration: '0.9 s' },
  { id: 'c-4', name: 'Inbox summary digest', tone: 'amber', lastRun: '38m ago', cadence: 'Hourly', duration: '9.6 s', note: 'Slow response from upstream feed; succeeded on second attempt with no missed items.' },
  { id: 'c-5', name: 'Weekly memory synthesis', tone: 'idle', lastRun: '4d ago', cadence: 'Sundays · 6:00 PM', duration: '3.1 s' },
];

export function SettingsSuiteAuditScreen({
  sub,
  isMobile,
  onSubChange,
  onAnnounce,
}: AuditCommonProps) {
  const active = normalizeSettingsSuiteSub(sub);

  // General state
  const [register, setRegister] = useState('conversational');
  const [streamReplies, setStreamReplies] = useState(true);
  const [showThinking, setShowThinking] = useState(true);
  const [autoTitle, setAutoTitle] = useState(true);

  // Models state
  const [provider, setProvider] = useState<'openrouter' | 'openai'>('openrouter');
  const [effort, setEffort] = useState<'light' | 'medium' | 'deep'>('medium');
  const [imageModel, setImageModel] = useState('gpt-image-1');

  // Voice state
  const [voiceId, setVoiceId] = useState(ELEVENLABS_VOICES[0].id);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [agentIdDraft, setAgentIdDraft] = useState('agent_01j9coastal7luca42');

  // Routines state
  const [routineName, setRoutineName] = useState('');
  const [routineAgent, setRoutineAgent] = useState('Luca');
  const [routineCadence, setRoutineCadence] = useState('Daily');
  const [routineTime, setRoutineTime] = useState('08:30');
  const [routinePrompt, setRoutinePrompt] = useState('');
  const [routines, setRoutines] = useState([
    {
      id: 'rt-1',
      title: 'Morning coastal check-in',
      agent: 'Luca',
      prompt: 'Gather open threads and one calm focus note for the morning.',
      schedule: 'Daily · 8:00 AM',
      expr: '0 8 * * *',
      enabled: true,
    },
    {
      id: 'rt-2',
      title: 'Weekly memory synthesis',
      agent: 'Anima',
      prompt: 'Review pinned notes from the past seven days and suggest quiet revisions.',
      schedule: 'Sundays · 6:00 PM',
      expr: '0 18 * * 0',
      enabled: true,
    },
  ]);

  // Runtime state
  const [codeIdx, setCodeIdx] = useState(0);

  // Checks state
  const [expandedCheckId, setExpandedCheckId] = useState<string | null>('c-4');

  // Projects state
  const [newProjectName, setNewProjectName] = useState('');
  const [projectTitle, setProjectTitle] = useState('Field notes');
  const [projectDesc, setProjectDesc] = useState(
    'Quiet essays, coastal photo studies, and verified reading references shared across conversations.',
  );

  // Import state
  const [importPlatform, setImportPlatform] = useState<'claude' | 'chatgpt' | 'json'>('claude');

  const currentVoiceName =
    ELEVENLABS_VOICES.find((v) => v.id === voiceId)?.name ?? ELEVENLABS_VOICES[0].name;

  return (
    <div className="poly-sec-scroll flex flex-col flex-1 min-h-0">
      {isMobile ? (
      <nav
        aria-label="Settings preview sections"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: '8px 18px',
          borderBottom: '0.5px solid var(--luca-plate-rule)',
          overflowX: 'auto',
          scrollbarWidth: 'none',
          flex: '0 0 auto',
        }}
      >
        {SETTINGS_SUITE_TABS.map((item) => {
          const isCurrent = item.id === active;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isCurrent ? 'page' : undefined}
              onClick={() => onSubChange(item.id)}
              style={{
                flex: 'none',
                height: 28,
                padding: '0 10px',
                border: 'none',
                borderRadius: 'var(--r-pill)',
                background: isCurrent ? 'hsl(var(--mn-ink) / 0.1)' : 'transparent',
                color: isCurrent ? 'hsl(var(--mn-ink))' : 'hsl(var(--mn-ink-muted))',
                fontFamily: 'var(--font-ui)',
                fontSize: 'var(--text-meta)',
                fontWeight: isCurrent ? 500 : 400,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
      ) : null}

      {active === 'general' ? (
        <div className="poly-sec poly-sec--general">
          <div className="set-head">
            <h1 className="set-head-title">General</h1>
            <p className="set-head-sub">
              Choose how replies sound and how conversations appear as agents respond.
            </p>
          </div>
          <div className="set-body">
            <Section
              number="01"
              name="Register"
              title="Voice & register"
              desc="Sets the default tone for new conversations. Individual residents still keep their own cadence."
            >
              <div className="poly-sec-radio-group" role="radiogroup" aria-label="Voice and register">
                <RadioGroup
                  value={register}
                  onChange={setRegister}
                  options={[
                    { value: 'conversational', label: 'Conversational', hint: 'Warm, plain-language replies. The default.' },
                    { value: 'technical', label: 'Technical', hint: 'Precise, direct answers with extra detail where it counts.' },
                    { value: 'creative', label: 'Creative', hint: 'Open to metaphor, rhythm, and exploratory drafts.' },
                    { value: 'minimal', label: 'Minimal', hint: 'Shortest calm path to a clear answer.' },
                  ]}
                />
              </div>
            </Section>
            <Section number="02" name="Streaming" title="Streaming & display">
              <div className="poly-sec-plate poly-sec-plate--rows">
                <SettingRow
                  label="Stream replies as they write"
                  description="Show each line as it arrives instead of waiting for the full message."
                >
                  <Toggle on={streamReplies} onChange={() => setStreamReplies((v) => !v)} />
                </SettingRow>
                <SettingRow
                  label="Show thinking status"
                  description="Display a quiet status indicator while an agent works through a longer question."
                >
                  <Toggle on={showThinking} onChange={() => setShowThinking((v) => !v)} />
                </SettingRow>
                <SettingRow
                  label="Name new chats automatically"
                  description="Generate a short title after the first exchange so threads stay easy to scan."
                >
                  <Toggle on={autoTitle} onChange={() => setAutoTitle((v) => !v)} />
                </SettingRow>
              </div>
            </Section>
          </div>
        </div>
      ) : null}

      {active === 'models' ? (
        <div className="poly-sec poly-sec--models">
          <div className="set-head">
            <h1 className="set-head-title">Models &amp; keys</h1>
            <p className="set-head-sub">
              Connect a provider key, choose your default reasoning depth, and inspect enabled models.
            </p>
          </div>
          <div className="set-body">
            <Section number="01" name="Connection" title="OpenRouter">
              <div className="provider-connections">
                <div className="openrouter-connection">
                  <div className="or-connection-body">
                    <div className="provider-account-top" style={{ marginBottom: 12 }}>
                      <div>
                        <h3>Connected workspace key</h3>
                        <span className="or-key-preview">sk-or-v1-••••••••94c2</span>
                      </div>
                      <span className="poly-sec-status">
                        <span className="poly-sec-dot poly-sec-dot--ok" aria-hidden="true" />
                        Connected
                      </span>
                    </div>
                    <p>
                      Routes chat requests directly through your OpenRouter balance without exposing your key in the browser.
                    </p>
                    <div className="poly-openrouter-connect" style={{ width: '100%', maxWidth: 280 }}>
                      <button
                        type="button"
                        className="poly-openrouter-connect__btn poly-openrouter-connect__btn--primary"
                        onClick={() => onAnnounce('Preview only — OpenRouter stays connected')}
                      >
                        Reconnect OpenRouter
                      </button>
                      <button
                        type="button"
                        className="poly-openrouter-connect__btn poly-openrouter-connect__btn--ghost"
                        onClick={() => onAnnounce('Preview only — key was not removed')}
                      >
                        Disconnect key
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </Section>

            <Section number="02" name="Defaults" title="Routing & effort">
              <div className="poly-sec-plate poly-sec-plate--rows">
                <SettingRow label="Primary provider" description="Where new replies run when using your own key.">
                  <SegTrack aria-label="Primary provider">
                    {([['openrouter', 'OpenRouter'], ['openai', 'OpenAI']] as const).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={provider === id}
                        tabIndex={provider === id ? 0 : -1}
                        className="poly-seg-btn"
                        onClick={() => setProvider(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </SegTrack>
                </SettingRow>
                <SettingRow label="Reasoning effort" description="Balances reply speed against deeper checks.">
                  <SegTrack aria-label="Reasoning effort">
                    {([['light', 'Light'], ['medium', 'Medium'], ['deep', 'Deep']] as const).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={effort === id}
                        tabIndex={effort === id ? 0 : -1}
                        className="poly-seg-btn"
                        onClick={() => setEffort(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </SegTrack>
                </SettingRow>
                <SettingRow label="Image model" description="Used when generating or revising photographs in chat.">
                  <select
                    aria-label="Image model"
                    className="poly-sec-input"
                    style={{ width: 'auto', minWidth: 180 }}
                    value={imageModel}
                    onChange={(event) => setImageModel(event.target.value)}
                  >
                    <option value="gpt-image-1">GPT Image 1</option>
                    <option value="flux-2-pro">Flux 2 Pro</option>
                    <option value="imagen-4">Imagen 4</option>
                  </select>
                </SettingRow>
              </div>
            </Section>

            <Section number="03" name="Models" title="Available models">
              <div className="poly-sec-plate poly-sec-plate--rows poly-sec-model-list">
                <ModelCard
                  name="Claude Opus 4.7"
                  id="anthropic/claude-opus-4-7"
                  flags={[{ label: 'Reasoning', variant: 'reasoning' }, { label: 'Default' }]}
                  active
                  onToggle={() => {}}
                />
                <ModelCard
                  name="Claude Sonnet 4.6"
                  id="anthropic/claude-sonnet-4.6"
                  flags={[{ label: 'Multimodal', variant: 'multimodal' }]}
                  active
                  onToggle={() => {}}
                />
                <ModelCard
                  name="GPT-5.4"
                  id="openai/gpt-5.4"
                  flags={[{ label: 'Reasoning', variant: 'reasoning' }]}
                  active
                  onToggle={() => {}}
                />
                <ModelCard
                  name="Gemini 3.1 Pro"
                  id="google/gemini-3.1-pro-preview"
                  flags={[{ label: 'Multimodal', variant: 'multimodal' }]}
                  active={false}
                  onToggle={() => {}}
                />
              </div>
            </Section>
          </div>
        </div>
      ) : null}

      {active === 'voice' ? (
        <div className="poly-sec poly-sec--voice">
          <div className="set-head">
            <h1 className="set-head-title">Voice</h1>
            <p className="set-head-sub">
              Pick the spoken voice for replies read aloud and link a default agent for live voice calls.
            </p>
          </div>
          <div className="set-body">
            <Section number="01" name="Connection" title="ElevenLabs">
              <div className="poly-sec-plate poly-sec-plate--rows">
                <SettingRow
                  label="Voice service"
                  description="Connected on the server so your credentials stay private."
                >
                  <span className="poly-sec-status">
                    <span className="poly-sec-dot poly-sec-dot--ok" aria-hidden="true" />
                    Linked
                  </span>
                </SettingRow>
              </div>
            </Section>

            <Section number="02" name="Live voice" title="Conversational agent">
              <div className="poly-sec-plate poly-sec-plate--rows">
                <div className="set-row poly-sec-row-stack">
                  <div className="set-row-copy">
                    <div className="set-row-label">Default Agent ID</div>
                    <div className="set-row-desc">
                      Optional. Used when starting a live voice call from any chat.
                    </div>
                  </div>
                  <div className="poly-sec-inline-form">
                    <input
                      type="text"
                      aria-label="Default Agent ID"
                      className="poly-sec-input poly-sec-input--mono"
                      value={agentIdDraft}
                      onChange={(event) => setAgentIdDraft(event.target.value)}
                      placeholder="agent_xxxxxxxxxxxxxxxxxxxxxxxx"
                      spellCheck={false}
                    />
                    <button
                      type="button"
                      className="set-btn primary"
                      onClick={() => onAnnounce('Saved preview agent ID')}
                    >
                      Save
                    </button>
                  </div>
                </div>
              </div>
            </Section>

            <Section number="03" name="Playback" title="Spoken replies">
              <div className="poly-sec-plate poly-sec-plate--rows">
                <SettingRow
                  label="Read new replies aloud"
                  description="Speak finished assistant messages automatically in quiet mode."
                >
                  <Toggle on={autoSpeak} onChange={() => setAutoSpeak((v) => !v)} />
                </SettingRow>
                <div className="set-row poly-sec-row-stack">
                  <div className="set-row-copy">
                    <div className="set-row-label">Voice — currently {currentVoiceName}</div>
                    <div className="set-row-desc">Select a row to choose the default spoken tone.</div>
                  </div>
                  <VoicePicker value={voiceId} onChange={setVoiceId} />
                </div>
              </div>
            </Section>
          </div>
        </div>
      ) : null}

      {active === 'routines' ? (
        <div className="poly-sec poly-sec--routines">
          <div className="poly-sec-inner">
            <header className="poly-sec-head">
              <h1 className="poly-sec-title">Routines</h1>
              <p className="poly-sec-sub">
                Recurring check-ins and summaries that your residents run on a calm, predictable schedule.
              </p>
            </header>

            <section className="poly-sec-section">
              <div className="poly-sec-label">New routine</div>
              <form
                className="poly-sec-plate poly-sec-plate--pad poly-sec-schedule-composer"
                onSubmit={(event) => {
                  event.preventDefault();
                  const title = routineName.trim();
                  if (!title) return;
                  setRoutines((prev) => [
                    ...prev,
                    {
                      id: `rt-${Date.now()}`,
                      title,
                      agent: routineAgent,
                      prompt: routinePrompt.trim() || 'Send a short calm status note.',
                      schedule: `${routineCadence} · ${routineTime}`,
                      expr: '30 8 * * *',
                      enabled: true,
                    },
                  ]);
                  setRoutineName('');
                  setRoutinePrompt('');
                }}
              >
                <div className="poly-sec-schedule-grid">
                  <input
                    className="poly-sec-input poly-sec-schedule-name"
                    placeholder="Routine name (for example, Friday wrap-up)"
                    aria-label="Routine name"
                    value={routineName}
                    onChange={(event) => setRoutineName(event.target.value)}
                  />
                  <select
                    className="poly-sec-input"
                    aria-label="Agent"
                    value={routineAgent}
                    onChange={(event) => setRoutineAgent(event.target.value)}
                  >
                    <option value="Luca">Luca</option>
                    <option value="Anima">Anima</option>
                    <option value="Heron">Heron</option>
                  </select>
                  <select
                    className="poly-sec-input"
                    aria-label="Cadence"
                    value={routineCadence}
                    onChange={(event) => setRoutineCadence(event.target.value)}
                  >
                    <option value="Daily">Daily</option>
                    <option value="Weekdays">Weekdays</option>
                    <option value="Weekly">Weekly</option>
                  </select>
                  <input
                    type="time"
                    className="poly-sec-input"
                    aria-label="Time of day"
                    value={routineTime}
                    onChange={(event) => setRoutineTime(event.target.value)}
                  />
                </div>
                <textarea
                  className="poly-sec-textarea"
                  rows={2}
                  placeholder="What should they check or write each time this runs?"
                  aria-label="Routine instructions"
                  value={routinePrompt}
                  onChange={(event) => setRoutinePrompt(event.target.value)}
                />
                <div className="poly-sec-schedule-submit">
                  <button type="submit" className="poly-sec-btn-primary">
                    <Plus size={14} aria-hidden="true" />
                    Add routine
                  </button>
                </div>
              </form>
            </section>

            <section className="poly-sec-section">
              <div className="poly-sec-label">
                Scheduled tasks <span className="poly-sec-count">{routines.length}</span>
              </div>
              <div className="poly-sec-plate poly-sec-plate--rows">
                {routines.map((row) => (
                  <div key={row.id} className="poly-sec-schedule-row">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h3 className="poly-sec-schedule-row-title">
                        <span
                          className={`poly-sec-dot ${row.enabled ? 'poly-sec-dot--ok' : 'poly-sec-dot--idle'}`}
                          aria-hidden="true"
                        />
                        {row.title}
                      </h3>
                      <p className="poly-sec-schedule-row-prompt">{row.prompt}</p>
                      <div className="poly-sec-schedule-row-meta">
                        <span>{row.agent}</span>
                        <span>{row.schedule}</span>
                        <span className="poly-sec-schedule-row-expr">{row.expr}</span>
                      </div>
                    </div>
                    <div className="poly-sec-schedule-row-actions">
                      <button
                        type="button"
                        className="poly-sec-icon-btn"
                        aria-label={row.enabled ? `Pause ${row.title}` : `Resume ${row.title}`}
                        onClick={() =>
                          setRoutines((prev) =>
                            prev.map((item) =>
                              item.id === row.id ? { ...item, enabled: !item.enabled } : item,
                            ),
                          )
                        }
                      >
                        {row.enabled ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                      </button>
                      <button
                        type="button"
                        className="poly-sec-icon-btn poly-sec-icon-btn--danger"
                        aria-label={`Remove ${row.title}`}
                        onClick={() => setRoutines((prev) => prev.filter((item) => item.id !== row.id))}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      ) : null}

      {active === 'runtime' ? (
        <div className="poly-sec poly-sec--runtime">
          <div className="set-head">
            <h1 className="set-head-title">Local runtime</h1>
            <p className="set-head-sub">
              Run agents on your own machine. Install Polyphonic Bridge, pair this device, and check connected runtimes.
            </p>
          </div>
          <div className="set-body">
            <Section
              number="01"
              name="Install"
              title="Polyphonic Bridge"
              desc="One command installs the bridge on macOS, Linux, and WSL."
            >
              <div className="poly-sec-code">
                <SettingsCodeBlock code="curl -fsSL https://get.polyphonic.dev/bridge | sh" prompt="$" />
              </div>
            </Section>

            <Section
              number="02"
              name="Pair"
              title="Pair this device"
              desc="Enter this one-time code in your bridge terminal. Codes expire after ten minutes."
            >
              <div className="poly-sec-pair">
                <PairCodeDisplay
                  code={SAMPLE_PAIR_CODES[codeIdx]}
                  expiresAt={FIXED_PAIR_NOW + 9 * 60_000 + 42_000}
                  now={FIXED_PAIR_NOW}
                  onIssue={() => {
                    setCodeIdx((prev) => (prev + 1) % SAMPLE_PAIR_CODES.length);
                    onAnnounce('Issued new preview pairing code');
                  }}
                />
              </div>
            </Section>

            <Section number="03" name="Devices" title="Connected runtimes">
              <div className="poly-sec-plate poly-sec-plate--rows poly-sec-devices">
                <DeviceRow
                  name="MacBook Pro"
                  platform="macOS · Apple M4 Max"
                  lastSeen="just now"
                  status="online"
                  version="0.5.0"
                  isDefault
                />
              </div>
            </Section>
          </div>
        </div>
      ) : null}

      {active === 'checks' ? (
        <div className="poly-sec poly-sec--checks">
          <div className="set-head">
            <h1 className="set-head-title">Background checks</h1>
            <p className="set-head-sub">
              Scheduled agent tasks and background runs, refreshed every 30 seconds.
            </p>
          </div>
          <div className="set-body">
            <div className="poly-sec-plate poly-sec-checks-summary">
              {[
                { key: 'green', label: 'Healthy', value: 6 },
                { key: 'amber', label: 'Attention', value: 1 },
                { key: 'red', label: 'Failed', value: 0 },
                { key: 'idle', label: 'Idle', value: 2 },
              ].map((tile) => (
                <div key={tile.key} className="poly-sec-checks-metric">
                  <div className="poly-sec-checks-metric-head">
                    <span className={`poly-sec-dot poly-sec-dot--${tile.key}`} aria-hidden="true" />
                    <span>{tile.label}</span>
                  </div>
                  <div className="poly-sec-checks-metric-val">{tile.value}</div>
                </div>
              ))}
            </div>

            <div className="poly-sec-plate poly-sec-plate--rows">
              {BACKGROUND_CHECK_ROWS.map((row) => {
                const open = expandedCheckId === row.id;
                return (
                  <div key={row.id} className="poly-sec-check-row">
                    <div className="poly-sec-check-head">
                      <span className={`poly-sec-dot poly-sec-dot--${row.tone}`} aria-hidden="true" />
                      <span className="poly-sec-check-name">{row.name}</span>
                      <span className="poly-sec-check-time">{row.lastRun}</span>
                    </div>
                    <div className="poly-sec-check-meta">
                      <span>{row.cadence}</span>
                      <span>Duration {row.duration}</span>
                    </div>
                    {row.note ? (
                      <div className="poly-sec-check-err-wrap">
                        <button
                          type="button"
                          className="poly-sec-check-err-btn"
                          aria-expanded={open}
                          onClick={() => setExpandedCheckId(open ? null : row.id)}
                        >
                          {open ? 'Hide note' : 'View note'}
                          <ChevronDown
                            size={12}
                            aria-hidden="true"
                            style={{ marginLeft: 4, transform: open ? 'rotate(180deg)' : undefined }}
                          />
                        </button>
                        {open ? <pre className="poly-sec-check-error">{row.note}</pre> : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {active === 'projects' ? (
        <div className="poly-sec poly-sec--projects">
          <div className="poly-sec-inner poly-sec-inner--projects">
            <header className="poly-sec-projects-head">
              <div>
                <h1 className="poly-sec-title">Projects</h1>
                <p className="poly-sec-sub">Group related conversations and keep one short brief beside them.</p>
              </div>
              <button
                type="button"
                className="btn-primary"
                onClick={() => onAnnounce('Ready to create a project')}
              >
                <Plus size={14} aria-hidden="true" />
                <span>New project</span>
              </button>
            </header>

            <section className="poly-sec-plate poly-sec-plate--pad poly-sec-project-create">
              <label className="poly-sec-field-label" htmlFor="audit-new-project-name">
                Project name
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="audit-new-project-name"
                  className="poly-sec-input"
                  value={newProjectName}
                  onChange={(event) => setNewProjectName(event.target.value)}
                  placeholder="Product launch, winter essay, reading list…"
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Clear name"
                  onClick={() => setNewProjectName('')}
                >
                  <X size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Create project"
                  disabled={!newProjectName.trim()}
                  onClick={() => {
                    setProjectTitle(newProjectName.trim());
                    setNewProjectName('');
                  }}
                >
                  <Plus size={15} aria-hidden="true" />
                </button>
              </div>
            </section>

            <div className="flex flex-col gap-4">
              <section className="poly-sec-plate poly-sec-plate--pad">
                <div className="poly-sec-project-card-head">
                  <div style={{ minWidth: 0 }}>
                    <div className="poly-sec-label" style={{ marginBottom: 0 }}>Project brief</div>
                    <h2 className="poly-sec-project-card-title">{projectTitle}</h2>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Archive project"
                      onClick={() => onAnnounce('Preview only — project stays active')}
                    >
                      <Archive size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => onAnnounce(`Saved ${projectTitle}`)}
                    >
                      <Save size={14} aria-hidden="true" />
                      <span>Save</span>
                    </button>
                  </div>
                </div>
                <div className="grid gap-3.5">
                  <label className="grid gap-1.5">
                    <span className="poly-sec-field-label" style={{ marginBottom: 0 }}>Name</span>
                    <input
                      className="poly-sec-input"
                      value={projectTitle}
                      onChange={(event) => setProjectTitle(event.target.value)}
                    />
                  </label>
                  <label className="grid gap-1.5">
                    <span className="poly-sec-field-label" style={{ marginBottom: 0 }}>Description</span>
                    <textarea
                      rows={2}
                      className="poly-sec-textarea"
                      value={projectDesc}
                      onChange={(event) => setProjectDesc(event.target.value)}
                    />
                  </label>
                </div>
              </section>

              <section className="poly-sec-plate poly-sec-plate--pad">
                <div className="poly-sec-label">
                  Threads in project <span className="poly-sec-count">4</span>
                </div>
                <div className="poly-sec-thread-list">
                  {[
                    { id: 'pt-1', title: 'Coastal photo studies', date: 'Dec 11, 2026' },
                    { id: 'pt-2', title: 'Field notes — week 49', date: 'Dec 10, 2026' },
                    { id: 'pt-3', title: 'Living ink study', date: 'Dec 8, 2026' },
                    { id: 'pt-4', title: 'Reading list for winter', date: 'Dec 5, 2026' },
                  ].map((thread) => (
                    <div key={thread.id} className="poly-sec-thread-row">
                      <button
                        type="button"
                        className="poly-sec-thread-open"
                        onClick={() => onAnnounce(`Selected ${thread.title}`)}
                      >
                        <span className="poly-sec-thread-title">{thread.title}</span>
                        <span className="poly-sec-thread-date">{thread.date}</span>
                      </button>
                      <button
                        type="button"
                        className="poly-sec-thread-action"
                        data-action="remove"
                        onClick={() => onAnnounce(`Preview only — kept ${thread.title}`)}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </div>
      ) : null}

      {active === 'import' ? (
        <div className="poly-sec poly-sec--import">
          <div className="poly-sec-inner">
            <header className="poly-sec-head">
              <h1 className="poly-sec-title">Import &amp; export</h1>
              <p className="poly-sec-sub">
                Bring past conversations into Polyphonic from another archive without leaving your current workspace.
              </p>
            </header>

            <section className="poly-sec-section">
              <div className="poly-sec-label">Source format</div>
              <div
                role="radiogroup"
                aria-label="Import source"
                style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}
              >
                {([
                  { id: 'claude', code: 'CL', name: 'Claude', hint: 'Export ZIP or JSON' },
                  { id: 'chatgpt', code: 'GPT', name: 'ChatGPT', hint: 'conversations.json' },
                  { id: 'json', code: 'JSON', name: 'Local JSON', hint: 'Polyphonic archive' },
                ] as const).map((tile) => {
                  const selected = importPlatform === tile.id;
                  return (
                    <button
                      key={tile.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setImportPlatform(tile.id)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: 8,
                        padding: 14,
                        border: selected ? '1px solid hsl(var(--mn-border-strong))' : 'none',
                        borderRadius: 'var(--r-card)',
                        background: selected ? 'var(--luca-plate-hover)' : 'var(--luca-plate-fill)',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <span className="poly-sec-import-badge">{tile.code}</span>
                      <div>
                        <div style={{ fontSize: 'var(--text-ui)', fontWeight: 500, color: 'hsl(var(--mn-ink))' }}>
                          {tile.name}
                        </div>
                        <div style={{ fontSize: 'var(--text-meta)', color: 'hsl(var(--mn-ink-faint))', marginTop: 2 }}>
                          {tile.hint}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="poly-sec-section">
              <div className="poly-sec-label">Archive file</div>
              <div
                className="poly-sec-dropzone"
                role="button"
                tabIndex={0}
                onClick={() => onAnnounce('File upload is disabled in offline preview')}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onAnnounce('File upload is disabled in offline preview');
                  }
                }}
              >
                <Upload size={18} strokeWidth={1.65} style={{ margin: '0 auto 10px', color: 'hsl(var(--mn-ink-faint))' }} aria-hidden="true" />
                <div style={{ fontSize: 'var(--text-ui)', fontWeight: 500, color: 'hsl(var(--mn-ink))' }}>
                  Drop your archive here, or choose a file
                </div>
                <p className="poly-sec-caption" style={{ marginTop: 4 }}>
                  Supports ZIP and JSON exports up to 250 MB.
                </p>
              </div>
            </section>

            <section className="poly-sec-section">
              <div className="poly-sec-label">Import history</div>
              <div className="poly-sec-plate poly-sec-plate--rows">
                {[
                  { id: 'imp-1', badge: 'CL', date: 'Dec 9, 2026', time: '4:18 PM', meta: ['142 conversations', '38 memories', '18.4 MB', '42s'], tone: 'ok', status: 'Completed' },
                  { id: 'imp-2', badge: 'GPT', date: 'Dec 11, 2026', time: '8:55 AM', meta: ['64 conversations', '11.2 MB'], tone: 'warn', status: 'Indexing' },
                  { id: 'imp-3', badge: 'JSON', date: 'Nov 28, 2026', time: '11:02 AM', meta: ['412 KB'], tone: 'err', status: 'Unreadable file' },
                ].map((imp) => (
                  <div key={imp.id} className="poly-sec-import-row">
                    <div className="poly-sec-import-badge">{imp.badge}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                        <span className="poly-sec-tabular" style={{ fontSize: 'var(--text-ui)', color: 'hsl(var(--mn-ink))', fontWeight: 500 }}>
                          {imp.date}
                        </span>
                        <span className="poly-sec-tabular" style={{ fontSize: 'var(--text-meta)', color: 'hsl(var(--mn-ink-faint))' }}>
                          {imp.time}
                        </span>
                      </div>
                      <div
                        className="poly-sec-tabular"
                        style={{
                          fontSize: 'var(--text-meta)',
                          color: 'hsl(var(--mn-ink-muted))',
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: '2px 10px',
                          marginTop: 2,
                        }}
                      >
                        {imp.meta.map((part) => (
                          <span key={part}>{part}</span>
                        ))}
                      </div>
                    </div>
                    <span className={`poly-sec-status${imp.tone === 'err' ? ' poly-sec-status--err' : ''}`}>
                      <span className={`poly-sec-dot poly-sec-dot--${imp.tone}`} aria-hidden="true" />
                      {imp.status}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      ) : null}
      {active === 'connected' ? (
        <Suspense fallback={<div style={{ padding: 24 }}>Loading connected apps…</div>}>
          <LazyConnectedAppsView
            apps={[
              {
                clientId: 'cursor-preview',
                name: 'Cursor',
                from: 'anysphere.cursor-mcp',
                companions: ['Luca', 'Anima'],
                connectedAt: '2026-12-18T14:00:00.000Z',
                lastUsed: '2026-12-20T09:10:00.000Z',
              },
            ]}
            loadError={false}
            removingId={null}
            time="09:41"
            confirming={null}
            onAsk={(app) => onAnnounce(`Preview disconnect for ${app.name}`)}
            onCancel={() => undefined}
            onDisconnect={() => undefined}
          />
        </Suspense>
      ) : null}
    </div>
  );
}

/* ==========================================================================
 * 7. RICH PROSE & OVERLAYS (`?screen=rich-overlays&overlay=canvas|palette|voice|permission|dialog|notice`)
 * ========================================================================== */

const SAMPLE_TS_CODE = `export interface SurfaceTone {
  name: string;
  canvasLuminance: number;
  raisedDelta: number;
}

export function surfaceStep(tone: SurfaceTone, depth = 1): number {
  const clamped = Math.max(0, Math.min(3, depth));
  // Pure neutral progression keeps chrome quieter than prose.
  return Number((tone.canvasLuminance + tone.raisedDelta * clamped).toFixed(3));
}`;

const SAMPLE_ARTIFACT: Artifact = {
  id: 'preview-artifact-surface-notes',
  user_id: 'preview-user',
  thread_id: 'preview-audit-thread',
  source_message_id: 'preview-msg-1',
  kind: 'markdown',
  title: 'Winter surface notes',
  version: 2,
  parent_artifact_id: null,
  created_at: '2026-12-11T08:40:00.000Z',
  content: [
    '### Restraint checklist',
    '',
    'Keep each surface calm across bright paper daylight and matte black dark rooms:',
    '',
    '- Separate chrome using quiet neutral steps before introducing dividers.',
    '- Keep inline labels in natural sentence case with tabular numbers for counts.',
    '- Reserve color accents for live connection health, warnings, and destructive actions.',
  ].join('\n'),
};

const SAMPLE_COUNCIL_TRACE: CouncilTrace = {
  kind: 'council_v2',
  verdict: 'diverge',
  proposers: [
    {
      character: 'luca',
      content: 'Start with a single lead frame so the viewer settles into the coastal palette before comparing three variations side by side.',
    },
    {
      character: 'anima',
      content: 'Open straight on the three-frame contact strip — the contrast between cool wet basalt and warm sunlit linen tells the story immediately.',
    },
    {
      character: 'vektor',
      content: 'Lead with the single frame on narrow phone screens and keep the grouped strip for desktop where horizontal comparison needs zero scrolling.',
    },
  ],
};

const AUDIT_SUB_AGENTS: Record<string, SubAgent> = {
  'audit-sa-1': {
    id: 'audit-sa-1',
    family: 'v1',
    parentAgent: 'luca',
    task: 'Checking Nature 2023 citation metadata',
    state: 'active',
    startedAt: FIXED_PAIR_NOW - 14_000,
    endedAt: null,
    progress: 68,
    source: 'local',
    threadId: 'preview-audit-thread',
  },
  'audit-sa-2': {
    id: 'audit-sa-2',
    family: 'v2',
    parentAgent: 'luca',
    task: 'Comparing table widths at 390 px',
    state: 'complete',
    startedAt: FIXED_PAIR_NOW - 32_000,
    endedAt: FIXED_PAIR_NOW - 8_000,
    progress: 100,
    source: 'local',
    threadId: 'preview-audit-thread',
  },
  'audit-sa-3': {
    id: 'audit-sa-3',
    family: 'v3',
    parentAgent: 'luca',
    task: 'Drafting short follow-up summary',
    state: 'queued',
    startedAt: null,
    endedAt: null,
    progress: 0,
    source: 'local',
    threadId: 'preview-audit-thread',
  },
};

const SAMPLE_BROWSER_SESSION: BrowserSession = {
  id: 'audit-browser-1',
  agent: 'luca',
  url: 'https://nature.com/articles/octopus-active-sleep',
  status: 'live',
  cursor: { x: 58, y: 42 },
  actions: [
    { id: 'ba-1', ts: '2026-12-11T15:18:04Z', status: 'success', text: 'Opened peer-reviewed sleep study summary' },
    { id: 'ba-2', ts: '2026-12-11T15:18:09Z', status: 'success', text: 'Located Figure 2 chromatophore transition timings' },
    { id: 'ba-3', ts: '2026-12-11T15:18:14Z', status: 'success', text: 'Verified publication year and author list' },
    { id: 'ba-4', ts: '2026-12-11T15:18:19Z', status: 'pending', text: 'Reading supplementary methods paragraph' },
  ],
};

interface PaletteSeedItem {
  id: string;
  scope: Exclude<Scope, 'all'>;
  groupLabel: string;
  title: string;
  subtitle: string;
  glyph: PaletteResult['glyph'];
  hint?: string;
}

const PALETTE_SEED_ITEMS: readonly PaletteSeedItem[] = [
  { id: 'p-1', scope: 'threads', groupLabel: 'Chats', title: 'Coastal photo studies', subtitle: 'Luca · Updated 4m ago', glyph: 'thread', hint: 'Open' },
  { id: 'p-2', scope: 'threads', groupLabel: 'Chats', title: 'Coastal ink notes', subtitle: 'Field notes · 11m ago', glyph: 'thread' },
  { id: 'p-3', scope: 'memory', groupLabel: 'Memory', title: 'Quiet coastal mornings hold clearer focus', subtitle: 'Luca · Standing note', glyph: 'memory' },
  { id: 'p-4', scope: 'files', groupLabel: 'Files', title: 'coast-dawn.jpg', subtitle: '347 KB · JPEG', glyph: 'file' },
  { id: 'p-5', scope: 'settings', groupLabel: 'Settings', title: 'Appearance & palettes', subtitle: 'Black, Paper, Alabaster, Studio Paper', glyph: 'setting', hint: '⌘,' },
  { id: 'p-6', scope: 'settings', groupLabel: 'Settings', title: 'Background checks', subtitle: '6 healthy · 1 attention', glyph: 'setting' },
];

function computeMatchRanges(title: string, query: string): [number, number][] | undefined {
  const clean = query.trim().toLowerCase();
  if (!clean) return undefined;
  const idx = title.toLowerCase().indexOf(clean);
  if (idx < 0) return undefined;
  return [[idx, idx + clean.length]];
}

const OVERLAY_BUTTONS: ReadonlyArray<{ id: RichOverlayKind; label: string }> = [
  { id: 'canvas', label: 'Canvas' },
  { id: 'palette', label: 'Search ⌘K' },
  { id: 'voice', label: 'Voice call' },
  { id: 'permission', label: 'Permission' },
  { id: 'dialog', label: 'Dialog + notice' },
];

export function RichOverlaysAuditScreen({
  overlay,
  isMobile,
  onOverlayChange,
  onNavigate,
  onAnnounce,
}: AuditCommonProps) {
  const activeOverlay: RichOverlayKind | null =
    overlay === 'canvas' ||
    overlay === 'palette' ||
    overlay === 'voice' ||
    overlay === 'permission' ||
    overlay === 'dialog' ||
    overlay === 'notice'
      ? overlay
      : null;

  const [permStatus, setPermStatus] = useState<'pending' | 'approved' | 'denied'>('pending');
  const [canvasView, setCanvasView] = useState<'preview' | 'code'>('preview');
  const [canvasWidth, setCanvasWidth] = useState(440);
  const [paletteQuery, setPaletteQuery] = useState('coastal');
  const [paletteScope, setPaletteScope] = useState<Scope>('all');
  const [highlightedId, setHighlightedId] = useState<string | null>('p-1');
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const chatViewRef = useRef<HTMLDivElement | null>(null);
  const paletteInputRef = useRef<HTMLInputElement | null>(null);

  // Seed deterministic local sub-agents for SubAgentRow and restore on unmount.
  useLayoutEffect(() => {
    const prev = useSubAgentStore.getState();
    useSubAgentStore.setState({
      agents: AUDIT_SUB_AGENTS,
      pendingCancel: null,
      overlayOpenForParent: null,
      openOverlay: (_parent, selectedId) => {
        onAnnounce(`Inspected helper ${selectedId ?? ''}`.trim());
      },
    });
    return () => {
      useSubAgentStore.setState({
        agents: prev.agents,
        pendingCancel: prev.pendingCancel,
        overlayOpenForParent: prev.overlayOpenForParent,
        openOverlay: prev.openOverlay,
      });
    };
  }, [onAnnounce]);

  // Connect real ArtifactChip click to the offline canvas overlay cleanly.
  useLayoutEffect(() => {
    const prev = useCanvasStore.getState();
    useCanvasStore.setState({
      isOpen: activeOverlay === 'canvas',
      activeArtifactId: activeOverlay === 'canvas' ? SAMPLE_ARTIFACT.id : null,
      open: () => onOverlayChange('canvas'),
      close: () => onOverlayChange(null),
    });
    return () => {
      useCanvasStore.setState({
        isOpen: prev.isOpen,
        activeArtifactId: prev.activeArtifactId,
        open: prev.open,
        close: prev.close,
      });
    };
  }, [activeOverlay, onOverlayChange]);

  // Drive the real PermissionModal store whenever `?overlay=permission` is active.
  useEffect(() => {
    const store = usePermissionModalStore.getState();
    if (activeOverlay !== 'permission') {
      if (store.active) store.dismiss(false);
      return undefined;
    }
    store.requestDestructive({
      title: 'Archive 3 inactive drafts?',
      subtitle: 'Luca asked to move three older drafts out of Field notes. Nothing is permanently removed.',
      affected: [
        { label: 'Field notes / october-outline.md', destructive: true },
        { label: 'Field notes / color-test-v1.md', destructive: true },
        { label: 'Field notes / open-links.md' },
      ],
      confirmLabel: 'Archive drafts',
      onConfirm: () => {
        onAnnounce('Preview only — drafts kept in place');
        onOverlayChange(null);
      },
      onCancel: () => onOverlayChange(null),
    });
    return () => {
      usePermissionModalStore.setState({ active: null });
    };
  }, [activeOverlay, onAnnounce, onOverlayChange]);

  // Focus filter input when the Spotlight palette opens.
  useEffect(() => {
    if (activeOverlay === 'palette') {
      window.requestAnimationFrame(() => paletteInputRef.current?.focus());
    }
    if (activeOverlay === 'dialog' || activeOverlay === 'notice') {
      setNoticeDismissed(false);
    }
  }, [activeOverlay]);

  // Escape closes canvas, palette, and voice overlays cleanly.
  useEffect(() => {
    if (activeOverlay !== 'canvas' && activeOverlay !== 'palette' && activeOverlay !== 'voice') {
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onOverlayChange(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeOverlay, onOverlayChange]);

  const startCanvasResize = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const container = chatViewRef.current;
    document.body.setAttribute('data-canvas-resizing', '1');
    let nextW = canvasWidth;
    const onMove = (moveEvent: MouseEvent) => {
      const rightEdge = container ? container.getBoundingClientRect().right : window.innerWidth;
      nextW = Math.max(CANVAS_MIN_WIDTH, Math.min(CANVAS_MAX_WIDTH, rightEdge - moveEvent.clientX));
      container?.style.setProperty('--canvas-w', `${nextW}px`);
    };
    const onUp = () => {
      document.body.removeAttribute('data-canvas-resizing');
      setCanvasWidth(nextW);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [canvasWidth]);

  const paletteGroups = useMemo(() => {
    const clean = paletteQuery.trim().toLowerCase();
    const map = new Map<string, PaletteResult[]>();
    for (const item of PALETTE_SEED_ITEMS) {
      if (paletteScope !== 'all' && item.scope !== paletteScope) continue;
      if (
        clean &&
        !item.title.toLowerCase().includes(clean) &&
        !item.subtitle.toLowerCase().includes(clean)
      ) {
        continue;
      }
      const list = map.get(item.groupLabel) ?? [];
      list.push({
        id: item.id,
        scope: item.scope,
        title: item.title,
        subtitle: item.subtitle,
        glyph: item.glyph,
        hint: item.hint,
        matches: computeMatchRanges(item.title, paletteQuery),
        onActivate: () => {
          onAnnounce(`Opened ${item.title}`);
          onOverlayChange(null);
        },
      });
      map.set(item.groupLabel, list);
    }
    return Array.from(map.entries()).map(([label, items]) => ({ label, items }));
  }, [paletteQuery, paletteScope, onAnnounce, onOverlayChange]);

  const flatPaletteIds = useMemo(
    () => paletteGroups.flatMap((g) => g.items.map((item) => item.id)),
    [paletteGroups],
  );
  const safeHighlightId =
    highlightedId && flatPaletteIds.includes(highlightedId)
      ? highlightedId
      : (flatPaletteIds[0] ?? null);

  const voiceState = voiceMuted ? 'muted' : 'listening';
  const showShellNotice = (activeOverlay === 'dialog' || activeOverlay === 'notice') && !noticeDismissed;

  return (
    <div
      ref={chatViewRef}
      className="chat-view flex flex-col flex-1 min-h-0 overflow-hidden"
      data-canvas-open={activeOverlay === 'canvas' ? 'true' : undefined}
      style={{
        position: 'relative',
        ['--canvas-w' as string]: `${canvasWidth}px`,
      }}
    >
      <div
        className="flex-1 overflow-y-auto"
        style={{ padding: isMobile ? '16px 16px 124px' : '24px 28px 96px', scrollbarWidth: 'none' }}
      >
        <div
          style={{
            maxWidth: '39rem',
            margin: '0 auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
            minWidth: 0,
          }}
        >
          <div
            role="toolbar"
            aria-label="Overlay previews"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 6,
              paddingBottom: 12,
              borderBottom: '0.5px solid var(--luca-plate-rule)',
            }}
          >
            {OVERLAY_BUTTONS.map((btn) => {
              const pressed = activeOverlay === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => onOverlayChange(pressed ? null : btn.id)}
                  style={{
                    height: 28,
                    padding: '0 11px',
                    border: 'none',
                    borderRadius: 'var(--r-pill)',
                    background: pressed ? 'hsl(var(--mn-ink))' : 'hsl(var(--mn-ink) / 0.065)',
                    color: pressed ? 'hsl(var(--mn-surface))' : 'hsl(var(--mn-ink-muted))',
                    fontFamily: 'var(--font-ui)',
                    fontSize: 'var(--text-meta)',
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          <article className="rich-body luca-reading">
            <h2>Surface parity across light and dark</h2>
            <p>
              Each elevation step calls <code>surfaceStep(tone, depth)</code> so controls stay quieter than conversation prose. Press <kbd>⌘K</kbd> anytime to search threads, saved memories, or settings without leaving the page.
            </p>
            <blockquote>
              <p>
                A quiet surface lets the writing carry contrast on its own, whether viewed in bright morning daylight or a dark room at night.
              </p>
            </blockquote>

            <table>
              <thead>
                <tr>
                  <th>Palette</th>
                  <th>Mode</th>
                  <th>Canvas</th>
                  <th>Raised</th>
                  <th>Read ratio</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Black</td>
                  <td>Dark</td>
                  <td>0.000</td>
                  <td>0.043</td>
                  <td>16.4 : 1</td>
                </tr>
                <tr>
                  <td>Paper</td>
                  <td>Light</td>
                  <td>0.968</td>
                  <td>0.937</td>
                  <td>13.8 : 1</td>
                </tr>
                <tr>
                  <td>Alabaster</td>
                  <td>Light</td>
                  <td>0.980</td>
                  <td>0.949</td>
                  <td>14.9 : 1</td>
                </tr>
                <tr>
                  <td>Studio Paper</td>
                  <td>Light</td>
                  <td>0.953</td>
                  <td>0.918</td>
                  <td>13.1 : 1</td>
                </tr>
              </tbody>
            </table>

            <CodeBlock lang="typescript" source={SAMPLE_TS_CODE} />
          </article>

          <div>
            <SubAgentRow parentAgent="luca" threadId="preview-audit-thread" />
            <ArtifactChip artifact={SAMPLE_ARTIFACT} />
            <ArtifactCard artifact={SAMPLE_ARTIFACT} />
          </div>

          <CouncilPanel trace={SAMPLE_COUNCIL_TRACE} />

          <BrowserCard session={SAMPLE_BROWSER_SESSION} />

          <div>
            <PermissionInline
              agent="luca"
              title="Save citation note to Field notes"
              body={
                <>
                  Luca would like to append the verified <strong>Nature (2023)</strong> sleep study entry to <code>field-notes/winter-essay.md</code>.
                </>
              }
              details="write · field-notes/winter-essay.md (+4 lines)"
              status={permStatus}
              onApprove={() => setPermStatus('approved')}
              onDeny={() => setPermStatus('denied')}
            />
            {permStatus !== 'pending' ? (
              <button
                type="button"
                onClick={() => setPermStatus('pending')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: '2px 4px',
                  fontFamily: 'var(--font-ui)',
                  fontSize: 'var(--text-meta)',
                  color: 'hsl(var(--mn-ink-faint))',
                  textDecoration: 'underline',
                  cursor: 'pointer',
                }}
              >
                Reset permission prompt
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {activeOverlay === 'canvas' ? (
        <aside className="canvas-pane" aria-label="Artifact canvas">
          <div
            className="canvas-resize-handle"
            onMouseDown={startCanvasResize}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize canvas"
          />
          <div className="canvas-pane-inner">
            <ArtifactRenderer
              artifact={SAMPLE_ARTIFACT}
              fill
              view={canvasView}
              onViewChange={setCanvasView}
              onClose={() => onOverlayChange(null)}
              inCanvas
            />
          </div>
        </aside>
      ) : null}

      {activeOverlay === 'palette' && typeof document !== 'undefined'
        ? createPortal(
            <>
              <div
                className="palette-backdrop"
                data-open="true"
                onClick={() => onOverlayChange(null)}
              />
              <div
                className="palette"
                data-open="true"
                role="dialog"
                aria-modal="true"
                aria-label="Quick search"
              >
                <div className="palette-search">
                  <Search className="palette-search-icon" aria-hidden="true" />
                  <input
                    ref={paletteInputRef}
                    type="text"
                    className="palette-search-input"
                    value={paletteQuery}
                    onChange={(event) => setPaletteQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (flatPaletteIds.length === 0) return;
                      const idx = safeHighlightId ? flatPaletteIds.indexOf(safeHighlightId) : 0;
                      if (event.key === 'ArrowDown') {
                        event.preventDefault();
                        setHighlightedId(flatPaletteIds[(idx + 1) % flatPaletteIds.length]);
                      } else if (event.key === 'ArrowUp') {
                        event.preventDefault();
                        setHighlightedId(flatPaletteIds[(idx - 1 + flatPaletteIds.length) % flatPaletteIds.length]);
                      }
                    }}
                    placeholder="Search chats, memories, files, or settings…"
                    aria-label="Search chats, memories, files, or settings"
                  />
                  <button
                    type="button"
                    className="palette-esc-chip"
                    onClick={() => onOverlayChange(null)}
                  >
                    Esc
                  </button>
                </div>
                <div className="palette-scopes" role="tablist" aria-label="Search scope">
                  {([
                    { id: 'all', label: 'All' },
                    { id: 'threads', label: 'Chats' },
                    { id: 'memory', label: 'Memory' },
                    { id: 'files', label: 'Files' },
                    { id: 'settings', label: 'Settings' },
                  ] as const).map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      role="tab"
                      className="palette-scope"
                      aria-selected={paletteScope === sc.id}
                      data-active={paletteScope === sc.id ? 'true' : undefined}
                      onClick={() => setPaletteScope(sc.id)}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
                <PaletteResults
                  groups={paletteGroups}
                  highlightedId={safeHighlightId}
                  query={paletteQuery}
                  onHover={setHighlightedId}
                  onActivate={(result) => result.onActivate()}
                />
                <div className="palette-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div className="palette-footer-group palette-footer-hints" style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span><kbd className="palette-footer-kbd">↑↓</kbd>Move</span>
                    <span><kbd className="palette-footer-kbd">↵</kbd>Open</span>
                  </div>
                  <span>{flatPaletteIds.length} {flatPaletteIds.length === 1 ? 'result' : 'results'}</span>
                </div>
              </div>
            </>,
            document.body,
          )
        : null}

      {activeOverlay === 'voice' && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="poly-voice-overlay"
              data-state={voiceState}
              role="dialog"
              aria-modal="true"
              aria-label="Live voice call"
              tabIndex={-1}
            >
              <header className="poly-voice-header">
                <span className="poly-voice-eyebrow">Live voice</span>
                <button
                  type="button"
                  className="poly-voice-close"
                  aria-label="Close voice call"
                  title="Close (Esc)"
                  onClick={() => onOverlayChange(null)}
                >
                  <X size={16} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </header>

              <div className="poly-voice-stage">
                <div className="poly-voice-presence" data-state={voiceState} aria-hidden="true">
                  <span className="poly-voice-ring poly-voice-ring--outer" />
                  <span className="poly-voice-ring poly-voice-ring--inner" />
                  <span className="poly-voice-core" />
                </div>
                <div className="poly-voice-status" role="status" aria-live="polite">
                  {voiceMuted ? 'Muted' : 'Listening'}
                </div>
                <div className="poly-voice-transcript" aria-live="polite">
                  <div className="poly-voice-line poly-voice-line--user">
                    <span className="poly-voice-speaker">You</span>
                    <span className="poly-voice-text">
                      Read me the two items we left open for tomorrow morning.
                    </span>
                  </div>
                  <div className="poly-voice-line poly-voice-line--assistant">
                    <span className="poly-voice-speaker">Luca</span>
                    <span className="poly-voice-text">
                      Just the closing caption for Sam’s note and confirming whether you want the basalt photo first.
                    </span>
                  </div>
                </div>
              </div>

              <footer className="poly-voice-controls">
                <div className="poly-voice-control-wrap">
                  <button
                    type="button"
                    className="poly-voice-btn poly-voice-btn--mute"
                    aria-pressed={voiceMuted}
                    aria-label={voiceMuted ? 'Unmute microphone' : 'Mute microphone'}
                    onClick={() => setVoiceMuted((v) => !v)}
                  >
                    {voiceMuted ? (
                      <MicOff size={20} strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <Mic size={20} strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </button>
                  <span className="poly-voice-control-label" aria-hidden="true">
                    {voiceMuted ? 'Unmute' : 'Mute'}
                  </span>
                </div>
                <div className="poly-voice-control-wrap">
                  <button
                    type="button"
                    className="poly-voice-btn poly-voice-btn--end"
                    aria-label="End call"
                    onClick={() => onOverlayChange(null)}
                  >
                    <PhoneOff size={20} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  <span className="poly-voice-control-label" aria-hidden="true">
                    End call
                  </span>
                </div>
              </footer>
            </div>,
            document.body,
          )
        : null}

      <PermissionModal />

      <AlertDialog
        open={activeOverlay === 'dialog'}
        onOpenChange={(open) => onOverlayChange(open ? 'dialog' : null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes “Field notes — week 49” from your sidebar. Kept memories in Mnemos stay untouched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive"
              onClick={() => {
                onAnnounce('Preview only — conversation was not deleted');
                onOverlayChange(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {showShellNotice && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="poly-shell-notice"
              role="status"
              aria-live="polite"
              data-testid="shell-version-notice"
            >
              <span>New Polyphonic</span>
              <span className="poly-shell-notice__sep" aria-hidden="true">·</span>
              <button
                type="button"
                className="poly-shell-notice__action"
                onClick={() => onNavigate('classic-chat')}
              >
                Switch to Classic
              </button>
              <button
                type="button"
                className="poly-shell-notice__dismiss"
                aria-label="Dismiss notice"
                onClick={() => setNoticeDismissed(true)}
              >
                <X size={12} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

/* ==========================================================================
 * 8. EMPTY & ERROR STATES (`?screen=empty-states`)
 * ========================================================================== */

function OfflineConnectionBannerPreview({ onAnnounce }: { onAnnounce: (text: string) => void }) {
  const [stubbed, setStubbed] = useState(false);

  useLayoutEffect(() => {
    const prev = useConnectionStore.getState();
    useConnectionStore.setState({
      connected: false,
      visible: true,
      reason: 'Server did not respond before the realtime timeout.',
      subscribe: () => () => {},
      retry: () => onAnnounce('Preview only — realtime retry skipped offline'),
    });
    setStubbed(true);
    return () => {
      useConnectionStore.setState({
        connected: prev.connected,
        visible: prev.visible,
        reason: prev.reason,
        subscribe: prev.subscribe,
        retry: prev.retry,
      });
    };
  }, [onAnnounce]);

  return stubbed ? <ConnectionBanner /> : null;
}

const FAILED_SAMPLE_ATTACHMENT: Attachment = {
  id: 'att-audit-failed',
  name: 'field-notes-scan.pdf',
  size: 2_480_000,
  mime: 'application/pdf',
  status: 'failed',
  error: 'Upload interrupted. Try again.',
  progress: 0,
};

export function EmptyStatesAuditScreen({
  isMobile,
  onAnnounce,
}: AuditCommonProps) {
  const [showErrorCard, setShowErrorCard] = useState(true);
  const [failedAtt, setFailedAtt] = useState<Attachment | null>(FAILED_SAMPLE_ATTACHMENT);
  const pendingCancel = useSubAgentStore((s) => s.pendingCancel);

  const seedUndoToast = useCallback(() => {
    useSubAgentStore.setState({
      agents: {
        'audit-undo-1': {
          id: 'audit-undo-1',
          family: 'v2',
          parentAgent: 'luca',
          task: 'Summarizing pinned notes',
          state: 'failed',
          startedAt: FIXED_PAIR_NOW - 12_000,
          endedAt: FIXED_PAIR_NOW,
          progress: 45,
          source: 'local',
        },
      },
      pendingCancel: {
        agentId: 'audit-undo-1',
        previousState: 'active',
        expiresAt: FIXED_PAIR_NOW + 60_000,
        timeoutId: 0,
      },
    });
  }, []);

  useLayoutEffect(() => {
    const prev = useSubAgentStore.getState();
    seedUndoToast();
    return () => {
      useSubAgentStore.setState({
        agents: prev.agents,
        pendingCancel: prev.pendingCancel,
      });
    };
  }, [seedUndoToast]);

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden" style={{ position: 'relative' }}>
      <OfflineConnectionBannerPreview onAnnounce={onAnnounce} />
      <div
        className="flex-1 overflow-y-auto"
        style={{
          padding: isMobile ? '76px 16px 168px' : '48px 28px 128px',
        }}
      >
        <div style={{ maxWidth: '42rem', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <header>
            <h1
              style={{
                margin: 0,
                fontFamily: 'var(--font-display)',
                fontSize: 'var(--text-page)',
                fontWeight: 600,
                letterSpacing: '-0.02em',
                color: 'hsl(var(--mn-ink))',
              }}
            >
              Empty &amp; status states
            </h1>
            <p
              style={{
                margin: '6px 0 0',
                fontFamily: 'var(--font-ui)',
                fontSize: 'var(--text-ui)',
                color: 'hsl(var(--mn-ink-muted))',
              }}
            >
              Day-one surfaces, connection feedback, and recovery prompts.
            </p>
          </header>

          <p role="alert" className="poly-credit-chat__error" style={{ margin: 0 }}>
            Not enough credits. Add credits or change your plan in Account Settings.
          </p>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, minmax(0, 1fr))',
              gap: 10,
            }}
          >
            {[
              {
                icon: MessagesSquare,
                title: 'No conversations yet',
                copy: 'Start a quiet note with Luca whenever you’re ready.',
              },
              {
                icon: Image,
                title: 'Nothing on the wall yet',
                copy: 'Photos and studies you make together gather here.',
              },
              {
                icon: NotebookText,
                title: 'Your notebook starts quietly',
                copy: 'Memories settle in once you have a few chats behind you.',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <section key={card.title} className="account-empty" style={{ textAlign: 'left', padding: '18px 16px' }}>
                  <Icon size={18} strokeWidth={1.65} style={{ margin: '0 0 10px' }} aria-hidden="true" />
                  <strong>{card.title}</strong>
                  <p style={{ fontSize: 'var(--text-meta)', marginTop: 4 }}>{card.copy}</p>
                </section>
              );
            })}
          </div>

          <AgentOfflinePrompt
            agent="Anima"
            onWake={() => onAnnounce('Preview only — wake signal skipped offline')}
            onSwap={() => onAnnounce('Preview only — kept current view')}
          />

          {showErrorCard ? (
            <div>
              <AgentErroredCard
                responderLabel="Luca"
                message="The reply stopped before finishing because the connection reset. No credits were charged."
                detail="upstream stream closed after 14.2s (request_id: req_preview_01j9)"
                occurredAt="2026-12-11T09:24:00.000Z"
                onRetry={() => onAnnounce('Preview only — retry skipped offline')}
                onViewLogs={() => onAnnounce('Preview only — logs unavailable offline')}
                onDismiss={() => setShowErrorCard(false)}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowErrorCard(true)}
              style={{
                alignSelf: 'flex-start',
                background: 'hsl(var(--mn-ink) / 0.065)',
                color: 'hsl(var(--mn-ink))',
                border: 'none',
                borderRadius: 'var(--r-pill)',
                padding: '6px 12px',
                fontFamily: 'var(--font-ui)',
                fontSize: 'var(--text-meta)',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Restore error card
            </button>
          )}

          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontFamily: 'var(--font-ui)', fontSize: 'var(--text-meta)', fontWeight: 500, color: 'hsl(var(--mn-ink-muted))' }}>
              Failed attachment
            </div>
            {failedAtt ? (
              <div className="att-chips-row">
                <AttachmentChip
                  attachment={failedAtt}
                  onRemove={() => setFailedAtt(null)}
                  onRetry={() => onAnnounce(`Retrying ${failedAtt.name} (preview only)`)}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setFailedAtt(FAILED_SAMPLE_ATTACHMENT)}
                style={{
                  alignSelf: 'flex-start',
                  background: 'hsl(var(--mn-ink) / 0.065)',
                  color: 'hsl(var(--mn-ink))',
                  border: 'none',
                  borderRadius: 'var(--r-pill)',
                  padding: '6px 12px',
                  fontFamily: 'var(--font-ui)',
                  fontSize: 'var(--text-meta)',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Restore failed attachment
              </button>
            )}
          </section>

          {!pendingCancel ? (
            <button
              type="button"
              onClick={seedUndoToast}
              style={{
                alignSelf: 'flex-start',
                background: 'hsl(var(--mn-ink) / 0.065)',
                color: 'hsl(var(--mn-ink))',
                border: 'none',
                borderRadius: 'var(--r-pill)',
                padding: '6px 12px',
                fontFamily: 'var(--font-ui)',
                fontSize: 'var(--text-meta)',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Show undo toast
            </button>
          ) : null}
        </div>
      </div>

      <UndoToast />
    </div>
  );
}
