import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowUp, Loader2, Plus, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import RichBody from "@/components/rich/RichBody";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { getStripeEnvironment } from "@/lib/stripe";
import { billingErrorReason } from "@/lib/billingErrors";
import { fetchBillingSummary } from "@/lib/billingAccount";
import { useThreadStore } from "@/stores/threadStore";
import { ACCOUNT_CREDIT_MODELS, type AccountCreditModel } from "../../supabase/functions/_shared/account-credit-models";
import "@/styles/shell-billing.css";

type ChatMessage = { id: string; role: string; content: string };
const reasons: Record<string, string> = {
  insufficient_credits: "Not enough credits. Add credits or change your plan in Account Settings.",
  active_plan_required: "Your plan has ended. Reactivate a plan to use your credit balance.",
  credit_model_unavailable: "The model is temporarily unavailable. No credits were charged.",
  credit_reply_incomplete: "The reply could not finish. No credits were charged.",
  credit_turn_in_progress: "A reply is already being processed. Please wait before sending again.",
  credit_provider_unavailable: "Credit chat is temporarily unavailable. Your credits have not been charged.",
};
async function invoke(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("account-credit-chat", { body });
  if (error || !data?.ok) {
    const reason = await billingErrorReason(error, data);
    throw new Error(reasons[reason ?? ""] ?? "This request could not finish. Refresh to check whether a reply was saved before trying again.");
  }
  return data;
}

