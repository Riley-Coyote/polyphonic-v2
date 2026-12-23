import { useState } from "react";
import { KeyRound, Mail, MonitorX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import "@/styles/shell-billing.css";

export function AccountSecurityControls({ email }: { email: string | undefined }) {
  const [nextEmail, setNextEmail] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const run = async (action: string, operation: () => Promise<void>) => {
    setBusy(action); setNotice(""); setError("");
    try { await operation(); } catch (err) { setError(err instanceof Error ? err.message : "This account update could not finish."); }
    finally { setBusy(null); }
  };
  return <>
    <form className="account-settings-row" onSubmit={event => {
      event.preventDefault();
      void run("email", async () => {
        const { error } = await supabase.auth.updateUser({ email: nextEmail.trim() }, { emailRedirectTo: window.location.origin });
        if (error) throw error;
        setNextEmail("");
        setNotice("Check your inboxes for the email-change confirmation. Your current email stays active until confirmed.");
      });
    }}>
      <div className="min-w-0 flex-1"><h3>Change email address</h3><p>{email}</p><Label htmlFor="account-new-email" className="sr-only">New email address</Label><Input id="account-new-email" type="email" autoComplete="email" required value={nextEmail} onChange={event => setNextEmail(event.target.value)} placeholder="New email address" className="mt-3 max-w-sm" /></div>
      <Button type="submit" variant="outline" className="account-button account-button-muted" disabled={!!busy || !nextEmail.trim() || nextEmail.trim().toLowerCase() === (email ?? "").trim().toLowerCase()}><Mail />{busy === "email" ? "Sending…" : "Confirm new email"}</Button>
    </form>
    <div className="account-settings-row"><div><h3>Password</h3><p>Receive a secure link to set or reset your password.</p></div><Button variant="outline" className="account-button account-button-muted" disabled={!!busy || !email} onClick={() => void run("password", async () => {
      if (!email) return;
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
      if (error) throw error;
      setNotice("Password reset link sent. Check your email.");
    })}><KeyRound />{busy === "password" ? "Sending…" : "Reset password"}</Button></div>
    <div className="account-settings-row"><div><h3>Other sessions</h3><p>Sign out on your other devices. This session stays open.</p></div><Button variant="outline" className="account-button account-button-muted" disabled={!!busy} onClick={() => void run("sessions", async () => {
      const { error } = await supabase.auth.signOut({ scope: "others" });
      if (error) throw error;
      setNotice("Other sessions signed out. Already-issued access tokens remain valid briefly until they expire.");
    })}><MonitorX />{busy === "sessions" ? "Signing out…" : "Sign out other devices"}</Button></div>
    {notice && <p role="status" className="account-small account-notice py-4">{notice}</p>}
    {error && <p role="alert" className="account-error">{error}</p>}
  </>;
}