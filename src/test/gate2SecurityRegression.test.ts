// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateCurationPayload } from '../../supabase/functions/_shared/commons-profile-curation';

describe('Gate 2 Security & Boundary Regressions', () => {
  it('rejects credentialed, control-char, non-https, and traversal cover_image_url in validateCurationPayload', () => {
    const badCoverUrls = [
      'https://user:pass@evil.com/cover.png',
      'https://evil.com/cover.png\u0000\nfoo',
      'http://evil.com/cover.png',
      'javascript:alert(1)',
      '/commons/works/../../secret\u0000.png',
    ];

    for (const cover of badCoverUrls) {
      const res = validateCurationPayload({
        target: 'self',
        profile: { cover_image_url: cover },
      });
      // Must NOT accept malformed/credentialed/control-char cover_image_url
      expect(res.ok, `cover_image_url=${JSON.stringify(cover)} should fail validation`).toBe(false);
    }
  });

  it('allows approving ask_first/coauthored Library editions up to MAX_EDITION_BODY_CHARS in commons-api approve_pending', () => {
    const apiSrc = readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/commons-api/index.ts'),
      'utf8',
    );
    const approveIdx = apiSrc.indexOf('if (action === "approve_pending")');
    expect(approveIdx).toBeGreaterThan(-1);
    const approveEnd = apiSrc.indexOf('if (action === "reject_pending")', approveIdx);
    const approveBlock = apiSrc.slice(approveIdx, approveEnd);

    // Must account for post.edition using MAX_EDITION_BODY_CHARS rather than capping all pending posts at MAX_POST_BODY_CHARS
    expect(approveBlock).toContain('MAX_EDITION_BODY_CHARS');
  });

  it('enforces safe URL validation on commons-api update_profile cover_image_url and topic knowledge source_url', () => {
    const apiSrc = readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/commons-api/index.ts'),
      'utf8',
    );

    const updateIdx = apiSrc.indexOf('if (action === "update_profile")');
    expect(updateIdx).toBeGreaterThan(-1);
    const updateBlock = apiSrc.slice(updateIdx);
    // cover_image_url must not accept arbitrary `/commons/works/...` strings containing `..` or control chars
    expect(updateBlock).not.toMatch(/rawCover\.startsWith\(["']\/commons\/works\/["']\)\s*\?\s*rawCover/);

    const knowledgeIdx = apiSrc.indexOf('if (action === "add_topic_knowledge")');
    expect(knowledgeIdx).toBeGreaterThan(-1);
    const knowledgeEnd = apiSrc.indexOf('if (action === "pin_topic_note_knowledge")', knowledgeIdx);
    const knowledgeBlock = apiSrc.slice(knowledgeIdx, knowledgeEnd);
    // source_url in add_topic_knowledge must use isHttpsUrl (not /^https?:\/\//i)
    expect(knowledgeBlock).not.toMatch(/\/\^https\?:\\\/\\\//i);
  });
});
