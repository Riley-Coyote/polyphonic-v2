import { useEffect, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Check, CreditCard, Layers, Plus, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Slider } from '@/components/ui/slider';
import { topupQuote } from '@/lib/topupQuantity';
import { navigateDetachedPopup, safeRedirectHttps } from '@/lib/safeUrl';
import { BILLING_PLANS, BILLING_SHARED_BENEFITS, fetchBillingActivity, formatBillingDate, formatLedgerLabel, formatPlanLabel, formatStatusLabel, openBillingPortal, startBillingCheckout, type BillingAccountSummary, type BillingInterval, type BillingPriceId, type BillingLedgerItem } from '@/lib/billingAccount';
import '@/styles/shell-billing.css';

export type AccountTab = 'overview' | 'plans' | 'activity' | 'account';
interface BillingSectionProps { summary: BillingAccountSummary | null; loading: boolean; error: string; onRefresh: () => void; tab: AccountTab; onTabChange: (tab: AccountTab) => void; }

const CRISP_DISABLED_PRIMARY_STYLE: CSSProperties = {
  opacity: 1,
  background: 'hsl(var(--mn-hover, 0 0% 13%))',
  color: 'hsl(var(--mn-ink-faint, 0 0% 56%))',
  borderColor: 'transparent',
  boxShadow: 'inset 0 0 0 1px hsl(var(--mn-ink, 0 0% 94%) / 0.12)',
  cursor: 'default',
};

