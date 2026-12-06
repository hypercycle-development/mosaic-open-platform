/**
 * Regression tests for the ARCH-17 scanner cases and the ARCH-05/06 generator.
 * Every assertion goes through the production modules.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  blankComments,
  normalizeSource,
  scanApiCallsInFiles,
  scanUnknownGlobalsInFiles
} from '../shared/capability-rules.mjs';
import { classifyLicense } from '../shared/license-texts.mjs';
import { buildStarterFiles, buildStarterManifest, defaultTabIcon } from '../shared/starter-project.mjs';
import { validateMosaicManifest } from '../shared/manifest-rules.mjs';
import { createHost } from '../src/host.js';

const NS = { namespaces: ['agents', 'nodes', 'files'] };
const calls = source => scanApiCallsInFiles([{ file: 'a.js', source }], NS).map(c => c.key);
const globals = source => scanUnknownGlobalsInFiles([{ file: 'a.js', source }]).map(g => g.name);

describe('scanner: text that is not code (ARCH-17 false positives)', () => {
  it('ignores a comment that follows a template whose interpolation holds a backtick', () => {
    // blankComments ended the template at the backtick inside `${ "`" }`
    // and read the comment as code.
    assert.deepEqual(calls('const s = `${ "`" }`; // addonAPI.agents.list()\n'), []);
  });

  it('ignores a member of another object, a string and a comment', () => {
    assert.deepEqual(calls('client.addonAPI.agents.list();\n'), []);
    assert.deepEqual(calls('const s = "addonAPI.agents.list()";\n'), []);
    assert.deepEqual(calls('// addonAPI.agents.list()\n'), []);
  });

  it('does not flag a local named mosaicAPI, only window.mosaicAPI', () => {
    assert.deepEqual(globals('const mosaicAPI = {};\n'), []);
    assert.deepEqual(globals('window.mosaicAPI.x;\n'), ['mosaicAPI']);
  });
});

describe('scanner: code that is code (ARCH-17 false negatives)', () => {
  it('reads a call inside a template interpolation, nested or not', () => {
    assert.deepEqual(calls('const s = `x ${addonAPI.agents.list()}`;\n'), ['agents.list']);
    assert.deepEqual(calls('const s = `a ${ `b ${addonAPI.nodes.list()}` }`;\n'), ['nodes.list']);
    assert.deepEqual(calls('const s = `a ${ "}" + addonAPI.nodes.list() }`;\n'), ['nodes.list']);
  });

  it('reads window["addonAPI"] and window["mosaicAPI"]', () => {
    assert.deepEqual(calls("window['addonAPI'].agents.list();\n"), ['agents.list']);
    assert.deepEqual(globals("window['mosaicAPI'].x;\n"), ['mosaicAPI']);
  });

  it('reads destructuring of the API object and of a namespace', () => {
    assert.deepEqual(calls('const { agents } = addonAPI; agents.list();\n'), ['agents.list']);
    assert.deepEqual(calls('const { agents: a } = window.addonAPI; a.list();\n'), ['agents.list']);
    assert.deepEqual(calls('const { list, get: g } = addonAPI.agents;\n'), ['agents.list', 'agents.get']);
    assert.deepEqual(calls('const { agents } = client.addonAPI; agents.list();\n'), []);
  });

  it('reports a window.mosaicAPI that sits in a template interpolation', () => {
    assert.deepEqual(globals('const m = `${window.mosaicAPI.x}`;\n'), ['mosaicAPI']);
  });
});

describe('scanner: offsets survive normalisation', () => {
  for (const source of ['const s = "abc\\', 'const s = `${ "`" } b`;', 'x // c\n/* d */ y']) {
    it(`keeps the length of ${JSON.stringify(source)}`, () => {
      assert.equal(blankComments(source).length, source.length);
      assert.equal(normalizeSource(source).length, source.length);
    });
  }
});

describe('starter generator: one source of truth (ARCH-05/06)', () => {
  const input = { name: 'Equiv', id: 'equiv-test', description: 'Equivalence', license: 'MIT', minAppVersion: '0.1.13' };

  it('declares a renderable icon and passes the manifest validator', () => {
    assert.ok(defaultTabIcon());
    const manifest = buildStarterManifest(input);
    assert.equal(manifest.tab.icon, defaultTabIcon());
    assert.deepEqual(validateMosaicManifest(manifest, input.id).errors, []);
  });

  it('writes a complete licence for every selectable licence', () => {
    assert.equal(classifyLicense(buildStarterFiles({ ...input, license: 'MIT' }).files.LICENSE), 'MIT');
    assert.equal(classifyLicense(buildStarterFiles({ ...input, license: 'Apache-2.0' }).files.LICENSE), 'Apache-2.0');
    assert.equal(classifyLicense(buildStarterFiles({ ...input, license: 'GPL-3.0-or-later' }).files.LICENSE), 'GPL-3.0-or-later');
    assert.equal(classifyLicense(buildStarterFiles({ ...input, license: 'pending' }).files.LICENSE), null);
    assert.equal(classifyLicense('Apache License, Version 2.0 — see https://www.apache.org/licenses/LICENSE-2.0\n'), null);
  });

  it('refuses invalid input in the in-Mosaic host', async () => {
    global.window = { addonAPI: { files: { read: async () => null, write: async () => {}, list: async () => [], mkdir: async () => {} } } };
    await assert.rejects(createHost().createProject({ ...input, id: 'Bad Id' }), /Invalid ID/);
    delete global.window;
  });
});

