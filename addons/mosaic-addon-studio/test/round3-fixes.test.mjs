/**
 * Round-3 findings: running time of the alias discovery (F1), what the scanner
 * reports when a bound stops it (F2), and the rules F3-F5 left unprotected.
 * Every test drives production code.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { SCANNER_LIMITS, checkAddonCapabilitiesInFiles, normalizeSource, scanApiCallsInFiles, scanUnknownGlobalsInFiles } from '../shared/capability-rules.mjs';
import { normalizeStarterInput } from '../shared/starter-project.mjs';

const NAMESPACES = ['agents', 'files', 'nodes', 'buckets'];
const MANIFEST = { id: 'bench', name: 'Bench', version: '1.0.0', description: 'd', permissions: [], tab: { icon: 'Sparkles' } };

const scan = source => {
  const limits = [];
  const calls = scanApiCallsInFiles([{ file: 'a.js', source }], { namespaces: NAMESPACES, onLimit: hit => limits.push(hit) });
  return { keys: calls.map(call => call.key), limits };
};
const seconds = work => { const t = performance.now(); work(); return (performance.now() - t) / 1000; };
const lines = (n, line) => Array.from({ length: n }, (_, i) => line(i)).join('\n');

describe('F1: alias discovery runs in linear time', () => {
  const shapes = {
    'alias flood': n => lines(n, i => `const a${i} = addonAPI;`) + '\na0.agents.list();',
    'reverse chain': n => 'const a0 = addonAPI;\n' + lines(n, i => `const a${i + 1} = a${i};`) + `\na${n}.agents.list();`,
    'namespace bind': n => lines(n, i => `const n${i} = addonAPI.nodes;\nn${i}.list();`),
    'reassigned names': n => lines(n, i => `let r${i} = addonAPI;\nr${i} = null;\nr${i}.agents.nope();`)
  };

  it('190 KB and 489 KB alias floods finish quickly and are still read correctly', () => {
    const small = shapes['alias flood'](8000);
    const large = shapes['alias flood'](20000);
    assert.ok(small.length > 180 * 1024 && large.length > 470 * 1024);

    for (const [source, budget] of [[small, 3], [large, 8]]) {
      let result;
      const elapsed = seconds(() => { result = scan(source); });
      assert.ok(elapsed < budget, `${Math.round(source.length / 1024)} KB took ${elapsed.toFixed(1)} s`);
      assert.deepEqual(result.keys, ['agents.list']);
    }
    assert.ok(seconds(() => checkAddonCapabilitiesInFiles([{ file: 'a.js', source: large }], MANIFEST)) < 10);
  });

  for (const [name, make] of Object.entries(shapes)) {
    it(`${name}: four times the input costs far less than sixteen times the time`, () => {
      scan(make(500));
      const t1 = Math.max(seconds(() => scan(make(5000))), 0.01);
      const t4 = seconds(() => scan(make(20000)));
      assert.ok(t4 / t1 < 10, `x4 input took x${(t4 / t1).toFixed(1)} (quadratic would be x16)`);
    });
  }

  it('does not trade precision for speed: only a name assigned once is an alias', () => {
    assert.deepEqual(scan('let api = addonAPI; api.agents.nope();').keys, ['agents.nope']);
    assert.deepEqual(scan('let api = addonAPI; api = other; api.agents.nope();').keys, []);
    assert.deepEqual(scan('const a = addonAPI; const b = a; const c = b; c.files.nope();').keys, ['files.nope']);
    assert.deepEqual(scan('const { addonAPI: api } = window; api.nodes.nope();').keys, ['nodes.nope']);
    assert.deepEqual(scan('const api = { ...addonAPI }; api.agents.nope();').keys, ['agents.nope']);
    assert.deepEqual(scan('const b = addonAPI.buckets; b.nope();').keys, ['buckets.nope']);
  });

  it('the namespace.method pass only records namespaces; an unknown member is still found by the member pass', () => {
    assert.deepEqual(scan('const a = addonAPI; a.vault.list(); addonAPI["vault"]["get"]();').keys, ['vault.list', 'vault.get']);
    assert.deepEqual(scan('addonAPI.agents.list(); addonAPI.agents["get"]();').keys, ['agents.list', 'agents.get']);
  });

  it('a call to an unknown root method is recorded as a root call', () => {
    const [call] = scanApiCallsInFiles([{ file: 'a.js', source: 'addonAPI.nope();' }], { namespaces: NAMESPACES });
    assert.equal(call.root, true);
    assert.equal(call.method, 'nope');
    assert.deepEqual(scan('addonAPI.nope;').keys, []);
    const { errors } = checkAddonCapabilitiesInFiles([{ file: 'a.js', source: 'addonAPI.nope();' }], MANIFEST);
    assert.ok(errors.some(error => error.includes('addonAPI.nope(), but that does not exist')), errors.join('|'));
  });
});

describe('F2: a bound is reported, not silent', () => {
  const tail = '\naddonAPI.agents.nope();';
  const cases = {
    interpolation: {
      limit: SCANNER_LIMITS.interpolation,
      make: n => 'const s = `${' + 'x'.repeat(n) + '}`;' + tail,
      kind: /template interpolation longer than/
    },
    regex: {
      limit: SCANNER_LIMITS.regex,
      make: n => "const r = /'" + 'a'.repeat(n) + "/;" + tail,
      kind: /regex literal longer than/
    },
    destructuring: {
      limit: SCANNER_LIMITS.destructuring,
      make: n => 'const {' + ' a,'.repeat(Math.ceil(n / 3)) + ' } = addonAPI;' + tail,
      kind: /destructuring pattern longer than/
    }
  };

  for (const [name, { limit, make, kind }] of Object.entries(cases)) {
    it(`${name}: just inside the bound nothing is reported and the call is read`, () => {
      const { keys, limits } = scan(make(limit - 50));
      assert.deepEqual(limits, []);
      assert.ok(keys.includes('agents.nope'), keys.join());
    });

    it(`${name}: just past the bound it is reported with the file, the line and the kind`, () => {
      const { limits } = scan(make(limit + 50));
      assert.equal(limits.length, 1, JSON.stringify(limits));
      assert.equal(limits[0].file, 'a.js');
      assert.equal(limits[0].line, 1);
      assert.match(limits[0].kind, kind);
    });

    it(`${name}: past the bound the add-on does not validate`, () => {
      const { errors } = checkAddonCapabilitiesInFiles([{ file: 'a.js', source: make(limit + 50) }], MANIFEST);
      const found = errors.filter(error => error.includes('a.js:1 contains') && error.includes('cannot be verified'));
      assert.equal(found.length, 1, errors.join('|'));
    });

    it(`${name}: a call never vanishes without a report`, () => {
      for (const n of [limit - 1, limit, limit + 1, limit * 2]) {
        const { keys, limits } = scan(make(n));
        assert.ok(keys.includes('agents.nope') || limits.length > 0, `n=${n}`);
      }
    });
  }

  it('ordinary code, including a long regex and a long template, reports nothing', () => {
    const source = "const r = /[a-z]+\\d{2,}/g;\nconst t = `a ${b} c`;\nconst { agents, files } = addonAPI;\n";
    assert.deepEqual(scan(source).limits, []);
  });

  it('the line is that of the construct, not of the end of the file', () => {
    const { limits } = scan('a();\nb();\n' + cases.regex.make(SCANNER_LIMITS.regex + 50));
    assert.equal(limits[0].line, 3);
  });
});

describe('F5: control characters in names', () => {
  const input = { name: 'Round', id: 'round-three', description: 'Round fixture' };
  const refused = value => normalizeStarterInput({ ...input, name: value }).errors.join('|');

  it('every C0 control character, including U+001F, is refused, and U+0020 is not', () => {
    // The 32 C0 control characters, written out one by one.
    const c0 = ['\u0000', '\u0001', '\u0002', '\u0003', '\u0004', '\u0005', '\u0006', '\u0007',
      '\u0008', '\u0009', '\u000a', '\u000b', '\u000c', '\u000d', '\u000e', '\u000f',
      '\u0010', '\u0011', '\u0012', '\u0013', '\u0014', '\u0015', '\u0016', '\u0017',
      '\u0018', '\u0019', '\u001a', '\u001b', '\u001c', '\u001d', '\u001e', '\u001f'];
    assert.equal(c0.length, 32);
    c0.forEach((character, code) => {
      assert.match(refused(`a${character}b`), /control characters/, `U+${code.toString(16).padStart(4, '0')}`);
    });
    assert.equal(refused('a b'), '');
  });

  for (const [label, character] of [
    ['NUL', '\u0000'], ['LF', '\n'], ['TAB', '\t'], ['DEL', '\u007f'],
    ['C1 start', '\u0080'], ['NEL', '\u0085'], ['C1 end', '\u009f'],
    ['line separator', '\u2028'], ['paragraph separator', '\u2029'],
    ['right-to-left override', '\u202e'], ['left-to-right mark', '\u200e'], ['zero-width space', '\u200b'],
    ['BOM', '\ufeff'], ['soft hyphen', '\u00ad'], ['bidi isolate', '\u2066']
  ]) {
    it(`${label} is refused in name, description and author`, () => {
      for (const key of ['name', 'description', 'author']) {
        assert.match(normalizeStarterInput({ ...input, [key]: `a${character}b` }).errors.join('|'), /control characters/, key);
      }
    });
  }

  it('printable text next to the refused ranges is accepted', () => {
    for (const value of ['Café', 'Añadir', 'naïve', '日本語', 'a\u00a0b', 'a\u00a1b', 'a\u2027b', 'emoji 😀', '~tilde']) {
      assert.equal(refused(value), '', JSON.stringify(value));
    }
  });
});

describe('round 4: scanner details', () => {
  it('normalizeSource is linear in the number of quoted member names', () => {
    const make = n => lines(n, i => `addonAPI['zz${i}']['a'].b();`);
    scan(make(200));
    const t1 = Math.max(seconds(() => scan(make(4000))), 0.01);
    const t4 = seconds(() => scan(make(16000)));
    assert.ok(t4 / t1 < 10, `x4 input took x${(t4 / t1).toFixed(1)}`);
    assert.ok(t4 < 8, `${t4.toFixed(1)} s`);
    assert.deepEqual(scan("addonAPI['agents']['list']();").keys, ['agents.list']);
    assert.deepEqual(scan("const a = ['addonAPI.agents.list()'];").keys, []);
  });

  it('a member of another object is not the API even with whitespace after the dot', () => {
    for (const source of ['client. addonAPI.agents.nope()', 'client.\n  addonAPI.agents.nope()', 'client .addonAPI.agents.nope()']) {
      assert.deepEqual(scan(source).keys, [], JSON.stringify(source));
    }
    assert.deepEqual(scan('x = 1;\n  addonAPI.agents.nope()').keys, ['agents.nope']);
    assert.deepEqual(scan('window. addonAPI.agents.nope()').keys, ['agents.nope']);
  });

  it('a name that starts with `$` can be an alias', () => {
    assert.deepEqual(scan('const $a = addonAPI; $a.files.nope();').keys, ['files.nope']);
    assert.deepEqual(scan('const $n = addonAPI.nodes; $n.nope();').keys, ['nodes.nope']);
  });

  it('whitespace runs do not make the scan quadratic', () => {
    const t = seconds(() => scan('a' + ' '.repeat(300000) + 'addonAPI.agents.nope()'));
    assert.ok(t < 3, `${t.toFixed(1)} s`);
  });

  it('const { x } = addonAPI.<ns> counts only for a real namespace', () => {
    assert.deepEqual(scan('const { list } = addonAPI.agents;').keys, ['agents.list']);
    assert.deepEqual(scan('const { list } = addonAPI.vault;').keys, []);
  });

  it('a namespace held in a variable is followed through bracket access', () => {
    assert.deepEqual(scan("const b = addonAPI.buckets; b['write']();").keys, ['buckets.write']);
    assert.deepEqual(scan('const b = addonAPI.buckets; b.write();').keys, ['buckets.write']);
  });

});

describe('round 5: calls after keywords and statements', () => {
  const holders = 'const f = addonAPI.files; ';
  const cases = [
    'function g() { return addonAPI.files.nope(); }',
    'async function g() { await addonAPI.files.nope(); }',
    'function g() { return window.addonAPI.files.nope(); }',
    'const r = [...addonAPI.files.nope()];',
    'const a = 1\naddonAPI.files.nope()',
    'if (x) addonAPI.files.nope();',
    'else addonAPI.files.nope();',
    'const v = typeof addonAPI.files.nope;\n addonAPI.files.nope()',
    'throw addonAPI.files.nope()',
    'x = y ? addonAPI.files.nope() : 1'
  ];

  for (const source of cases) {
    it(`reads ${JSON.stringify(source)}`, () => {
      assert.ok(scan(source).keys.includes('files.nope'), source);
      const { errors } = checkAddonCapabilitiesInFiles([{ file: 'a.js', source }], MANIFEST);
      assert.ok(errors.some(error => error.includes('files.nope')), errors.join('|'));
    });
  }

  it('reads a namespace holder used after return, await or a spread', () => {
    for (const body of ['return f.nope();', 'await f.nope();', 'const r = [...f.nope()];']) {
      assert.ok(scan(`${holders}async function g() { ${body} }`).keys.includes('files.nope'), body);
    }
  });

  it('still refuses a member of another object, even over a newline', () => {
    for (const source of ['return client.addonAPI.files.nope()', 'return client.\n addonAPI.files.nope()', 'return client. addonAPI.files.nope()']) {
      assert.deepEqual(scan(source).keys, [], source);
    }
  });

  it('unknown globals: linear time, one finding per name and line, correct line', () => {
    const many = 'window.mosaicAPI;\n'.repeat(40000);
    let found;
    const t = seconds(() => { found = scanUnknownGlobalsInFiles([{ file: 'a.js', source: many }]); });
    assert.ok(t < 3, `${t.toFixed(1)} s`);
    assert.equal(found.length, 40000);
    assert.equal(found[39999].line, 40000);
    const oneLine = scanUnknownGlobalsInFiles([{ file: 'a.js', source: 'window.mosaicAPI;'.repeat(5000) }]);
    assert.equal(oneLine.length, 1);
    assert.equal(scanUnknownGlobalsInFiles([{ file: 'a.js', source: 'a;\r\nb;\r\nwindow.mosaicAPI.x()' }])[0].line, 3);
  });
});

describe('round 5: line numbers and bounds', () => {
  const callLine = source => scanApiCallsInFiles([{ file: 'a.js', source }], { namespaces: NAMESPACES })[0]?.line;

  it('a TypeScript cast over several lines does not shift later line numbers', () => {
    const source = 'const a = (x as\n  A |\n  B);\nconst c = (window\n).addonAPI;\n\naddonAPI.files.nope();';
    assert.equal(callLine(source), 7);
    assert.equal(normalizeSource(source).split('\n').length, source.split('\n').length);
  });

  it('a bound is reported once, on the line of the source, after a multi-line cast', () => {
    const source = '(x as\nA|\nB);\n(y as\nC);\n' + 'const r = /\'' + 'a'.repeat(SCANNER_LIMITS.regex + 50) + '/;\naddonAPI.files.nope();';
    const { limits } = scan(source);
    assert.equal(limits.length, 1);
    assert.equal(limits[0].line, 6);
  });

  it('the cast rewrite exists: `(x as T)` and `(window as any).addonAPI` are read', () => {
    assert.deepEqual(scan('(addonAPI as AddonAPI).files.nope();').keys, ['files.nope']);
    assert.deepEqual(scan('(window as any).addonAPI.files.nope();').keys, ['files.nope']);
  });

  it('a destructuring pattern between 400 and 4000 characters is read; one past the bound is reported', () => {
    const pattern = n => 'const {' + ' agents: a,'.repeat(Math.ceil(n / 10)) + ' } = addonAPI;\na.nope();';
    assert.deepEqual(scan(pattern(1000)).limits, []);
    assert.deepEqual(scan(pattern(3500)).limits, []);
    // Literal sizes, not the constant: a test that scales with the constant cannot see it change.
    assert.equal(scan(pattern(8000)).limits.length, 1);
    assert.equal(scan(pattern(4500)).limits.length, 1);
    assert.equal(SCANNER_LIMITS.destructuring, 4000);
  });

  it('a holder after `. ` is a member of another object, a holder after `...` is not', () => {
    assert.deepEqual(scan('const f = addonAPI.files; x. f.nope();').keys, []);
    assert.deepEqual(scan('const f = addonAPI.files; g(...f.nope());').keys, ['files.nope']);
  });
});
