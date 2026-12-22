import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// The Commons sets its type from one scale (src/components/guide/windowTokens.css).
// These checks keep the next screen from adding a size or weight of its own.
const repo = process.cwd();
const tokens = readFileSync(join(repo, 'src/components/guide/windowTokens.css'), 'utf8');
const sheets: string[] = [];
const collect = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) collect(path);
    else if (name.endsWith('.css') && name !== 'print.css') sheets.push(path);
  }
};
collect(join(repo, 'src/features/commons'));

type Rule = { selector: string; body: string; print: boolean };

/** Innermost rules with the at-rules around them. */
function rules(css: string): Rule[] {
  const out: Rule[] = [];
  const stack: { selector: string; start: number; parent: boolean }[] = [];
  let from = 0;
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length));
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '{') {
      stack.push({ selector: clean.slice(from, i).trim(), start: i + 1, parent: false });
      from = i + 1;
    } else if (ch === '}') {
      const open = stack.pop();
      if (open && stack.length) stack[stack.length - 1].parent = true;
      if (open && !open.parent) {
        const print = stack.some((s) => /@media\s+print/.test(s.selector));
        out.push({ selector: open.selector, body: clean.slice(open.start, i), print });
      }
      from = i + 1;
    }
  }
  return out;
}

const SIZE = /^var\(--ch-size-(label|text|reading|title|name|display|field)\)( !important)?$/;

describe('Commons type scale', () => {
  it('names six sizes and two faces in one place', () => {
    for (const role of ['label', 'text', 'reading', 'title', 'name', 'display']) {
      expect(tokens).toMatch(new RegExp(`--ch-size-${role}:`));
    }
    expect(tokens).toMatch(/--ch-face-interface:/);
    expect(tokens).toMatch(/--ch-face-edition:/);
  });

  it('sets every size on a Commons screen from the scale', () => {
    const offenders: string[] = [];
    for (const file of sheets) {
      for (const rule of rules(readFileSync(file, 'utf8'))) {
        if (rule.print) continue; // paper is set in points
        for (const [, value] of rule.body.matchAll(/(?:^|[;{\s])font-size:\s*([^;]+)/g)) {
          const v = value.trim();
          // Maths keeps sizes relative to the text around it; 0 hides a label behind its icon.
          const allowed = SIZE.test(v) || v === 'inherit' || v === '0' || /equation/.test(rule.selector);
          if (!allowed) offenders.push(`${relative(repo, file)} ${rule.selector} → ${v}`);
        }
        for (const [, value] of rule.body.matchAll(/(?:^|[;{\s])font:\s*([^;]+)/g)) {
          const v = value.trim();
          if (v !== 'inherit' && !/var\(--ch-size-/.test(v)) offenders.push(`${relative(repo, file)} ${rule.selector} → font: ${v}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('sets nothing a person reads below 13px', () => {
    // The Attention's newspaper furniture is raised in its own pass, and the cards a chat
    // embeds are the chat's to set; every other Commons sheet keeps to the minimum.
    const exempt = /attention\/attention(-strip)?\.css$|components\/inline-commons-cards\.css$/;
    const offenders: string[] = [];
    for (const file of sheets) {
      if (exempt.test(file)) continue;
      for (const rule of rules(readFileSync(file, 'utf8'))) {
        if (rule.print) continue;
        for (const [, role, px] of rule.body.matchAll(/--ch-size-(label|text|reading|title|name|field):\s*([\d.]+)px/g)) {
          if (Number(px) < 13) offenders.push(`${relative(repo, file)} ${rule.selector} → ${role} ${px}px`);
        }
      }
    }
    for (const [, px] of tokens.matchAll(/--ch-size-(?:label|text|reading|title|name):\s*([\d.]+)px/g)) {
      expect(Number(px)).toBeGreaterThanOrEqual(13);
    }
    expect(offenders).toEqual([]);
  });

  it('uses three weights, with a paper’s light setting as the one exception', () => {
    const offenders: string[] = [];
    for (const file of sheets) {
      const paper = file.endsWith('library/reading.css');
      for (const rule of rules(readFileSync(file, 'utf8'))) {
        if (rule.print) continue;
        for (const [, value] of rule.body.matchAll(/(?:^|[;{\s])font-weight:\s*([^;]+)/g)) {
          const v = value.trim();
          const allowed = ['400', '500', '600', 'inherit'].includes(v) || (paper && v === '380');
          if (!allowed) offenders.push(`${relative(repo, file)} ${rule.selector} → ${v}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps Inter for published editions only', () => {
    const offenders = sheets.filter((file) => /['"]Inter['"]/.test(readFileSync(file, 'utf8')));
    expect(offenders.map((f) => relative(repo, f))).toEqual([]);
  });
});
