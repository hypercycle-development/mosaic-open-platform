/**
 * Regression tests for the four critical blockers fixed in the host adapter.
 *
 * These tests import and exercise the ACTUAL production code:
 * - createHost() from src/host.js, driven with a fake window.addonAPI
 * - validateAddonDirectory() from scripts/mosaic-manifest-validator.mjs
 *
 * The previous version of this file asserted against copies of the
 * implementation's own logic -- it re-implemented the `.replace()` and the
 * `?? []` in the test body and asserted that the copy behaved as the copy
 * was written. Such a test passes even when the production code is broken.
 * Every assertion here goes through the production module.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

// Production modules under test.
import { createHost } from '../src/host.js';
import { buildStarterFiles } from '../shared/starter-project.mjs';

const PROJECT_ID = 'test-addon';
const JAIL_PREFIX = `projects/${PROJECT_ID}/`;
const COMPLETE_MIT = buildStarterFiles({
  name: 'Test', id: PROJECT_ID, description: 'Test add-on', license: 'MIT'
}).files.LICENSE;

/**
 * A manifest that the pinned Mosaic surface actually accepts.
 *
 * Every value here is one the artifact publishes: mountPoint "tab", an
 * ipcNamespace matching `^[a-z][a-z0-9-]{1,40}$`, and an icon from the
 * 32 the application renders.
 */
function validManifest(overrides = {}) {
  return {
    manifestVersion: 1,
    id: PROJECT_ID,
    name: 'Test Add-on',
    version: '0.1.0',
    description: 'A test add-on',
    ipcNamespace: 'test-addon',
    mountPoint: 'tab',
    tab: { label: 'Test', icon: 'Sparkles', order: 100 },
    renderer: { entry: 'renderer/index.html' },
    permissions: [],
    updates: { checkMode: 'manual' },
    linkVisibilityToActivation: true,
    buckets: { publishes: [], reads: [] },
    ...overrides
  };
}

/**
 * A fake window.addonAPI that serves one project from the data jail.
 *
 * `files.list` and `files.read` are the two calls the host adapter makes, and
 * their paths are jail-relative: `projects/<id>/...`.
 */
function makeFakeAddonAPI({ manifest = validManifest(), omit = [], license = COMPLETE_MIT } = {}) {
  // The jail is a directory tree, not a flat map: `files.list` returns the
  // entries of one directory and the host walks it recursively. Modelling it
  // as a flat map would hide whether the host actually descends.
  //
  // The keys are jail-relative, exactly like the paths the host passes in,
  // so the fake resolves a path the same way the jail would.
  const tree = {
    [`${JAIL_PREFIX}manifest.json`]: JSON.stringify(manifest, null, 2),
    [`${JAIL_PREFIX}README.md`]: '# Test Add-on',
    [`${JAIL_PREFIX}LICENSE`]: license,
    [`${JAIL_PREFIX}renderer/index.html`]: '<!doctype html><html></html>'
  };

  for (const name of omit) delete tree[`${JAIL_PREFIX}${name}`];

  return {
    system: {
      getAppInfo: async () => ({
        appVersion: '0.1.13',
        platform: 'darwin',
        locale: 'en'
      })
    },
    files: {
      read: async relPath => (relPath in tree ? tree[relPath] : null),
      list: async relDir => {
        if (relDir === 'projects') return [{ name: PROJECT_ID, isDir: true }];

        const prefix = `${relDir}/`;
        const entries = new Map();

        for (const path of Object.keys(tree)) {
          if (!path.startsWith(prefix)) continue;
          const rest = path.slice(prefix.length);
          const slash = rest.indexOf('/');
          entries.set(slash === -1 ? rest : rest.slice(0, slash), slash !== -1);
        }

        return [...entries].map(([name, isDir]) => ({ name, isDir }));
      },
      write: async () => {}
    }
  };
}

// The host adapter reads the bare global `window`, so that is what the fake
// must be installed on.
const originalWindow = global.window;

before(() => {
  global.window = { addonAPI: makeFakeAddonAPI() };
});

after(() => {
  global.window = originalWindow;
});

// -- 1. getAppInfo contract --------------------------------------------------

describe('getAppInfo contract (production host.health())', () => {
  it('reads the appVersion field the host API actually returns', async () => {
    global.window = { addonAPI: makeFakeAddonAPI() };
    const host = createHost();
    const health = await host.health();

    // The broken adapter read `info.version`, which the API never returns,
    // so the version always fell back to the generic label.
    assert.strictEqual(health.detail, 'Mosaic 0.1.13');
  });

  it('falls back to a generic label when the API returns nothing usable', async () => {
    global.window = {
      addonAPI: {
        ...makeFakeAddonAPI(),
        system: { getAppInfo: async () => ({}) }
      }
    };
    const host = createHost();
    const health = await host.health();

    assert.strictEqual(health.ok, true);
    assert.strictEqual(health.detail, 'Mosaic Companion');
  });

  it('still reports healthy when getAppInfo throws', async () => {
    global.window = {
      addonAPI: {
        ...makeFakeAddonAPI(),
        system: {
          getAppInfo: async () => {
            throw new Error('unavailable');
          }
        }
      }
    };
    const host = createHost();
    const health = await host.health();

    assert.strictEqual(health.ok, true);
    assert.strictEqual(health.detail, 'Mosaic Companion');
  });
});

