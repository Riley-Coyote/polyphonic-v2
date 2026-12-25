import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { isAnonymousUser } from '@/lib/accessTier';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { SettingsPage } from '@/components/settings/SettingsPage';
import { BillingSection, type AccountTab } from '@/components/settings/BillingSection';
import { Button } from '@/components/ui/button';
import { ArrowUpRight, ChevronRight, LogOut, Settings2, ShieldCheck, Trash2 } from 'lucide-react';
import { fetchBillingSummary, formatPlanLabel, type BillingAccountSummary } from '@/lib/billingAccount';
import '@/components/settings/account-premium.css';
import '@/styles/shell-billing.css';
import { AccountSecurityControls } from '@/components/settings/AccountSecurityControls';

export default function AccountSettings() {
  const { user, signOut } = useAuthStore();
  const navigate = useNavigate();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [billing, setBilling] = useState<BillingAccountSummary | null>(null);
  const [billingLoading, setBillingLoading] = useState(true);
  const [billingError, setBillingError] = useState('');

  const [tab, setTab] = useState<AccountTab>("overview");

  const loadBilling = useCallback(async () => {
    setBillingLoading(true);
    setBillingError('');
    try {
      setBilling(await fetchBillingSummary());
    } catch (err) {
      setBillingError(err instanceof Error ? err.message : 'Could not load billing.');
    } finally {
      setBillingLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.id && !isAnonymousUser(user)) void loadBilling();
    else setBillingLoading(false);
  }, [user, loadBilling]);

  useEffect(() => {
    const refresh = () => { if (user?.id && !isAnonymousUser(user) && document.visibilityState === 'visible') void loadBilling(); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [user, loadBilling]);

  const planLabel = billing
    ? formatPlanLabel(billing.plan, billing.founding_byok_free)
    : billingLoading
      ? 'Loading…'
      : billingError
        ? 'Plan unavailable'
        : 'No plan';
  const handleSignOut = async () => {
    setSigningOut(true);
    setSignOutError('');
    try {
      await signOut();
    } catch (error) {
      setSignOutError(
        error instanceof Error
          ? error.message
          : 'Could not sign out. Please try again.',
      );
      setSigningOut(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    setDeleteError('');
    try {
      // Edge function does the work: verifies our JWT, then calls
      // supabase.auth.admin.deleteUser() with the service role key.
      // FK CASCADE on auth.users handles all the user-owned rows.
      const { data, error } = await supabase.functions.invoke('delete-user', {
        method: 'POST',
      });

      if (error) {
        throw new Error(
          error.message || 'Could not delete your account.',
        );
      }
      if (data && typeof data === 'object' && 'error' in data && data.error) {
        throw new Error(String(data.error));
      }

      // Clean up the local session and bounce to the landing.
      try {
        await supabase.auth.signOut();
      } catch {
        // Even if local signOut fails, the server-side user is gone
        // and the JWT will be rejected on the next request — proceed.
      }
      navigate('/', { replace: true });
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Could not delete your account. Please try again.',
      );
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  return (
    <SettingsPage folio={{ left: <span>Settings / Account</span>, right: <span>Polyphonic</span> }}>
      <div className="account-workspace">
        {!isDesktopShell && (
          <div className="account-topline"><Settings2 size={14} /> Settings <ChevronRight size={12} /> Account</div>
        )}
        <header className="account-header"><div><h1>{isDesktopShell ? 'Account' : 'Your account.'}</h1><p>Your plan, your credits, your space to think.</p></div><span className="account-tag"><ShieldCheck size={13} /> Private workspace</span></header>
        <div className="account-profile"><div className="account-avatar">{user?.email?.charAt(0).toUpperCase() ?? 'P'}</div><div className="account-profile-copy"><strong>{user?.email ?? 'Signed in'}</strong><p>Polyphonic account</p></div><span className="account-tag">{planLabel}</span></div>
        <nav className="account-nav" aria-label="Account sections" role="tablist">{(['overview', 'plans', 'activity', 'account'] as const).map(item => <Button key={item} variant="ghost" className="account-tab" role="tab" id={`account-tab-${item}`} aria-selected={tab === item} aria-controls="account-panel" onClick={() => setTab(item)}>{item === 'overview' ? 'Overview' : item === 'plans' ? 'Plans' : item === 'activity' ? 'Credit activity' : 'Account & security'}</Button>)}</nav>
        <div id="account-panel" role="tabpanel" aria-labelledby={`account-tab-${tab}`}>
          {tab !== 'account' ? <BillingSection summary={billing} loading={billingLoading} error={billingError} onRefresh={() => void loadBilling()} tab={tab} onTabChange={setTab} /> : <>
            <div className="account-heading"><div><h2>Account & security</h2><p>Your sign-in details and account controls.</p></div></div>
            <div className="account-settings-row"><div><h3>Email address</h3><p>{user?.email}</p></div><span className="account-tag"><ShieldCheck size={12} /> Signed in</span></div>
            <AccountSecurityControls email={user?.email} />
            <div className="account-settings-row"><div><h3>End this session</h3><p>Sign out on this device. Your conversations, memories and connected services stay intact.</p></div><Button variant="outline" className="account-button account-button-muted" disabled={signingOut} onClick={handleSignOut}><LogOut />{signingOut ? 'Signing out…' : 'Sign out'}</Button></div>
            {signOutError && <p className="account-error" role="alert">{signOutError}</p>}
            <div className="account-settings-row"><div><h3>Delete account</h3><p>Permanently delete your account and associated data. Cancel any subscription first. Required financial records may be retained.</p></div><Button variant="outline" className="account-button account-button-danger text-destructive" disabled={deleting} onClick={() => setShowDeleteConfirm(true)}><Trash2 />{deleting ? 'Deleting…' : 'Delete account'}</Button></div>
            {deleteError && <p className="account-error" role="alert">{deleteError}</p>}
          </>}
        </div>
        <footer className="account-footer"><span><ShieldCheck size={13} className="inline mr-2" />Secure payments by Stripe</span>{tab !== 'account' ? <Button variant="link" className="account-button" onClick={() => setTab('account')}>Account & security <ArrowUpRight /></Button> : null}</footer>
        <Dialog open={showDeleteConfirm} onOpenChange={open => { if (!deleting) setShowDeleteConfirm(open); }}><DialogContent className="account-confirm-dialog"><DialogTitle>Delete account?</DialogTitle><DialogDescription>This permanently deletes your account and associated data. Cancel your subscription first so charges cannot continue. Required financial records may be retained.</DialogDescription><div className="flex justify-end gap-3"><Button variant="outline" className="account-button account-button-muted rounded-full" disabled={deleting} onClick={() => setShowDeleteConfirm(false)}>Cancel</Button><Button variant="destructive" className="account-button account-button-danger-solid rounded-full" disabled={deleting} onClick={handleDeleteAccount}>{deleting ? 'Deleting…' : 'Delete permanently'}</Button></div></DialogContent></Dialog>
      </div>
    </SettingsPage>
  );
}