export default function AccountCreditChatPage() {
  const { threadId } = useParams();
  const navigate = useNavigate();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [model, setModel] = useState<AccountCreditModel>("opus-5.5");
  const [balance, setBalance] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef<HTMLElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const skipNextLoadRef = useRef<string | null>(null);
  const pinnedRef = useRef(true);
  const forceScrollRef = useRef(true);

  useEffect(() => {
    let cancelled = false;
    void fetchBillingSummary()
      .then((summary) => {
        if (!cancelled) {
          setBalance(summary.total_balance);
          setReady(Boolean(summary.credit_chat_available));
          if (!summary.credit_chat_available) setError(reasons.credit_provider_unavailable);
          if (!threadId) setModel(summary.default_model === "sonnet-5.5" ? "sonnet-5.5" : "opus-5.5");
        }
      })
      .catch(() => {
        if (!cancelled) setError("Could not check your credit balance. Refresh to try again.");
      });

    if (threadId && skipNextLoadRef.current === threadId) {
      skipNextLoadRef.current = null;
      return () => { cancelled = true; };
    }

    setMessages([]);
    setError("");
    pinnedRef.current = true;
    forceScrollRef.current = true;

    if (threadId) {
      setLoading(true);
      void invoke({ action: "history", thread_id: threadId })
        .then((data) => {
          if (!cancelled) setMessages(data.messages);
        })
        .catch((err) => {
          if (!cancelled) setError(err.message);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }
    return () => { cancelled = true; };
  }, [threadId]);

  useEffect(() => {
    if (!forceScrollRef.current && !pinnedRef.current) return;
    forceScrollRef.current = false;
    bottom.current?.scrollIntoView({ behavior: "instant" });
  }, [messages, busy]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    pinnedRef.current = distance < 96;
  };

  const send = async () => {
    if (busy || !ready || !text.trim()) return;
    const content = text.trim();
    const turnId = crypto.randomUUID();
    const optimisticId = `optimistic-${turnId}`;
    setBusy(true);
    setError("");
    setText("");
    pinnedRef.current = true;
    forceScrollRef.current = true;
    setMessages((prev) => [...prev, { id: optimisticId, role: "user", content }]);
    try {
      const environment = getStripeEnvironment();
      let id = threadId;
      if (!id) {
        const created = await invoke({ action: "create", environment });
        id = created.thread_id;
        skipNextLoadRef.current = id ?? null;
        navigate(`/chat/credits/${id}`, { replace: true });
      }
      const data = await invoke({ action: "send", environment, thread_id: id, turn_id: turnId, model, content });
      const history = await invoke({ action: "history", thread_id: id });
      setMessages(history.messages);
      if (typeof data.balance === "number") setBalance(data.balance);
      void useThreadStore.getState().loadThreads();
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setText(content);
      setError(err instanceof Error ? err.message : "Could not send this message.");
    } finally {
      setBusy(false);
    }
  };

  const creditCost = ACCOUNT_CREDIT_MODELS[model].credits;
  return <div className="poly-credit-chat flex h-full min-h-0 flex-col bg-background text-foreground">
    <header className="poly-credit-chat__header flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
      <div className="poly-credit-chat__identity flex items-center gap-3"><Button asChild variant="ghost" size="icon" className="poly-credit-chat__icon-btn rounded-full" title="Account Settings"><Link to="/settings/account"><ArrowLeft size={16} /><span className="sr-only">Account Settings</span></Link></Button><div><h1 className="text-base font-medium">Luca</h1><p className="text-xs text-muted-foreground">Account credits · Memory on</p></div></div>
      <div className="poly-credit-chat__controls flex items-center gap-3"><Link to="/settings/account" className="poly-credit-chat__balance flex items-center gap-2 text-sm"><Wallet size={14} />{balance === null ? "Balance" : `${balance.toLocaleString()} credits`}</Link><Button variant="ghost" size="icon" className="poly-credit-chat__icon-btn rounded-full" title="New credit chat" disabled={busy} onClick={() => navigate("/chat/credits")}><Plus size={16} /><span className="sr-only">New credit chat</span></Button></div>
    </header>
    <main ref={scrollRef} onScroll={handleScroll} className="poly-credit-chat__main min-h-0 flex-1 overflow-y-auto"><div className="poly-credit-chat__stream mx-auto max-w-3xl px-5 py-8">
      {!messages.length && !loading && <div className="poly-credit-chat__empty py-16"><h2 className="text-3xl font-medium">What’s on your mind?</h2></div>}
      {loading && <Loader2 aria-label="Loading conversation" className="poly-credit-chat__loader animate-spin" />}
      {messages.map(message => <article key={message.id} className={`poly-credit-chat__turn ${message.role === "user" ? "poly-credit-chat__turn--user" : "poly-credit-chat__turn--assistant"} mb-8`}><h2 className="poly-credit-chat__author mb-2 text-xs text-muted-foreground">{message.role === "user" ? "You" : "Luca"}</h2>{message.role === "assistant" ? <div className="poly-credit-chat__body text-sm leading-7"><RichBody source={message.content} messageId={message.id} /></div> : <p className="poly-credit-chat__body whitespace-pre-wrap break-words text-sm leading-7">{message.content}</p>}</article>)}
      {busy && <div role="status" className="poly-credit-chat__thinking flex items-center gap-2 text-sm text-muted-foreground"><Loader2 size={15} className="animate-spin" />Luca is thinking…</div>}<div ref={bottom} />
    </div></main>
    <form className="poly-credit-chat__dock mx-auto w-full max-w-3xl px-5 pb-6" onSubmit={event => { event.preventDefault(); void send(); }}>
      {error && <p role="alert" className="poly-credit-chat__error mb-3 text-sm text-destructive">{error}</p>}
      <div className="poly-credit-chat__meta mb-3 flex items-center gap-3"><Select value={model} onValueChange={value => setModel(value as AccountCreditModel)} disabled={busy}><SelectTrigger className="poly-credit-chat__model-trigger w-44 rounded-full" aria-label="Credit chat model"><SelectValue /></SelectTrigger><SelectContent className="poly-credit-chat__model-menu">{Object.entries(ACCOUNT_CREDIT_MODELS).map(([key, value]) => <SelectItem key={key} value={key}>{value.name}</SelectItem>)}</SelectContent></Select><span className="poly-credit-chat__rate text-xs text-muted-foreground">{creditCost} {creditCost === 1 ? "credit" : "credits"} / reply</span></div>
      <div className="poly-credit-chat__composer flex items-end gap-3"><Textarea rows={1} aria-label="Message Luca" placeholder="Message Luca…" value={text} maxLength={8000} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} disabled={busy || loading} className="min-h-14 max-h-48 resize-none" /><Button type="submit" size="icon" className="poly-credit-chat__send mb-1 shrink-0 rounded-full" aria-label="Send message" disabled={!ready || busy || loading || !text.trim()}><ArrowUp size={18} /></Button></div>
    </form>
  </div>;
}