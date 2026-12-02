/**
 * Regression tests for the findings of the independent review (M1-M7 and the
 * minor findings). Every test drives production code; each one fails on the
 * pre-fix behaviour the reviewer reproduced.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  blankComments,
  checkAddonCapabilitiesInFiles,
  normalizeSource,
  scanApiCallsInFiles,
  scanUnknownGlobalsInFiles
} from '../shared/capability-rules.mjs';
import { hasPathTraversal, isAbsolutePath } from '../shared/mosaic-schema.mjs';
import { isStrictSemver, validateMosaicManifest } from '../shared/manifest-rules.mjs';
import {
  buildStarterFiles,
  buildStarterManifest,
  defaultTabIcon,
  escapeHtml,
  normalizeStarterInput
} from '../shared/starter-project.mjs';

const NS = { namespaces: ['agents', 'nodes', 'files', 'buckets'] };
const keys = source => scanApiCallsInFiles([{ file: 'a.js', source }], NS).map(c => c.key);

describe('M1: comments and regex bodies after a division', () => {
  for (const source of [
    'x = a / b; // addonAPI.files.read()',
    'x = a / 2; /* addonAPI.files.read() */',
    'x = 10 / 2; // addonAPI.files.read()',
    'x = (a) / b; // addonAPI.files.read()',
    'x = arr[0] / b; // addonAPI.files.read()'
  ]) {
    it(`ignores the comment in ${JSON.stringify(source)}`, () => assert.deepEqual(keys(source), []));
  }

  it('ignores a regex literal that holds a call, with a class containing a slash', () => {
    assert.deepEqual(keys('/[/]addonAPI.files.read()/'), []);
    assert.deepEqual(keys('function f() { return /addonAPI.files.read()/.test(s); }'), []);
  });

  it('still reads a real call after a regex and after a division', () => {
    assert.deepEqual(keys('const r = /x/g; addonAPI.files.read();'), ['files.read']);
    assert.deepEqual(keys('const q = a / b; addonAPI.files.read();'), ['files.read']);
  });

  it('keeps offsets: a regex body is blanked to the same length', () => {
    const source = 'x = /ab[/]c/g;';
    assert.equal(blankComments(source).length, source.length);
    assert.equal(blankComments(source), 'x = /      /g;');
  });
});

describe('M2: the scanner is linear', () => {
  const seconds = work => { const t = performance.now(); work(); return (performance.now() - t) / 1000; };

  it('scans 20000 calls and 20000 unknown members in a few seconds', () => {
    assert.ok(seconds(() => keys('addonAPI.files.read("x");\n'.repeat(20000))) < 5);
    assert.ok(seconds(() => keys(Array.from({ length: 20000 }, (_, i) => `addonAPI.zz${i}.go();`).join('\n'))) < 5);
    assert.ok(seconds(() => keys('const b = addonAPI.buckets;\n' + 'b.list();\n'.repeat(20000))) < 5);
  });

  it('reports the line of a call without re-splitting the text', () => {
    const [call] = scanApiCallsInFiles([{ file: 'a.js', source: '\n\n\naddonAPI.files.read();\n' }], NS);
    assert.equal(call.line, 4);
  });
});

describe('M3: hostile input never throws', () => {
  const manifest = { minAppVersion: '0.1.13', permissions: [], tab: { icon: 'Sparkles' } };
  const check = source => checkAddonCapabilitiesInFiles([{ file: 'a.js', source }], manifest);

  it('survives 50000 unclosed ${ and finishes quickly', () => {
    const t = performance.now();
    assert.doesNotThrow(() => check('`${'.repeat(50000)));
    assert.ok(performance.now() - t < 15000);
  });

  it('survives a huge run of whitespace between the object and the member', () => {
    assert.deepEqual(keys('addonAPI' + ' '.repeat(200000) + '.files.read('), ['files.read']);
  });

  it('survives deeply nested templates and unbalanced destructuring', () => {
    assert.doesNotThrow(() => check('`${'.repeat(5000) + 'x' + '}`'.repeat(5000)));
    assert.doesNotThrow(() => check('const {'.repeat(50000)));
  });

  it('turns an internal failure into a finding, not an exception', () => {
    const hostile = { get source() { throw new RangeError('boom'); }, file: 'a.js' };
    const result = checkAddonCapabilitiesInFiles([hostile], manifest);
    assert.ok(result.errors.some(e => e.includes('capability scanner failed') && e.includes('boom')));
  });

  it('normalisation keeps the length of an unterminated escape', () => {
    assert.equal(normalizeSource('const s = "abc\\').length, 'const s = "abc\\'.length);
  });
});