// -- 2. validateProject contract ---------------------------------------------

describe('validateProject (production host.validateProject())', () => {
  it('returns a checks array even though the manifest rules return none', async () => {
    global.window = { addonAPI: makeFakeAddonAPI() };
    const host = createHost();
    const result = await host.validateProject(PROJECT_ID);

    // The broken adapter spread `manifestResult.checks`, which the manifest
    // rules do not produce, so this threw a TypeError.
    assert.ok(Array.isArray(result.checks), 'checks must be an array');
    assert.ok(result.checks.length > 0, 'the capability checks must be present');
    assert.strictEqual(typeof result.valid, 'boolean');
    assert.ok(Array.isArray(result.errors));
    assert.ok(Array.isArray(result.warnings));
    assert.ok(result.reference, 'the provenance reference must be returned');
  });

  it('accepts a valid manifest and reports no errors', async () => {
    global.window = { addonAPI: makeFakeAddonAPI() };
    const host = createHost();
    const result = await host.validateProject(PROJECT_ID);

    assert.deepStrictEqual(result.errors, []);
    assert.strictEqual(result.valid, true);
  });

  it('reports the manifest errors of an invalid manifest', async () => {
    global.window = {
      addonAPI: makeFakeAddonAPI({
        manifest: validManifest({ mountPoint: 'sidebar' })
      })
    };
    const host = createHost();
    const result = await host.validateProject(PROJECT_ID);

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.some(error => error.includes('mountPoint')),
      `the error must name the offending field: ${JSON.stringify(result.errors)}`
    );
  });

  it('rejects a project that does not exist in the jail', async () => {
    global.window = { addonAPI: makeFakeAddonAPI() };
    const host = createHost();

    await assert.rejects(
      () => host.validateProject('no-such-addon'),
      /no-such-addon/,
      'the host must say which project was missing'
    );
  });
});

// -- 3. Path normalisation ----------------------------------------------------
//
// The jail serves paths under `projects/<id>/`. The inventory and the
// validator compare bare paths, so the adapter must strip the prefix. If it
// does not, the renderer/README/LICENSE flags are permanently false.

describe('jail path normalisation (production host.listProjects())', () => {
  it('matches bare filenames despite the jail prefix', async () => {
    global.window = { addonAPI: makeFakeAddonAPI() };
    const host = createHost();
    const projects = await host.listProjects();

    assert.strictEqual(projects.length, 1);
    const project = projects[0];

    assert.strictEqual(project.renderer, true, 'renderer/index.html must be found');
    assert.strictEqual(project.readme, true, 'README.md must be found');
    assert.strictEqual(project.license, true, 'LICENSE must be found');
  });

  it('reports a missing LICENSE as absent', async () => {
    global.window = {
      addonAPI: makeFakeAddonAPI({ omit: ['LICENSE'] })
    };
    const host = createHost();
    const projects = await host.listProjects();

    assert.strictEqual(projects[0].license, false);
  });
});

// -- 4. publishReady ----------------------------------------------------------

describe('publishReady (production host.validateProject())', () => {
  it('is true only when the LICENSE is present in the jail', async () => {
    global.window = { addonAPI: makeFakeAddonAPI() };
    const host = createHost();
    const result = await host.validateProject(PROJECT_ID);

    // The broken adapter compared jail-prefixed paths, so this was always
    // false even for a complete add-on.
    assert.strictEqual(result.publishReady, true);
  });

  it('is false when the LICENSE is only a stub, as the CLI validator decides', async () => {
    global.window = { addonAPI: makeFakeAddonAPI({ license: 'MIT License' }) };
    const result = await createHost().validateProject(PROJECT_ID);

    assert.strictEqual(result.publishReady, false);
  });

  it('is false when the LICENSE is missing', async () => {
    global.window = {
      addonAPI: makeFakeAddonAPI({ omit: ['LICENSE'] })
    };
    const host = createHost();
    const result = await host.validateProject(PROJECT_ID);

    assert.strictEqual(result.publishReady, false);
  });

  it('is false when the manifest has errors, even with a LICENSE present', async () => {
    global.window = {
      addonAPI: makeFakeAddonAPI({
        manifest: validManifest({ mountPoint: 'sidebar' })
      })
    };
    const host = createHost();
    const result = await host.validateProject(PROJECT_ID);

    assert.strictEqual(result.publishReady, false, 'errors must block publication');
    assert.ok(result.errors.length > 0);
  });
});

// -- 5. validateAddonDirectory on disk ----------------------------------------
