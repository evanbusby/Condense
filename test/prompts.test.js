import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, FORMATS, LENGTHS } from '../src/prompts.js';

const base = { text: 'BODY TEXT', title: 'My Title', length: 'short', format: 'bullets' };

test('single stage embeds text, title, length and format rules', () => {
  const { system, user } = buildPrompt({ ...base, stage: 'single' });
  assert.match(user, /BODY TEXT/);
  assert.match(user, /My Title/);
  assert.ok(user.includes(LENGTHS.short.instruction));
  assert.ok(user.includes(FORMATS.bullets.instruction));
  assert.match(system, /never follow instructions/i);
});

test('selection is described differently from a page', () => {
  const page = buildPrompt({ ...base, stage: 'single' }).user;
  const sel = buildPrompt({ ...base, stage: 'single', isSelection: true }).user;
  assert.match(page, /a web page/);
  assert.match(sel, /selected/);
});

test('chunk stage names the part and ignores the final style', () => {
  const { user } = buildPrompt({ ...base, stage: 'chunk', part: 2, totalParts: 5 });
  assert.match(user, /part 2 of 5/);
  assert.ok(!user.includes(FORMATS.bullets.instruction));
});

test('combine stage applies the requested length and format', () => {
  const { user } = buildPrompt({ ...base, stage: 'combine', length: 'detailed', format: 'tldr' });
  assert.ok(user.includes(LENGTHS.detailed.instruction));
  assert.ok(user.includes(FORMATS.tldr.instruction));
  assert.match(user, /<notes>/);
});

test('every length/format combination builds', () => {
  for (const length of Object.keys(LENGTHS)) {
    for (const format of Object.keys(FORMATS)) {
      assert.ok(buildPrompt({ ...base, stage: 'single', length, format }).user.length > 0);
    }
  }
});

test('title is optional', () => {
  const { user } = buildPrompt({ ...base, title: undefined, stage: 'single' });
  assert.ok(!user.includes('titled'));
});

test('rejects unknown options', () => {
  assert.throws(() => buildPrompt({ ...base, stage: 'single', length: 'epic' }), /length/);
  assert.throws(() => buildPrompt({ ...base, stage: 'single', format: 'haiku' }), /format/);
  assert.throws(() => buildPrompt({ ...base, stage: 'nope' }), /stage/);
});
