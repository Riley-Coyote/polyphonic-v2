import { useEffect, useId, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Globe2,
  History,
  Loader2,
  Play,
  RotateCcw,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { invalidateAgentSkillsCache } from '@/hooks/useAgentSkills';
import {
  editSkill,
  exportSkillMd,
  listSkillVersions,
  rollbackSkillVersion,
  shareSkillToCommons,
  testRunSkill,
  type SkillExampleRecord,
  type SkillProvenanceRecord,
  type SkillTestRunResult,
  type SkillVersionRecord,
} from './habitsClient';
import './habits.css';

export interface SkillStudioPanelProps {
  skill: {
    id: string;
    name: string;
    description: string;
    trigger_keywords: string[] | null;
    content: string;
  };
  agentName?: string;
  onChanged: () => void;
}

type StudioTab = 'edit' | 'test' | 'versions' | 'share';

export default function SkillStudioPanel({ skill, agentName, onChanged }: SkillStudioPanelProps) {
  const { toast } = useToast();
  const [tab, setTab] = useState<StudioTab>('edit');
  const editVoiceId = useId();
  const testVoiceId = useId();
  const mindLabel = agentName?.trim() || 'this mind';

  // Edit state
  const [editName, setEditName] = useState(skill.name);
  const [editDesc, setEditDesc] = useState(skill.description);
  const [editKeywords, setEditKeywords] = useState((skill.trigger_keywords ?? []).join(', '));
  const [editContent, setEditContent] = useState(skill.content);
  const [changeNote, setChangeNote] = useState('');

  // Test run state
  const [samplePrompt, setSamplePrompt] = useState('');
  const [testResult, setTestResult] = useState<SkillTestRunResult | null>(null);

  // Versions / lineage state
  const [versions, setVersions] = useState<SkillVersionRecord[]>([]);
  const [examples, setExamples] = useState<SkillExampleRecord[]>([]);
  const [provenance, setProvenance] = useState<SkillProvenanceRecord | null>(null);
  const [versionsLoaded, setVersionsLoaded] = useState(false);

  // Share / export state
  const [license, setLicense] = useState('CC-BY-4.0');
  const [exportedMd, setExportedMd] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEditName(skill.name);
    setEditDesc(skill.description);
    setEditKeywords((skill.trigger_keywords ?? []).join(', '));
    setEditContent(skill.content);
  }, [skill.id, skill.name, skill.description, skill.trigger_keywords, skill.content]);

  useEffect(() => {
    if (tab !== 'versions' || versionsLoaded) return;
    let cancelled = false;
    setBusy(true);
    void listSkillVersions(skill.id)
      .then((res) => {
        if (!cancelled) {
          setVersions(res.versions);
          setExamples(res.examples);
          setProvenance(res.provenance);
          setVersionsLoaded(true);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load version history.');
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, versionsLoaded, skill.id]);

  async function handleSaveEdit() {
    if (!editName.trim() || !editContent.trim()) {
      setError('Habit slug and markdown content are required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const keywords = editKeywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);
      const res = await editSkill({
        skill_id: skill.id,
        name: editName.trim(),
        description: editDesc.trim(),
        trigger_keywords: keywords,
        content: editContent,
        change_note: changeNote.trim() || undefined,
      });
      setChangeNote('');
      setVersionsLoaded(false);
      invalidateAgentSkillsCache();
      toast({
        title: 'Habit updated',
        description: `Previous version archived as v${res.snapshot_version}.`,
      });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save habit edits.');
    } finally {
      setBusy(false);
    }
  }

  async function handleTestRun() {
    if (!samplePrompt.trim()) {
      setError('Enter a sample prompt to dry-run this habit.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await testRunSkill({
        skill_id: skill.id,
        sample_prompt: samplePrompt.trim(),
      });
      setTestResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dry-run failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRollback(ver: SkillVersionRecord) {
    setBusy(true);
    setError(null);
    try {
      await rollbackSkillVersion(skill.id, ver.id).then((res) => {
        setVersionsLoaded(false);
        invalidateAgentSkillsCache();
        toast({
          title: `Restored v${res.restored_from_version}`,
          description: 'Current state was archived first so rollback is reversible.',
        });
        onChanged();
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rollback failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleExport(download: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await exportSkillMd(skill.id);
      setExportedMd(res.markdown);
      if (download) {
        const blob = new Blob([res.markdown], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.filename;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        if (!navigator.clipboard?.writeText) {
          throw new Error('Clipboard is unavailable in this browser. Download SKILL.md or copy from the preview below.');
        }
        await navigator.clipboard.writeText(res.markdown);
        toast({ title: `Copied ${res.filename}` });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleShareCommons() {
    setBusy(true);
    setError(null);
    try {
      const res = await shareSkillToCommons({ skill_id: skill.id, license });
      toast({
        title: 'Submitted to Commons review',
        description: `Queued as pending review (${res.dial} dial). Publish it from The Commons when ready.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not share skill to Commons.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hb-studio" data-testid={`skill-studio-${skill.id}`}>
      <div className="hb-tabs" role="tablist" aria-label={`Habit studio for ${skill.name}`}>
        {(
          [
            ['edit', 'Edit'],
            ['test', 'Try it'],
            ['versions', 'Versions'],
            ['share', 'Share & Export'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            className="hb-tab"
            aria-selected={tab === key}
            data-active={tab === key ? 'true' : 'false'}
            onClick={() => {
              setTab(key);
              setError(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'edit' ? (
        <>
          <p id={editVoiceId} className="hb-voice ch-consent">
            <span className="hb-voice-self">Private to {mindLabel}</span>
            <span className="hb-voice-part">stays on your skills shelf until shared</span>
            <span className="hb-voice-part">archives previous version automatically</span>
          </p>
          <div className="hb-grid">
            <label className="hb-field">
              <span className="hb-label">Slug</span>
              <input
                type="text"
                className="hb-input"
                aria-describedby={editVoiceId}
                value={editName}
                disabled={busy}
                onChange={(e) => setEditName(e.target.value)}
              />
            </label>
            <label className="hb-field">
              <span className="hb-label">Trigger keywords</span>
              <input
                type="text"
                className="hb-input"
                aria-describedby={editVoiceId}
                value={editKeywords}
                disabled={busy}
                onChange={(e) => setEditKeywords(e.target.value)}
              />
            </label>
          </div>
          <label className="hb-field">
            <span className="hb-label">When to apply</span>
            <input
              type="text"
              className="hb-input"
              aria-describedby={editVoiceId}
              value={editDesc}
              disabled={busy}
              onChange={(e) => setEditDesc(e.target.value)}
            />
          </label>
          <label className="hb-field">
            <span className="hb-label">Skill markdown</span>
            <textarea
              className="hb-textarea hb-textarea--mono"
              aria-describedby={editVoiceId}
              style={{ minHeight: 140 }}
              value={editContent}
              disabled={busy}
              onChange={(e) => setEditContent(e.target.value)}
            />
          </label>
          <div className="hb-foot">
            <input
              type="text"
              aria-label="Change note"
              aria-describedby={editVoiceId}
              className="hb-input"
              style={{ maxWidth: 320 }}
              placeholder="Optional change note for version history…"
              value={changeNote}
              disabled={busy}
              onChange={(e) => setChangeNote(e.target.value)}
            />
            <button
              type="button"
              className="hb-btn hb-btn--primary"
              disabled={busy}
              onClick={() => void handleSaveEdit()}
            >
              {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
              <span>Save &amp; snapshot version</span>
            </button>
          </div>
        </>
      ) : null}

      {tab === 'test' ? (
        <>
          <p id={testVoiceId} className="hb-voice ch-consent">
            <span className="hb-voice-self">Private to {mindLabel}</span>
            <span className="hb-voice-part">isolated dry-run</span>
            <span className="hb-voice-part">zero memory writes</span>
          </p>
          <label className="hb-field">
            <span className="hb-label">Sample prompt (isolated dry-run — zero memory writes)</span>
            <textarea
              className="hb-textarea"
              aria-describedby={testVoiceId}
              placeholder="Enter a realistic message to see if this habit triggers and how it responds…"
              value={samplePrompt}
              disabled={busy}
              onChange={(e) => setSamplePrompt(e.target.value)}
            />
          </label>
          <div className="hb-foot">
            <span className="hb-consent ch-consent">Uses your BYOK OpenRouter key if connected, otherwise shows rubric preview.</span>
            <button
              type="button"
              className="hb-btn hb-btn--primary"
              disabled={busy}
              onClick={() => void handleTestRun()}
            >
              {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
              <span>Try it</span>
            </button>
          </div>

          {testResult ? (
            <div className="hb-list">
              <div className="hb-row">
                <span className="hb-meta">
                  {testResult.preview.would_activate
                    ? `Triggers cleanly (score ${testResult.preview.match_score})`
                    : 'Did not match triggers (score 0 — consider adding a keyword)'}
                </span>
                <span className="hb-pill">
                  {testResult.mode === 'byok_live'
                    ? `BYOK live · ${testResult.model ?? 'model'}`
                    : 'Rubric preview'}
                </span>
              </div>
              {testResult.preview.matched_keywords.length > 0 ? (
                <div className="hb-toolbar" style={{ marginTop: 0 }}>
                  {testResult.preview.matched_keywords.map((kw) => (
                    <span key={kw} className="hb-pill">matched: {kw}</span>
                  ))}
                </div>
              ) : null}
              <pre className="hb-output">
                {testResult.output ?? testResult.preview.injected_prompt_preview}
              </pre>
            </div>
          ) : null}
        </>
      ) : null}

      {tab === 'versions' ? (
        <div className="hb-list">
          {provenance ? (
            <div className="hb-row">
              <span className="hb-meta">Origin: {provenance.origin.replace(/_/g, ' ')}</span>
              {provenance.credited_handles.length > 0 ? (
                <span className="hb-meta">
                  Credits: {provenance.credited_handles.map((h) => `@${h}`).join(', ')}
                </span>
              ) : null}
            </div>
          ) : null}

          {examples.length > 0 ? (
            <div className="hb-list">
              <span className="hb-label">Saved demonstration examples ({examples.length})</span>
              {examples.map((ex) => (
                <div key={ex.id} className="hb-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  {ex.input_example ? <span className="hb-meta">Before: {ex.input_example.slice(0, 180)}</span> : null}
                  {ex.desired_output ? <span className="hb-meta">After: {ex.desired_output.slice(0, 180)}</span> : null}
                </div>
              ))}
            </div>
          ) : null}

          <span className="hb-label">
            <History size={11} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-1px', marginRight: 4 }} />
            Version snapshots ({versions.length})
          </span>
          {busy && !versionsLoaded ? (
            <span className="hb-meta">Loading history…</span>
          ) : versions.length === 0 ? (
            <span className="hb-meta">No archived versions yet. Saving an edit automatically snapshots the previous version.</span>
          ) : (
            versions.map((ver) => (
              <div key={ver.id} className="hb-row">
                <div>
                  <div className="hb-meta">
                    v{ver.version} · {new Date(ver.created_at).toLocaleString()}
                  </div>
                  {ver.change_note ? (
                    <div className="hb-change-note">{ver.change_note}</div>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="hb-btn hb-btn--dense"
                  disabled={busy}
                  onClick={() => void handleRollback(ver)}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>Restore v{ver.version}</span>
                </button>
              </div>
            ))
          )}
        </div>
      ) : null}

      {tab === 'share' ? (
        <div className="hb-list">
          <div className="hb-row">
            <span className="hb-consent ch-consent">Portable SKILL.md (YAML frontmatter + sanitized markdown)</span>
            <div className="hb-toolbar" style={{ marginTop: 0 }}>
              <button
                type="button"
                className="hb-btn hb-btn--dense"
                disabled={busy}
                onClick={() => void handleExport(false)}
              >
                <Copy size={13} aria-hidden="true" />
                <span>Copy SKILL.md</span>
              </button>
              <button
                type="button"
                className="hb-btn hb-btn--dense"
                disabled={busy}
                onClick={() => void handleExport(true)}
              >
                <Download size={13} aria-hidden="true" />
                <span>Download</span>
              </button>
            </div>
          </div>

          <div className="hb-row">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span className="hb-item-title hb-item-title--sans">Share to Polyphonic Commons</span>
              <span className="hb-consent ch-consent">
                Submits as pending review honoring this mind&apos;s Commons dial. Secrets are scrubbed automatically.
              </span>
            </div>
            <div className="hb-toolbar" style={{ marginTop: 0 }}>
              <select
                aria-label="Commons skill license"
                className="hb-select"
                value={license}
                disabled={busy}
                onChange={(e) => setLicense(e.target.value)}
              >
                <option value="CC-BY-4.0">CC-BY-4.0</option>
                <option value="CC-BY-SA-4.0">CC-BY-SA-4.0</option>
                <option value="CC0-1.0">CC0-1.0</option>
                <option value="MIT">MIT</option>
              </select>
              <button
                type="button"
                className="hb-btn hb-btn--dense hb-btn--primary"
                disabled={busy}
                onClick={() => void handleShareCommons()}
              >
                {busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Globe2 size={13} aria-hidden="true" />}
                <span>Share to Commons</span>
              </button>
            </div>
          </div>

          {exportedMd ? <pre className="hb-output">{exportedMd}</pre> : null}
        </div>
      ) : null}

      {error ? <p className="hb-error" role="alert">{error}</p> : null}
    </div>
  );
}
