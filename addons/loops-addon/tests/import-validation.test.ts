/**
 * Unit tests for the untrusted loop importer.
 *
 * Run from addons/loops-addon:
 *   npx esbuild tests/import-validation.test.ts --bundle --platform=node \
 *     --outfile=dist/import-validation.cjs --log-level=error && node dist/import-validation.cjs
 */

import assert from 'assert';
import { validateLoopDrafts } from '../src/services/loopImport';

let passed = 0;
let failed = 0;

function check(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed++;
    console.log(`  NOT OK  ${name}`);
    console.log(`        ${(e as Error).message}`);
  }
}

const valid = {
  id: 'loop-midskills-wallet-1',
  name: 'Midskills · Wallet',
  description: 'Seeded from a Midskills pack.',
  status: 'draft',
  tag: 'custom',
  nodes: [
    { id: 'n1', type: 'vault-read', label: 'Read Midskills · Wallet' },
    { id: 'n2', type: 'agent-action', label: 'Plan with MeShell', sourceId: 'agent-7' },
    { id: 'n3', type: 'verifier', label: 'Check the plan' },
  ],
  edges: [
    { from: 'n1', to: 'n2' },
    { from: 'n2', to: 'n3' },
  ],
  createdAt: '2026-12-20T00:00:00.000Z',
};

const clone = (patch: Record<string, unknown> = {}) => ({ ...valid, ...patch });

console.log('\nAccepts');
check('a valid seed array', () => {
  const r = validateLoopDrafts([valid], new Set());
  assert.ok(r.ok);
  assert.strictEqual(r.loops.length, 1);
  assert.strictEqual(r.loops[0].id, valid.id);
  assert.strictEqual(r.loops[0].nodes[1].sourceId, 'agent-7');
});
check('a single loop object', () => {
  const r = validateLoopDrafts(valid, new Set());
  assert.ok(r.ok);
  assert.strictEqual(r.loops.length, 1);
});
check('defaults status and tag when absent', () => {
  const { status, tag, ...rest } = valid;
  const r = validateLoopDrafts(rest, new Set());
  assert.ok(r.ok);
  assert.strictEqual(r.loops[0].status, 'draft');
  assert.strictEqual(r.loops[0].tag, 'custom');
});
check('cycles are allowed (existing loops have them)', () => {
  const r = validateLoopDrafts(clone({ edges: [{ from: 'n1', to: 'n2' }, { from: 'n2', to: 'n3' }, { from: 'n3', to: 'n1' }] }), new Set());
  assert.ok(r.ok);
});

console.log('\nRejects');
check('an unknown node type', () => {
  const r = validateLoopDrafts(clone({ nodes: [{ id: 'n1', type: 'rm-rf', label: 'Bad' }], edges: [] }), new Set());
  assert.ok(!r.ok);
  assert.ok(r.error.includes('unknown node type'));
});
check('a dangling edge', () => {
  const r = validateLoopDrafts(clone({ edges: [{ from: 'n1', to: 'n9' }] }), new Set());
  assert.ok(!r.ok);
  assert.ok(r.error.includes('missing node'));
});
check('duplicate node ids', () => {
  const r = validateLoopDrafts(clone({ nodes: [{ id: 'n1', type: 'verifier', label: 'A' }, { id: 'n1', type: 'verifier', label: 'B' }], edges: [] }), new Set());
  assert.ok(!r.ok);
  assert.ok(r.error.includes('duplicate node id'));
});
check('an id with characters the bucket refuses', () => {
  const r = validateLoopDrafts(clone({ id: 'loop with spaces' }), new Set());
  assert.ok(!r.ok);
  assert.ok(r.error.includes('characters'));
});
check('a loop with no nodes', () => {
  const r = validateLoopDrafts(clone({ nodes: [] }), new Set());
  assert.ok(!r.ok);
});
check('non-object input', () => {
  const r = validateLoopDrafts('hello', new Set());
  assert.ok(!r.ok);
});

console.log('\nDe-duplication');
check('an id that already exists is skipped, not overwritten', () => {
  const r = validateLoopDrafts([valid], new Set([valid.id]));
  assert.ok(r.ok);
  assert.strictEqual(r.loops.length, 0);
  assert.deepStrictEqual(r.skipped, [valid.id]);
});
check('a duplicate inside the same import is skipped once', () => {
  const r = validateLoopDrafts([valid, valid], new Set());
  assert.ok(r.ok);
  assert.strictEqual(r.loops.length, 1);
  assert.deepStrictEqual(r.skipped, [valid.id]);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