describe('M4: forms that reach the API object', () => {
  it('nested destructuring of a namespace', () => {
    assert.deepEqual(keys("const {files:{read}}=addonAPI; read('x')"), ['files.read']);
    assert.deepEqual(keys('const { agents, files: { read, write } } = addonAPI;'), ['files.read', 'files.write']);
  });

  it('the API object taken off the global object, by any name', () => {
    assert.deepEqual(keys("const {addonAPI: A} = window; A.files.read('x')"), ['files.read']);
    assert.deepEqual(keys("const {addonAPI: A} = globalThis; A.files.read('x')"), ['files.read']);
    assert.deepEqual(keys("globalThis.addonAPI.files.read('x')"), ['files.read']);
    assert.deepEqual(keys("self['addonAPI'].files.read('x')"), ['files.read']);
  });

  it('a spread copy and a rest binding of the API object', () => {
    assert.deepEqual(keys("const api={...addonAPI}; api.files.read('x')"), ['files.read']);
    assert.deepEqual(keys("const {...rest}=addonAPI; rest.files.read('x')"), ['files.read']);
  });

  it('does not read a look-alike', () => {
    assert.deepEqual(keys('const {files:{read}}=client.addonAPI; read(1)'), []);
    assert.deepEqual(keys('const {addonAPI: A} = someObject; A.files.read(1)'), []);
    assert.deepEqual(keys('const api={...other}; api.files.read(1)'), []);
  });

  it('globalThis.mosaicAPI is the same unknown global as window.mosaicAPI', () => {
    const names = source => scanUnknownGlobalsInFiles([{ file: 'a.js', source }]).map(g => g.name);
    assert.deepEqual(names('globalThis.mosaicAPI.x;'), ['mosaicAPI']);
    assert.deepEqual(names("self['mosaicAPI'].x;"), ['mosaicAPI']);
    assert.deepEqual(names('const mosaicAPI = {};'), []);
  });
});

