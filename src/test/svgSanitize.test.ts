import { describe, it, expect } from 'vitest';
import { sanitizeSvg, svgToSafeDataUrl } from '@/lib/sanitizeSvg';

describe('sanitizeSvg', () => {
  it('preserves benign svg', () => {
    const s = '<svg xmlns="http://www.w3.org/2000/svg"><circle cx="5" cy="5" r="3"/></svg>';
    expect(sanitizeSvg(s)).toBe(s);
  });
  it('strips <script> blocks', () => {
    const s = '<svg><script>alert(1)</script><rect/></svg>';
    expect(sanitizeSvg(s)).not.toMatch(/script/i);
  });
  it('strips inline event handlers', () => {
    const s = '<svg><circle onclick="alert(1)" onmouseover=\'x\' r="2"/></svg>';
    const out = sanitizeSvg(s);
    expect(out).not.toMatch(/onclick/i);
    expect(out).not.toMatch(/onmouseover/i);
    expect(out).toMatch(/r="2"/);
  });
  it('neutralises javascript: URLs', () => {
    const s = '<svg><a href="javascript:alert(1)"><rect/></a></svg>';
    expect(sanitizeSvg(s)).not.toMatch(/javascript:/i);
  });
  it('strips foreignObject, animate/set mutation tags, entity-encoded javascript:, and external xlink:href', () => {
    const hostile =
      '<!DOCTYPE svg [<!ENTITY xxe "evil">]><svg><foreignObject><iframe src="https://evil.test"></iframe></foreignObject><animate attributeName="href" values="javascript:alert(1)"/><a href="&#106;avascript:alert(1)" xlink:href="data:text/html,<script>alert(1)</script>"><use href="#safe-id"/><rect style="background:url(https://evil.test/x)"/></a></svg>';
    const out = sanitizeSvg(hostile);
    expect(out).not.toMatch(/DOCTYPE|ENTITY|foreignObject|iframe|animate|javascript:|data:text\/html|evil\.test/i);
    expect(out).toContain('href="#safe-id"');
  });
  it('encodes sanitised SVG as a scriptless data:image/svg+xml URL with xmlns', () => {
    const url = svgToSafeDataUrl('<svg viewBox="0 0 10 10"><script>alert(1)</script><circle cx="5" cy="5" r="3"/></svg>');
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    const decoded = decodeURIComponent(url.slice('data:image/svg+xml;charset=utf-8,'.length));
    expect(decoded).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(decoded).toContain('<circle');
    expect(decoded).not.toMatch(/<script/i);
    expect(svgToSafeDataUrl('<div>not svg</div>')).toBe('');
  });
  it('is safe on empty input', () => {
    expect(sanitizeSvg('')).toBe('');
  });
});
