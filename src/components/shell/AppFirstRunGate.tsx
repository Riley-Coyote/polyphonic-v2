import { useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { hasCachedOnboardedUser, isFirstRun } from '@/lib/firstRun';

export function AppFirstRunGate({
  userId,
  fallback,
  children,
}: {
  userId: string;
  fallback: ReactNode;
  children: ReactNode;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  // Synchronously resolve whether this user is already cleared so uncached
  // cold sign-ins gate *before* mounting <AppShell> (avoiding unmount/remount
  // boot query doubling and Mobile CLS), while cached returning users render
  // <AppShell> on Render 1 with zero flash.
  const [clearedUserId, setClearedUserId] = useState<string | null>(() =>
    hasCachedOnboardedUser(userId) ? userId : null,
  );

  const forcingOnboarding = location.search.includes('onboarding=1');
  const isCleared = !forcingOnboarding && (clearedUserId === userId || hasCachedOnboardedUser(userId));

  useEffect(() => {
    // Force re-entry via ?onboarding=1 (for QA)
    if (forcingOnboarding) {
      navigate('/onboarding', { replace: true });
      return;
    }
    // Already determined this user is past first-run — do not re-check or
    // gate on subsequent navigations. Also honor durable per-user local cache
    // so returning users never stall behind a full-screen loading gate on refresh.
    if (clearedUserId === userId) return;
    if (hasCachedOnboardedUser(userId)) {
      setClearedUserId(userId);
      return;
    }

    let cancelled = false;
    const check = async () => {
      try {
        return await isFirstRun(userId);
      } catch (err) {
        if (cancelled) return false;
        console.warn('[FirstRunGate] isFirstRun first attempt failed, retrying once', err);
        await new Promise((r) => setTimeout(r, 400));
        try {
          return await isFirstRun(userId);
        } catch (err2) {
          console.warn('[FirstRunGate] isFirstRun retry failed, defaulting to NOT first-run', err2);
          return false;
        }
      }
    };
    void check().then((first) => {
      if (cancelled) return;
      if (first) {
        navigate('/onboarding', { replace: true });
        return;
      }
      setClearedUserId(userId);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, clearedUserId, forcingOnboarding, navigate]);

  if (!isCleared) return <>{fallback}</>;
  return <>{children}</>;
}