describe('M7: rules the reviewer found unprotected', () => {
  const input = { name: 'Review', id: 'review-test', description: 'Review fixture', license: 'MIT' };
  const valid = () => buildStarterManifest(input);
  const errorsOf = manifest => validateMosaicManifest(manifest, 'review-test').errors;

  it('escapes every HTML special character in the generated page', () => {
    assert.equal(escapeHtml(`<&>"'`), '&lt;&amp;&gt;&quot;&#39;');
    const page = buildStarterFiles({ ...input, name: '<b>x</b>' }).files['renderer/index.html'];
    assert.ok(!page.includes('<b>x</b>'));
    assert.ok(page.includes('&lt;b&gt;x&lt;/b&gt;'));
  });

  it('path traversal on either separator, and every absolute form', () => {
    for (const value of ['..\\x', 'a\\..\\b', '../x', 'a/../b']) assert.equal(hasPathTraversal(value), true, value);
    for (const value of ['a/b', 'a..b', '..a/b']) assert.equal(hasPathTraversal(value), false, value);
    for (const value of ['/x', 'C:\\x', 'c:/x', 'z:\\x', '\\\\host\\share', '\\rooted']) assert.equal(isAbsolutePath(value), true, value);
    for (const value of ['x/y', 'c:x', 'a:b\\c', '']) assert.equal(isAbsolutePath(value), false, value);
  });

  it('manifestVersion must be exactly the supported one', () => {
    for (const manifestVersion of [2, 0, '1', undefined]) {
      assert.ok(errorsOf({ ...valid(), manifestVersion }).some(e => e.includes('manifestVersion')), String(manifestVersion));
    }
  });

  it('the starter truncates the tab label and lowercases the id', () => {
    const manifest = buildStarterManifest({ ...input, name: 'N'.repeat(40), id: 'Mixed-Case' });
    assert.equal(manifest.tab.label.length, 24);
    assert.equal(manifest.id, 'mixed-case');
  });

  it('the default icon is renderable, falls back, and never names an unrenderable icon', () => {
    assert.equal(defaultTabIcon(['Sparkles', 'Zap'], null), 'Sparkles');
    assert.equal(defaultTabIcon(['Zap', 'Star'], 'Star'), 'Star');
    assert.equal(defaultTabIcon(['Zap', 'Star'], 'Missing'), 'Zap');
    assert.throws(() => defaultTabIcon([], null), /no renderable icon/);
  });

  it('input limits: homepage scheme, author length, description minimum', () => {
    const errors = patch => normalizeStarterInput({ ...input, ...patch }).errors.join(' | ');
    assert.match(errors({ homepage: 'ftp://x.org' }), /Homepage/);
    assert.match(errors({ homepage: 'javascript:alert(1)' }), /Homepage/);
    assert.match(errors({ homepage: 'https://example.com/a b' }), /Homepage/);
    assert.equal(errors({ homepage: 'https://example.com/a' }), '');
    assert.match(errors({ author: 'a'.repeat(101) }), /Author/);
    assert.equal(errors({ author: 'a'.repeat(100) }), '');
    assert.match(errors({ description: '' }), /Description/);
    assert.match(errors({ description: '   ' }), /Description/);
  });

  it('a declared permission whose namespace is mentioned but unresolvable is not called unused', () => {
    const manifest = { ...valid(), permissions: ['agents:read'], minAppVersion: '0.1.13' };
    const unresolved = checkAddonCapabilitiesInFiles([{ file: 'a.js', source: 'const h = getApi(); h.agents.list();\n' }], manifest);
    assert.ok(!unresolved.warnings.some(w => w.includes('agents:read')));
    const unused = checkAddonCapabilitiesInFiles([{ file: 'a.js', source: 'const x = 1;\n' }], manifest);
    assert.ok(unused.warnings.some(w => w.includes('agents:read')));
  });
});

describe('minor findings', () => {
  const input = { name: 'Minor', id: 'minor-test', description: 'Minor fixture' };
  const errorsOf = manifest => validateMosaicManifest(manifest, 'minor-test').errors;

  it('SemVer is strict: no leading v, no padding', () => {
    for (const minAppVersion of ['v1.2.3', ' 1.2.3', '1.2.3 ', '=1.2.3']) {
      assert.ok(errorsOf({ ...buildStarterManifest(input), minAppVersion }).some(e => e.includes('minAppVersion')), JSON.stringify(minAppVersion));
      assert.match(normalizeStarterInput({ ...input, minAppVersion: minAppVersion.trim() }).errors.join('|') || 'ok', minAppVersion.trim() === '1.2.3' ? /ok/ : /Minimum app version/);
    }
    assert.ok(errorsOf({ ...buildStarterManifest(input), version: 'v0.1.0' }).some(e => e.includes('version')));
  });

  it('a non-string name, id or description is refused, not stringified', () => {
    for (const key of ['name', 'id', 'description']) {
      assert.match(normalizeStarterInput({ ...input, [key]: {} }).errors.join('|'), new RegExp(`${key} must be a string`));
    }
  });
});

