import { useId, useState, type ChangeEvent } from 'react';
import { BookOpen, Copy, Download, Loader2, Plus, Shield, Upload, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { importSkillMd, teachHabitByExample } from './habitsClient';
import './habits.css';

export interface TeachByExampleDrawerProps {
  agentId: string;
  agentName: string;
  onCreated: () => void;
}

export default function TeachByExampleDrawer({
  agentId,
  agentName,
  onCreated,
}: TeachByExampleDrawerProps) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'example' | 'import'>('example');

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [inputExample, setInputExample] = useState('');
  const [desiredOutput, setDesiredOutput] = useState('');
  const [notes, setNotes] = useState('');
  const [keywordsText, setKeywordsText] = useState('');

  const [importText, setImportText] = useState('');
  const [macExportMd, setMacExportMd] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const teachVoiceId = useId();
  const importVoiceId = useId();

  function resetFields() {
    setName('');
    setDescription('');
    setInputExample('');
    setDesiredOutput('');
    setNotes('');
    setKeywordsText('');
    setImportText('');
    setMacExportMd(null);
    setError(null);
  }

  async function handleTeachSubmit() {
    if (!inputExample.trim() && !desiredOutput.trim() && !notes.trim() && !description.trim()) {
      setError('Add a before/after example or description first.');
      return;
    }
    setBusy(true);
    setError(null);
    setMacExportMd(null);
    try {
      const keywords = keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
      const res = await teachHabitByExample({
        agent_id: agentId,
        name: name.trim() || undefined,
        description: description.trim() || undefined,
        input_example: inputExample.trim() || undefined,
        desired_output: desiredOutput.trim() || undefined,
        notes: notes.trim() || undefined,
        trigger_keywords: keywords.length > 0 ? keywords : undefined,
      });

      if (res.mac_memory_mode) {
        setMacExportMd(res.skill_md);
        toast({
          title: 'Prepared portable SKILL.md',
          description: 'Mac memory mode is active — copy or download this file for local Mnemos.',
        });
        return;
      }

      const redactionNote = res.redacted_count > 0
        ? ` (${res.redacted_count} sensitive token${res.redacted_count === 1 ? '' : 's'} automatically scrubbed)`
        : '';
      toast({
        title: `Habit drafted for ${agentName}`,
        description: `Review and approve it under Pending review${redactionNote}.`,
      });
      resetFields();
      setOpen(false);
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not synthesize habit.');
    } finally {
      setBusy(false);
    }
  }

  async function handleImportSubmit() {
    if (!importText.trim()) {
      setError('Paste a SKILL.md document or choose a file to import.');
      return;
    }
    setBusy(true);
    setError(null);
    setMacExportMd(null);
    try {
      const res = await importSkillMd({
        markdown: importText,
        agent_id: agentId,
      });
      if (res.mac_memory_mode && res.markdown) {
        setMacExportMd(res.markdown);
        toast({
          title: 'Validated SKILL.md (Mac mode)',
          description: 'Cloud storage was skipped. Copy or download the sanitized file below.',
        });
        return;
      }
      toast({
        title: 'SKILL.md imported to Pending review',
        description: `Inspect and approve it below to activate it for ${agentName}.`,
      });
      resetFields();
      setOpen(false);
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid SKILL.md file.');
    } finally {
      setBusy(false);
    }
  }

  function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 48_000) {
      setError('SKILL.md file is too large (max 48 KB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
        setError(null);
      }
    };
    reader.readAsText(file);
  }

  function downloadMd(markdown: string) {
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name.trim() || 'habit'}.SKILL.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div data-testid="teach-by-example-root">
      <div className="hb-toolbar">
        <button
          type="button"
          className="hb-btn hb-btn--primary"
          aria-expanded={open && mode === 'example'}
          onClick={() => {
            if (open && mode === 'example') setOpen(false);
            else {
              setMode('example');
              setOpen(true);
            }
          }}
        >
          <Plus size={13} aria-hidden="true" />
          <span>Teach by example</span>
        </button>
        <button
          type="button"
          className="hb-btn"
          aria-expanded={open && mode === 'import'}
          onClick={() => {
            if (open && mode === 'import') setOpen(false);
            else {
              setMode('import');
              setOpen(true);
            }
          }}
        >
          <Upload size={13} aria-hidden="true" />
          <span>Import SKILL.md</span>
        </button>
      </div>

      {open ? (
        <section className="hb-drawer hb-drawer--sheet" aria-label="Teach habit by example studio">
          <div className="hb-drawer__head">
            <div className="hb-tabs" role="tablist" aria-label="Habit creation mode">
              <button
                type="button"
                role="tab"
                className="hb-tab"
                aria-selected={mode === 'example'}
                data-active={mode === 'example' ? 'true' : 'false'}
                onClick={() => {
                  setMode('example');
                  setError(null);
                }}
              >
                Before / After example
              </button>
              <button
                type="button"
                role="tab"
                className="hb-tab"
                aria-selected={mode === 'import'}
                data-active={mode === 'import' ? 'true' : 'false'}
                onClick={() => {
                  setMode('import');
                  setError(null);
                }}
              >
                Import SKILL.md
              </button>
            </div>

            <button
              type="button"
              className="hb-btn hb-btn--dense"
              aria-label="Close studio"
              onClick={() => setOpen(false)}
            >
              <X size={13} aria-hidden="true" />
              <span>Close</span>
            </button>
          </div>

          {mode === 'example' ? (
            <>
              <p id={teachVoiceId} className="hb-voice ch-consent">
                <span className="hb-voice-self">Private to {agentName}</span>
                <span className="hb-voice-part">stays on your skills shelf until shared</span>
                <span className="hb-voice-part">drafts to Pending review</span>
              </p>

              <div className="hb-grid">
                <label className="hb-field">
                  <span className="hb-label">Habit name (optional)</span>
                  <input
                    type="text"
                    className="hb-input"
                    aria-describedby={teachVoiceId}
                    maxLength={64}
                    placeholder="e.g. crisp-release-notes"
                    value={name}
                    disabled={busy}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label className="hb-field">
                  <span className="hb-label">Trigger keywords (comma-separated)</span>
                  <input
                    type="text"
                    className="hb-input"
                    aria-describedby={teachVoiceId}
                    placeholder="changelog, release notes, ship summary"
                    value={keywordsText}
                    disabled={busy}
                    onChange={(e) => setKeywordsText(e.target.value)}
                  />
                </label>
              </div>

              <label className="hb-field">
                <span className="hb-label">When should {agentName} use this habit?</span>
                <input
                  type="text"
                  className="hb-input"
                  aria-describedby={teachVoiceId}
                  maxLength={240}
                  placeholder="When summarizing a pull request or release for teammates"
                  value={description}
                  disabled={busy}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>

              <div className="hb-grid">
                <label className="hb-field">
                  <span className="hb-label">Before / Input example</span>
                  <textarea
                    className="hb-textarea"
                    aria-describedby={teachVoiceId}
                    placeholder="Paste a rough prompt, raw notes, or previous output you want improved…"
                    value={inputExample}
                    disabled={busy}
                    onChange={(e) => setInputExample(e.target.value)}
                  />
                </label>
                <label className="hb-field">
                  <span className="hb-label">After / Desired output</span>
                  <textarea
                    className="hb-textarea"
                    aria-describedby={teachVoiceId}
                    placeholder="Paste the exact shape, tone, or structure you want next time…"
                    value={desiredOutput}
                    disabled={busy}
                    onChange={(e) => setDesiredOutput(e.target.value)}
                  />
                </label>
              </div>

              <label className="hb-field">
                <span className="hb-label">Rules &amp; notes (optional)</span>
                <textarea
                  className="hb-textarea"
                  aria-describedby={teachVoiceId}
                  style={{ minHeight: 60 }}
                  placeholder="Keep bullets under 12 words; skip marketing adjectives; call out breaking changes first."
                  value={notes}
                  disabled={busy}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>

              <div className="hb-foot">
                <span className="hb-consent ch-consent">
                  <Shield size={13} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                  Secrets, API keys, and emails are automatically redacted before saving.
                </span>
                <button
                  type="button"
                  className="hb-btn hb-btn--primary"
                  disabled={busy}
                  onClick={() => void handleTeachSubmit()}
                >
                  {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <BookOpen size={14} aria-hidden="true" />}
                  <span>{busy ? 'Synthesizing…' : 'Draft habit for review'}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <p id={importVoiceId} className="hb-voice ch-consent">
                <span className="hb-voice-self">Private to {agentName}</span>
                <span className="hb-voice-part">stays on your skills shelf until shared</span>
                <span className="hb-voice-part">sanitized before Pending review</span>
              </p>
              <div className="hb-foot">
                <span className="hb-meta">YAML frontmatter (`name`, `description`, `trigger_keywords`) + Markdown body.</span>
                <label className="hb-btn hb-btn--dense" style={{ position: 'relative' }}>
                  <Upload size={13} aria-hidden="true" />
                  <span>Choose .md file</span>
                  <input
                    type="file"
                    accept=".md,.markdown,text/markdown,text/plain"
                    className="hb-file-input"
                    onChange={handleFileSelected}
                  />
                </label>
              </div>
              <textarea
                aria-label="SKILL.md content"
                aria-describedby={importVoiceId}
                className="hb-textarea hb-textarea--mono"
                style={{ minHeight: 160 }}
                placeholder={'---\nname: crisp-release-notes\ndescription: Summarize release notes concisely\ntrigger_keywords:\n  - release\n---\n\n## Procedure\n- Lead with user impact.'}
                value={importText}
                disabled={busy}
                onChange={(e) => setImportText(e.target.value)}
              />
              <div className="hb-foot">
                <span className="hb-consent ch-consent">Validated and sanitized before landing in Pending review.</span>
                <button
                  type="button"
                  className="hb-btn hb-btn--primary"
                  disabled={busy}
                  onClick={() => void handleImportSubmit()}
                >
                  {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Upload size={14} aria-hidden="true" />}
                  <span>{busy ? 'Importing…' : 'Import to Pending review'}</span>
                </button>
              </div>
            </>
          )}

          {error ? <p className="hb-error" role="alert">{error}</p> : null}

          {macExportMd ? (
            <div className="hb-studio">
              <div className="hb-foot">
                <span className="hb-consent ch-consent">Portable SKILL.md (Mac memory mode — zero cloud write)</span>
                <div className="hb-toolbar" style={{ marginTop: 0 }}>
                  <button
                    type="button"
                    className="hb-btn hb-btn--dense"
                    onClick={() => {
                      void navigator.clipboard?.writeText(macExportMd);
                      toast({ title: 'Copied SKILL.md' });
                    }}
                  >
                    <Copy size={13} aria-hidden="true" />
                    <span>Copy</span>
                  </button>
                  <button type="button" className="hb-btn hb-btn--dense" onClick={() => downloadMd(macExportMd)}>
                    <Download size={13} aria-hidden="true" />
                    <span>Download</span>
                  </button>
                </div>
              </div>
              <pre className="hb-output">{macExportMd}</pre>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