export function BillingSection({ summary, loading, error, onRefresh, tab, onTabChange }: BillingSectionProps) {
  const navigate = useNavigate();
  const [interval, setInterval] = useState<BillingInterval>('month');
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [topupOpen, setTopupOpen] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [pack, setPack] = useState<'topup_500' | 'topup_1000'>('topup_1000');
  const quote = topupQuote(pack, quantity);
  const [older, setOlder] = useState<BillingLedgerItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  useEffect(() => { setOlder([]); setCursor(summary?.ledger_next_cursor ?? null); }, [summary]);
  const loadOlder = async () => {
    if (!cursor || busy) return;
    setBusy('activity'); setActionError('');
    try { const page = await fetchBillingActivity(cursor); setOlder(previous => [...previous, ...page.ledger]); setCursor(page.next_cursor); }
    catch (err) { setActionError(err instanceof Error ? err.message : 'Could not load older activity.'); }
    finally { setBusy(null); }
  };

  const checkout = async (price: BillingPriceId, count = 1) => {
    setBusy(price); setActionError('');
    try { const result = await startBillingCheckout(price, count); navigate(result.checkout_path); }
    catch (err) { setActionError(err instanceof Error ? err.message : 'Checkout could not open.'); }
    finally { setBusy(null); }
  };
  const portal = async () => {
    // Open synchronously so browsers don't block the portal after the request.
    const popup = window.open('about:blank', '_blank');
    if (popup) popup.opener = null;
    setBusy('portal'); setActionError('');
    try {
      const url = await openBillingPortal(`${window.location.origin}/settings/account`);
      const safeUrl = safeRedirectHttps(url, ['stripe.com']);
      if (popup) navigateDetachedPopup(popup, safeUrl);
      else window.location.assign(safeUrl);
    }
    catch (err) { popup?.close(); setActionError(err instanceof Error ? err.message : 'Billing portal could not open.'); }
    finally { setBusy(null); }
  };
  const label = summary ? formatPlanLabel(summary.plan, summary.founding_byok_free) : '—';
  const totalBalance = typeof summary?.total_balance === 'number' && Number.isFinite(summary.total_balance) ? summary.total_balance : 0;
  const monthlyBalance = typeof summary?.monthly_balance === 'number' && Number.isFinite(summary.monthly_balance) ? summary.monthly_balance : 0;
  const topupBalance = typeof summary?.topup_balance === 'number' && Number.isFinite(summary.topup_balance) ? summary.topup_balance : 0;
  const allowance =
    typeof summary?.monthly_allowance === 'number' && Number.isFinite(summary.monthly_allowance)
      ? summary.monthly_allowance
      : monthlyBalance;
  const monthlyWidth = Math.max(0, Math.min(100, (monthlyBalance / Math.max(1, allowance)) * 100));
  const period = formatBillingDate(summary?.current_period_end ?? null);
  const refreshDate = formatBillingDate(summary?.next_credit_grant_at ?? null);
  const ledger = Array.isArray(summary?.ledger) ? summary.ledger : [];
  const entries = tab === 'activity' ? [...ledger, ...older] : ledger.slice(0, 4);
  const unavailable = !summary || loading;

  return <>
    {summary?.environment === 'sandbox' && <div className="account-note account-note--warning"><ShieldCheck size={15} /><span>Test environment. Explore plans and checkout without being charged.</span></div>}
    {(error || actionError) && <div role="alert" className="account-error">{actionError || error}</div>}
    {summary?.status === 'past_due' && <div className="account-note account-note--warning"><CreditCard size={16} /><span>Your payment needs attention. Update your card in Manage subscription.</span></div>}

    {tab === 'overview' && <>
      <div className="account-heading"><div><h2>Your subscription</h2><p>A clear view of your plan and available credits.</p></div><Button variant="ghost" size="icon" className="account-button account-button-ghost account-button-icon" aria-label="Refresh balance" title="Refresh balance" onClick={onRefresh} disabled={loading}><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /></Button></div>
      <div className="account-overview">
        <div><span className="account-small">Available balance</span><div className="account-balance-number">{summary ? totalBalance.toLocaleString() : '—'}<small>credits</small></div><p className="account-small">Across all your linked minds.</p>
          <div className="account-meter" role="progressbar" aria-label="Monthly credits remaining" aria-valuemin={0} aria-valuemax={allowance} aria-valuenow={Math.min(allowance, monthlyBalance)}><div className="account-meter-fill" style={{ width: `${monthlyWidth}%` }} /></div>
          <div className="account-breakdown"><span>Monthly credits <strong>{summary ? monthlyBalance.toLocaleString() : '—'}</strong></span><span>Top-up credits <strong>{summary ? topupBalance.toLocaleString() : '—'}</strong></span></div>
          <div className="account-actions"><Button className="account-button account-button-primary" onClick={() => setTopupOpen(true)} disabled={unavailable || !summary?.can_buy_topups} style={unavailable || !summary?.can_buy_topups ? CRISP_DISABLED_PRIMARY_STYLE : undefined}><Plus size={14} /> Add credits</Button><Button variant="outline" className="account-button account-button-muted" onClick={() => navigate('/chat/credits')} disabled={unavailable || !summary?.credit_chat_available} title={summary?.credit_chat_available ? undefined : 'Credit chat is temporarily unavailable'}><ArrowUpRight size={14} /> Chat with credits</Button></div>
        </div>
        <div className="account-plan-summary"><div className="account-plan-title"><strong>{label}</strong>{summary && <span className="account-tag">{formatStatusLabel(summary.status, summary.cancel_at_period_end)}</span>}</div>
          <div className="account-definition"><span>Monthly allowance</span><span>{summary?.plan === 'line_pass' ? 'Bring your own key' : summary?.has_active_subscription ? `${allowance.toLocaleString()} credits` : summary?.has_wallet ? 'Starter credits' : 'No subscription'}</span></div>
          <div className="account-definition"><span>{summary?.cancel_at_period_end ? 'Access until' : 'Next renewal'}</span><span>{period ?? '—'}</span></div>
          <div className="account-definition"><span>Credits refresh</span><span>{refreshDate ?? '—'}</span></div>
          <div className="account-actions">{summary?.has_stripe_customer ? <Button variant="outline" className="account-button account-button-muted" onClick={portal} disabled={!!busy}>Manage subscription <ArrowUpRight /></Button> : <Button variant="outline" className="account-button account-button-muted" onClick={() => onTabChange('plans')} disabled={unavailable}>Explore plans <ArrowUpRight /></Button>}</div>
        </div>
      </div>
      <div className="account-topup-band"><div><h3><Wallet size={17} /> A little extra, whenever you need it.</h3><p>{summary?.can_buy_topups ? 'Choose your credit amount. Keep your plan exactly as it is.' : 'Subscribe or activate Line Pass to unlock flexible credit top-ups.'}</p></div><Button variant="outline" className="account-button account-button-muted" onClick={() => summary?.can_buy_topups ? setTopupOpen(true) : onTabChange('plans')} disabled={unavailable}>{summary?.can_buy_topups ? 'Buy credits' : 'View plans'} <ArrowUpRight /></Button></div>
    </>}

    {tab === 'plans' && <>
      <div className="account-heading"><div><h2>A plan for your pace</h2><p>One plan for Polyphonic and iMessage. Memory included. Your key, if you want it.</p></div><div className="account-segment" aria-label="Billing interval">{(['month', 'year'] as const).map(mode => <Button key={mode} variant="ghost" className="account-button" aria-pressed={interval === mode} onClick={() => setInterval(mode)}>{mode === 'month' ? 'Monthly' : 'Yearly · save'}</Button>)}</div></div>
      <div className="account-plan-grid">{BILLING_PLANS.map(plan => {
        const price = interval === 'month' ? plan.monthlyPrice : plan.yearlyPrice;
        const current = summary?.plan === plan.id && summary.has_active_subscription;
        const priceId = interval === 'month' ? plan.monthlyPriceId : plan.yearlyPriceId;
        return <article key={plan.id} className={`account-plan-card ${plan.id === 'plus' ? 'featured' : ''}`}>
          <div className="account-small">{current ? 'Your current plan' : plan.id === 'plus' ? 'For everyday conversations' : plan.id === 'line_pass' ? 'Your key. Your models.' : plan.id === 'pro' ? 'More room to explore' : 'A thoughtful start'}</div><h3>{plan.name}</h3>
          <div className="account-plan-price">{price.split('/')[0]}<small> / {interval === 'month' ? 'month' : 'year'}</small></div>
          <p>{plan.detail}</p>
          {[plan.creditsLabel, ...BILLING_SHARED_BENEFITS, plan.id === 'line_pass' ? 'Use your own provider account' : 'Frontier AI · no key required'].map(benefit => <div className="account-plan-benefit" key={benefit}><Check size={13} aria-hidden="true" />{benefit}</div>)}
          <Button variant={plan.id === 'plus' ? 'default' : 'outline'} className={`account-button ${plan.id === 'plus' ? 'account-button-primary' : 'account-button-muted'}`} onClick={() => summary?.has_active_subscription ? portal() : checkout(priceId)} disabled={!!busy || unavailable} style={plan.id === 'plus' && (!!busy || unavailable) ? CRISP_DISABLED_PRIMARY_STYLE : undefined}>{busy === priceId ? 'Opening…' : current ? 'Manage plan' : summary?.has_active_subscription ? 'Switch plan' : `Choose ${plan.name}`}<ArrowUpRight /></Button>
        </article>;
      })}</div>
      <p className="account-small" style={{ marginTop: 22 }}>Link your iMessage account to share your credit balance across web and iMessage. Bring your own key (BYOK) to pay your AI provider directly; provider charges are separate from your subscription.</p>
      <p className="account-small" style={{ marginTop: 12 }}>Included credits refresh monthly, even on annual plans, with no rollover. Line Pass does not include a monthly credit allowance. Top-ups stay available while your plan or Line Pass is active. Taxes, if applicable, appear at checkout.</p>
      <p className="account-small" style={{ marginTop: 12 }}>Manage or cancel anytime. Upgrades take effect immediately with prorated charges; downgrades and cancellations take effect at the end of your paid period.</p>
    </>}

    {(tab === 'overview' || tab === 'activity') && <div className="account-activity"><div className="account-heading"><div><h2>{tab === 'activity' ? 'Credit activity' : 'Recent activity'}</h2><p>Grants, top-ups and completed replies.</p></div>{tab === 'overview' && <Button variant="ghost" className="account-button account-button-ghost" onClick={() => onTabChange('activity')}>View activity <ArrowUpRight /></Button>}</div>
      {entries.length ? entries.map(item => { const delta = item.entry_kind === 'debit' ? -Math.abs(item.credits) : item.credits; return <div className="account-activity-row" key={item.id}><div className="account-activity-title">{formatLedgerLabel(item)}<div className="account-activity-meta">{formatBillingDate(item.created_at)} · {item.entry_kind === 'debit' ? 'Usage' : 'Credits added'}</div></div><span className={`account-activity-delta ${item.entry_kind === 'debit' ? 'account-activity-delta--debit' : 'account-activity-delta--credit'}`}>{delta >= 0 ? '+' : ''}{delta.toLocaleString()}</span></div>; }) : <div className="account-empty"><Layers size={24} /><strong>{loading ? 'Loading activity…' : 'A fresh start'}</strong><p>{error ? 'Activity is temporarily unavailable.' : 'Your credit history will appear here as you use Polyphonic.'}</p></div>}
      {tab === 'activity' && cursor && <Button variant="ghost" className="account-button account-button-ghost" disabled={!!busy} onClick={loadOlder}>{busy === 'activity' ? 'Loading…' : 'Load older activity'}</Button>}
    </div>}
    <Dialog open={topupOpen} onOpenChange={setTopupOpen}><DialogContent className="account-topup-dialog"><DialogTitle>Add credits</DialogTitle><DialogDescription>Choose how much room you need. Your subscription stays the same.</DialogDescription>
      <div className="account-topup-selection"><div className="account-segment">{(['topup_500','topup_1000'] as const).map(id => <Button key={id} variant="ghost" className="account-button" aria-pressed={pack === id} onClick={() => { setPack(id); setQuantity(1); }}>{id === 'topup_1000' ? '1,000-credit packs' : '500-credit packs'}</Button>)}</div>
        <div className="account-topup-total"><div><strong>{quote.credits.toLocaleString()}</strong><span className="account-small"> credits</span></div><strong>${(quote.cents / 100).toLocaleString()}</strong></div>
        <Slider aria-label="Credit quantity" value={[quantity]} onValueChange={values => setQuantity(values[0] ?? 1)} min={1} max={10} step={1} />
        <div className="account-topup-presets">{[1,2,5,10].map(count => <Button key={count} variant="outline" className="account-button" aria-pressed={quantity === count} onClick={() => setQuantity(count)}>{topupQuote(pack, count).credits.toLocaleString()}</Button>)}</div>
        <p className="account-small">{pack === 'topup_1000' ? '$25 per 1,000 credits' : '$15 per 500 credits'} · one-time purchase. Taxes calculated at checkout.</p>
      </div>
      {actionError && <p role="alert" className="account-error">{actionError}</p>}
      <Button className="account-button account-button-primary" onClick={() => checkout(pack, quantity)} disabled={!!busy || !summary?.can_buy_topups} style={!!busy || !summary?.can_buy_topups ? CRISP_DISABLED_PRIMARY_STYLE : undefined}>{busy ? 'Opening checkout…' : `Continue · $${quote.cents / 100}`}<ArrowUpRight /></Button><p className="account-small">Top-up credits do not expire while a plan or Line Pass is active.</p>
    </DialogContent></Dialog>
  </>;
}