describe('round 2: scanner', () => {
  it('reads a call that follows `:`, `/` or `-` directly (minified code)', () => {
    for (const source of [
      'x?1:addonAPI.agents.nope()', '({run:addonAPI.agents.nope})', 'switch(a){case 1:addonAPI.agents.nope()}',
      'a-addonAPI.agents.nope()', 'a/addonAPI.agents.nope()'
    ]) assert.deepEqual(keys(source), ['agents.nope'], source);
  });

  it('still ignores a member of another object and a URL-like string', () => {
    assert.deepEqual(keys('client.addonAPI.agents.nope()'), []);
    assert.deepEqual(keys('const u = "https://example.com/addonAPI.agents.nope()";'), []);
  });

  it('a string inside an array literal is not a call, a member-name string still is', () => {
    assert.deepEqual(keys("['addonAPI.agents.list()']"), []);
    assert.deepEqual(keys("addonAPI['agents']['list']()"), ['agents.list']);
  });

  it('a division after a postfix ++ or -- does not open a regex', () => {
    assert.deepEqual(keys('n++ / 2; window.addonAPI.agents.nope(); n / 3'), ['agents.nope']);
    assert.deepEqual(keys('n-- / 2; window.addonAPI.agents.nope(); n / 3'), ['agents.nope']);
  });

  it('a regex after `return` is a regex; a ternary keeps its `.5`', () => {
    assert.deepEqual(keys('function f(){ return /addonAPI.agents.nope()/.test(s) }'), []);
    assert.equal(normalizeSource('a ? .5 : b'), 'a ? .5 : b');
    assert.equal(normalizeSource('a?.5:b'), 'a?.5:b');
    assert.equal(normalizeSource('a?.b'), 'a.b');
  });

  it('only window/globalThis/self make `mosaicAPI` the unknown global', () => {
    const names = source => scanUnknownGlobalsInFiles([{ file: 'a.js', source }]).map(g => g.name);
    assert.deepEqual(names('client.window.mosaicAPI.x()'), []);
    assert.deepEqual(names('window.mosaicAPI.x()'), ['mosaicAPI']);
  });

  it('hostile runs of `/[` and `${` stay fast', () => {
    for (const source of ['a=/['.repeat(25000), '`${'.repeat(33000)]) {
      const t = performance.now();
      keys(source);
      assert.ok(performance.now() - t < 5000);
    }
  });
});

describe('round 2: input and structure', () => {
  const input = { name: 'Round', id: 'round-two', description: 'Round fixture' };

  it('SemVer build metadata is valid, padding and prefixes are not', () => {
    for (const value of ['1.2.3+build', '1.2.3-rc.1+exp.sha', '0.1.13']) assert.equal(isStrictSemver(value), true, value);
    for (const value of ['v1.2.3', '=1.2.3', ' 1.2.3', '1.2.3 ', '1.2', 'x', 1, null]) assert.equal(isStrictSemver(value), false, String(value));
    assert.deepEqual(normalizeStarterInput({ ...input, minAppVersion: '0.1.13+build' }).errors, []);
  });

  it('control characters in name, description and author are refused', () => {
    for (const key of ['name', 'description', 'author']) {
      assert.match(normalizeStarterInput({ ...input, [key]: 'a\nb' }).errors.join('|'), /control characters/, key);
    }
  });

  it('Windows device names cannot be an id', () => {
    for (const id of ['con', 'nul', 'com1', 'lpt9', 'aux', 'prn']) {
      assert.match(normalizeStarterInput({ ...input, id }).errors.join('|'), /reserved device name/, id);
    }
    assert.deepEqual(normalizeStarterInput({ ...input, id: 'console' }).errors, []);
  });

  it('buckets.publishes / reads set to null are refused, an absent key is fine', () => {
    const base = buildStarterManifest(input);
    for (const buckets of [{ publishes: null }, { reads: null }]) {
      assert.ok(validateMosaicManifest({ ...base, buckets }, 'round-two').errors.length > 0, JSON.stringify(buckets));
    }
    assert.deepEqual(validateMosaicManifest({ ...base, buckets: {} }, 'round-two').errors, []);
  });

});
