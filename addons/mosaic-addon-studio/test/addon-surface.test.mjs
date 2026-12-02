/**
 * Regression tests for the official add-on surface migration.
 *
 * These tests are INDEPENDENT of the production parser. Every expected value
 * is a literal transcribed from the pinned upstream artifact
 * (`shared/addon-surface.json`, SHA-256
 * 748c5d28e25c43f8e1d59c94e2d60c3b5d063ee2fb139b7b4a8e49ee5b3ac31e), or a
 * hand-written fixture.
 *
 * That distinction matters. The old `--check` mechanism produced a false clean
 * because the extractor and the comparator shared the same incomplete logic —
 * both missed the `Eth` icon. A test that asserts the production accessor
 * equals itself proves nothing, so nothing here compares a production
 * accessor with another production accessor.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  ADDON_SURFACE,
  BUCKET_ID_PATTERN,
  BUCKET_KIND_PATTERN,
  BUCKET_HISTORY_VALUES,
  DEFAULT_TAB_ORDER,
  ICON_FALLBACK,
  ID_PATTERN,
  IPC_NAMESPACE_PATTERN,
  MANIFEST_VERSION,
  MAX_BUCKETS_PUBLISHED,
  MAX_BUCKET_KINDS_READ,
  MAX_BUCKET_LABEL_LENGTH,
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  MAX_TAB_LABEL_LENGTH,
  MOUNT_POINTS,
  PERMISSION_VOCABULARY,
  RESERVED_IPC_NAMESPACES,
  RESERVED_PERMISSIONS,
  RENDERABLE_ICONS,
  SURFACE_IS_VALID,
  UPDATE_CHECK_MODES,
  deriveIpcNamespace,
  exposedMethods,
  internalMethods,
  isPermittedScriptName,
  permissionForCall,
  releaseFloor,
  rootMembers,
  surfaceProvenance,
  validateSurface
} from '../shared/mosaic-schema.mjs';
import { validateMosaicManifest } from '../shared/manifest-rules.mjs';
import { checkAddonCapabilitiesInFiles } from '../shared/capability-rules.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const SHARED = path.join(HERE, '..', 'shared');
const ARTIFACT_PATH = path.join(SHARED, 'addon-surface.json');
const PROVENANCE_PATH = path.join(SHARED, 'addon-surface.provenance.json');

// ── The pinned upstream artifact's content, as literals ──────────────────────

const OFFICIAL_ICONS = [
  'Activity', 'BarChart3', 'Bot', 'Box', 'Boxes', 'BrainCircuit', 'Clock',
  'Code2', 'Cpu', 'Database', 'Eth', 'Globe', 'Hash', 'Home', 'Layers',
  'LayoutGrid', 'Lock', 'MessageSquare', 'Network', 'Plug', 'Power', 'Rocket',
  'Server', 'Settings', 'Shield', 'Sparkles', 'Star', 'Store', 'Telescope',
  'Trophy', 'Wallet', 'Zap'
];

const OFFICIAL_GRANTABLE = [
  'wallet:read', 'agents:read', 'agents:write', 'mcp:read', 'mcp:call',
  'nodes:read', 'shell:open-external', 'buckets:publish'
];

const OFFICIAL_RESERVED_PERMISSIONS = [
  'wallet:sign', 'agents:delete', 'vault:read', 'vault:write', 'notifications'
];

const OFFICIAL_RESERVED_IPC = [
  'nodes', 'ai-agents', 'ai-agents-history', 'themes', 'gmail', 'web3', 'vault',
  'media', 'window', 'dialog', 'sandbox', 'toolSandbox', 'chronicle', 'tools',
  'mcp', 'chat', 'ide', 'aimnodes', 'payments-jit', 'addon', 'addon-api',
  'addons', 'tab-prefs'
];

const OFFICIAL_ROOT_MEMBERS = ['init', 'invoke', 'parseError'];

const OFFICIAL_INTERNAL = ['events.subscribe', 'events.unsubscribe'];

// namespace.method -> [permission, release floor]
const OFFICIAL_METHODS = {
  'system.getAppInfo': [null, '0.1.10'],
  'system.getManifest': [null, '0.1.10'],
  'system.getTheme': [null, '0.1.10'],
  'settings.clear': [null, '0.1.10'],
  'settings.get': [null, '0.1.10'],
  'settings.replace': [null, '0.1.10'],
  'settings.set': [null, '0.1.10'],
  'files.delete': [null, '0.1.10'],
  'files.list': [null, '0.1.10'],
  'files.mkdir': [null, '0.1.10'],
  'files.read': [null, '0.1.10'],
  'files.readBinary': [null, '0.1.10'],
  'files.write': [null, '0.1.10'],
  'events.on': [null, '0.1.10'],
  'ui.openExternal': ['shell:open-external', '0.1.10'],
  'ui.setTitle': [null, '0.1.10'],
  'wallet.getAddress': ['wallet:read', '0.1.10'],
  'wallet.getBalance': ['wallet:read', '0.1.10'],
  'wallet.getNetworkInfo': ['wallet:read', '0.1.10'],
  'agents.add': ['agents:write', '0.1.10'],
  'agents.get': ['agents:read', '0.1.10'],
  'agents.list': ['agents:read', '0.1.10'],
  'agents.update': ['agents:write', '0.1.10'],
  'mcp.callTool': ['mcp:call', '0.1.10'],
  'mcp.listServers': ['mcp:read', '0.1.10'],
  'mcp.listTools': ['mcp:read', '0.1.10'],
  'nodes.getSavedAims': ['nodes:read', '0.1.10'],
  'nodes.list': ['nodes:read', '0.1.10'],
  'buckets.clear': ['buckets:publish', '0.1.13'],
  'buckets.list': [null, '0.1.13'],
  'buckets.read': [null, '0.1.13'],
  'buckets.write': ['buckets:publish', '0.1.13']
};

const OFFICIAL_ID_PATTERN = '^[a-z][a-z0-9-]{1,40}$';
const OFFICIAL_IPC_NAMESPACE_PATTERN = '^[a-z][a-z0-9-]{1,40}$';
const OFFICIAL_BUCKET_ID_PATTERN = '^[a-z][a-z0-9-]{1,40}$';
const OFFICIAL_BUCKET_KIND_PATTERN = '^[a-z][a-z0-9-]{1,40}$';
const OFFICIAL_SHA256 = '748c5d28e25c43f8e1d59c94e2d60c3b5d063ee2fb139b7b4a8e49ee5b3ac31e';

// ── Helpers ──────────────────────────────────────────────────────────────────

const BASE_MANIFEST = {
  manifestVersion: 1,
  id: 'my-addon',
  name: 'My Add-on',
  description: 'An add-on used in the regression suite.',
  version: '1.0.0',
  ipcNamespace: 'my-addon',
  mountPoint: 'tab',
  tab: { label: 'Test', icon: 'Sparkles' },
  renderer: { entry: 'index.html' },
  permissions: []
};

/** A manifest with one field changed. */
function withManifest(changes) {
  return { ...BASE_MANIFEST, ...changes };
}

// ── 1. Icons ────────────────────────────────────────────────────────────────

describe('the transcribed test oracle', () => {
  it('still matches the vendored artefact, so a change upstream cannot pass silently', () => {
    // The literals in this file are the test's own oracle. They are
    // transcribed rather than derived, on purpose — a test that compared a
    // production accessor with another production accessor proved nothing.
    // But a transcribed oracle that nobody compares to the artefact would
    // drift silently, so it is compared here, and a difference is a failure
    // that says "re-transcribe and think about it", not "update a constant".
    const artefact = JSON.parse(fs.readFileSync(ARTIFACT_PATH, 'utf8'));

    assert.deepStrictEqual([...OFFICIAL_ICONS].sort(), [...artefact.tabIcons.names].sort());
    assert.deepStrictEqual([...OFFICIAL_GRANTABLE].sort(), [...Object.keys(artefact.permissions.grantable)].sort());
    assert.deepStrictEqual([...OFFICIAL_RESERVED_PERMISSIONS].sort(), [...artefact.permissions.reserved].sort());
    assert.deepStrictEqual([...OFFICIAL_RESERVED_IPC].sort(), [...artefact.reservedIpcNamespaces].sort());
    assert.deepStrictEqual([...OFFICIAL_ROOT_MEMBERS].sort(), [...Object.keys(artefact.api.members)].sort());
    assert.deepStrictEqual([...OFFICIAL_INTERNAL].sort(), [...Object.keys(artefact.api.internal)].sort());
    assert.strictEqual(OFFICIAL_ID_PATTERN, artefact.manifest.idPattern);
    assert.strictEqual(OFFICIAL_IPC_NAMESPACE_PATTERN, artefact.manifest.ipcNamespacePattern);
    assert.strictEqual(OFFICIAL_BUCKET_ID_PATTERN, artefact.manifest.bucketIdPattern);
    assert.strictEqual(OFFICIAL_BUCKET_KIND_PATTERN, artefact.manifest.bucketKindPattern);
  });
});

describe('renderable icons', () => {
  it('recognises all 32 official icon names', () => {
    assert.deepStrictEqual([...RENDERABLE_ICONS].sort(), [...OFFICIAL_ICONS].sort());
    assert.strictEqual(RENDERABLE_ICONS.length, 32);
  });

  it('accepts Eth — the icon the old hardcoded list wrongly rejected', () => {
    assert.ok(OFFICIAL_ICONS.includes('Eth'), 'Eth is in the official list');
    assert.ok(RENDERABLE_ICONS.includes('Eth'), 'Eth is recognised');

    const result = validateMosaicManifest(withManifest({
      tab: { label: 'Test', icon: 'Eth' }
    }));

    const iconErrors = result.errors.filter(e => e.includes('icon'));
    assert.deepStrictEqual(iconErrors, [], 'Eth must not produce an icon error');
    assert.strictEqual(result.valid, true);
  });

  it('rejects an unsupported icon name', () => {
    const result = validateMosaicManifest(withManifest({
      tab: { label: 'Test', icon: 'NotAnIcon' }
    }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.some(e => e.includes('NotAnIcon') && e.includes('not a renderable icon')),
      'the error names the rejected icon'
    );
  });

  it('publishes no fallback icon, so an unknown name is refused rather than remapped', () => {
    assert.strictEqual(ICON_FALLBACK, null);
  });
});

// ── 2. Internal methods must not be presented as exposed capabilities ─────────

describe('internal methods', () => {
  it('holds exactly events.subscribe and events.unsubscribe', () => {
    assert.deepStrictEqual([...internalMethods()].sort(), [...OFFICIAL_INTERNAL].sort());
  });

  it('does not present events.subscribe as an exposed addon method', () => {
    assert.strictEqual(exposedMethods().has('events.subscribe'), false);

    const result = checkAddonCapabilitiesInFiles(
      [{ file: 'renderer/app.js', source: "addonAPI.events.subscribe('tick');" }],
      BASE_MANIFEST
    );

    assert.ok(
      result.errors.some(e => e.includes('events.subscribe') && e.includes('internal')),
      'the call is reported as internal to Mosaic and not callable by add-ons'
    );
  });

  it('does not present events.unsubscribe as an exposed addon method', () => {
    assert.strictEqual(exposedMethods().has('events.unsubscribe'), false);

    const result = checkAddonCapabilitiesInFiles(
      [{ file: 'renderer/app.js', source: "addonAPI.events.unsubscribe('tick');" }],
      BASE_MANIFEST
    );

    assert.ok(
      result.errors.some(e => e.includes('events.unsubscribe') && e.includes('internal')),
      'the call is reported as internal to Mosaic and not callable by add-ons'
    );
  });
});

// ── 3. Permissions ──────────────────────────────────────────────────────────

describe('permissions', () => {
  it('matches the artifact for every exposed method', () => {
    const actual = {};
    for (const [key, detail] of exposedMethods()) {
      actual[key] = [detail.permission, detail.since];
    }

    assert.deepStrictEqual(actual, OFFICIAL_METHODS);
    assert.strictEqual(Object.keys(actual).length, 32);
  });

  it('publishes exactly the 8 grantable permissions', () => {
    assert.deepStrictEqual([...PERMISSION_VOCABULARY].sort(), [...OFFICIAL_GRANTABLE].sort());
  });

  it('resolves a method permission and release floor directly', () => {
    assert.strictEqual(permissionForCall('wallet', 'getBalance'), 'wallet:read');
    assert.strictEqual(permissionForCall('buckets', 'write'), 'buckets:publish');
    assert.strictEqual(permissionForCall('system', 'getAppInfo'), null);
    assert.strictEqual(releaseFloor('buckets', 'write'), '0.1.13');
    assert.strictEqual(releaseFloor('wallet', 'getBalance'), '0.1.10');
  });

  it('enforces the 5 reserved permissions', () => {
    assert.deepStrictEqual([...RESERVED_PERMISSIONS].sort(), [...OFFICIAL_RESERVED_PERMISSIONS].sort());

    for (const permission of OFFICIAL_RESERVED_PERMISSIONS) {
      const result = validateMosaicManifest(withManifest({ permissions: [permission] }));
      assert.strictEqual(result.valid, false, `${permission} must be refused`);
      assert.ok(
        result.errors.some(e => e.includes(permission) && e.includes('reserved')),
        `${permission} is reported as reserved`
      );
    }
  });

  it('refuses an unknown permission', () => {
    const result = validateMosaicManifest(withManifest({ permissions: ['wallet:write'] }));
    assert.strictEqual(result.valid, false);
    assert.ok(result.errors.some(e => e.includes('Unknown permission')));
  });
});

// ── 4. Reserved IPC namespaces ──────────────────────────────────────────────

describe('reserved IPC namespaces', () => {
  it('enforces exactly the 23 reserved namespaces', () => {
    assert.deepStrictEqual([...RESERVED_IPC_NAMESPACES].sort(), [...OFFICIAL_RESERVED_IPC].sort());
    assert.strictEqual(RESERVED_IPC_NAMESPACES.length, 23);
  });

  it('refuses a reserved ipcNamespace', () => {
    const result = validateMosaicManifest(withManifest({ ipcNamespace: 'vault' }));
    assert.strictEqual(result.valid, false);
    assert.ok(result.errors.some(e => e.includes('vault') && e.includes('reserved')));
  });

  it('accepts an ipcNamespace that is not reserved', () => {
    const result = validateMosaicManifest(withManifest({ ipcNamespace: 'my-addon' }));
    assert.strictEqual(result.valid, true);
  });
});

// ── 5. Manifest patterns and limits ─────────────────────────────────────────

describe('manifest rules', () => {
  it('matches the official id and bucket patterns', () => {
    assert.strictEqual(ID_PATTERN.source, OFFICIAL_ID_PATTERN);
    assert.strictEqual(IPC_NAMESPACE_PATTERN.source, OFFICIAL_IPC_NAMESPACE_PATTERN);
    assert.strictEqual(BUCKET_ID_PATTERN.source, OFFICIAL_BUCKET_ID_PATTERN);
    assert.strictEqual(BUCKET_KIND_PATTERN.source, OFFICIAL_BUCKET_KIND_PATTERN);
  });

  it('matches the official numeric limits', () => {
    assert.strictEqual(MANIFEST_VERSION, 1);
    assert.strictEqual(MAX_NAME_LENGTH, 40);
    assert.strictEqual(MAX_DESCRIPTION_LENGTH, 200);
    assert.strictEqual(MAX_TAB_LABEL_LENGTH, 24);
    assert.strictEqual(MAX_BUCKET_LABEL_LENGTH, 40);
    assert.strictEqual(MAX_BUCKETS_PUBLISHED, 8);
    assert.strictEqual(MAX_BUCKET_KINDS_READ, 8);
    assert.strictEqual(DEFAULT_TAB_ORDER, 100);
  });

  it('matches the official mount points and bucket history values', () => {
    assert.deepStrictEqual([...MOUNT_POINTS], ['tab']);
    assert.deepStrictEqual([...BUCKET_HISTORY_VALUES], ['all']);
  });

  it('applies the id pattern at its exact boundaries', () => {
    // '^[a-z][a-z0-9-]{1,40}$' is one letter followed by 1 to 40 more, so the
    // accepted length is 2 to 41 characters inclusive.
    assert.strictEqual(ID_PATTERN.test('ab'), true, '2 characters is accepted');
    assert.strictEqual(ID_PATTERN.test('a'.repeat(41)), true, '41 characters is accepted');
    assert.strictEqual(ID_PATTERN.test('a'.repeat(42)), false, '42 characters is refused');
    assert.strictEqual(ID_PATTERN.test('1addon'), false, 'an id must start with a letter');
    assert.strictEqual(ID_PATTERN.test('a'), false, '1 character is refused');
  });

  it('applies the name length limit', () => {
    const long = validateMosaicManifest(withManifest({ name: 'x'.repeat(41) }));
    assert.strictEqual(long.valid, false);
    assert.ok(long.errors.some(e => e.includes('name') && e.includes('40')));
  });

  it('publishes exactly the 3 root members', () => {
    assert.deepStrictEqual([...rootMembers()].sort(), [...OFFICIAL_ROOT_MEMBERS].sort());
  });
});

// ── 6. Invalid and unsupported surfaces fail safely ─────────────────────────

describe('surface validation', () => {
  const real = JSON.parse(fs.readFileSync(ARTIFACT_PATH, 'utf8'));

  it('accepts the vendored artifact', () => {
    assert.deepStrictEqual(validateSurface(real), []);
    assert.strictEqual(SURFACE_IS_VALID, true);
    assert.ok(ADDON_SURFACE);
  });

  it('rejects malformed JSON', () => {
    assert.throws(() => JSON.parse('{ "schema": 1, '), 'a truncated document is a parse error');
    assert.throws(() => JSON.parse('not json at all'));
  });

  it('rejects an unsupported schema version', () => {
    const candidate = structuredClone(real);
    candidate.schema = 2;
    const errors = validateSurface(candidate);
    assert.ok(errors.length > 0, 'schema 2 must be refused');
    assert.ok(errors.some(e => e.includes('schema')), 'the error names the schema');
  });

  it('rejects a missing required property', () => {
    const candidate = structuredClone(real);
    delete candidate.manifest;
    const errors = validateSurface(candidate);
    assert.ok(errors.some(e => e.includes('manifest')), 'the missing block is named');
  });

  it('rejects an unexpected type', () => {
    const candidate = structuredClone(real);
    candidate.manifest.maxNameLength = 'forty';
    const errors = validateSurface(candidate);
    assert.ok(errors.some(e => e.includes('maxNameLength')), 'the mistyped field is named');
  });

  it('rejects an invalid capability definition', () => {
    const candidate = structuredClone(real);
    candidate.api.namespaces.wallet.methods.getBalance.permission = 42;
    const errors = validateSurface(candidate);
    assert.ok(errors.some(e => e.includes('getBalance')), 'the bad method is named');
  });

  it('rejects a surface that is not an object', () => {
    assert.ok(validateSurface(null).length > 0);
    assert.ok(validateSurface([]).length > 0);
    assert.ok(validateSurface('a string').length > 0);
  });
});

// ── 7. Integrity ────────────────────────────────────────────────────────────

describe('integrity', () => {
  it('matches the documented SHA-256 of the vendored artifact', () => {
    const bytes = fs.readFileSync(ARTIFACT_PATH);
    const actual = crypto.createHash('sha256').update(bytes).digest('hex');
    assert.strictEqual(actual, OFFICIAL_SHA256);
    assert.strictEqual(bytes.length, 6603);
  });

  it('records the same SHA-256 in the provenance file', () => {
    const provenance = JSON.parse(fs.readFileSync(PROVENANCE_PATH, 'utf8'));
    assert.strictEqual(provenance.artifact.sha256, OFFICIAL_SHA256);
  });

  it('exposes the provenance to the Studio', () => {
    const provenance = surfaceProvenance();
    assert.strictEqual(provenance.sha256, OFFICIAL_SHA256);
    assert.strictEqual(provenance.repository, 'hypercycle-development/mosaic-open-platform');
    assert.strictEqual(provenance.path, 'scripts/adjudicate/addon-surface.json');
    assert.ok(provenance.commit.length > 0, 'the source commit is recorded');
  });
});

// ── 8. Offline operation and permissions ────────────────────────────────────

describe('offline operation', () => {
  const sharedModules = ['mosaic-schema.mjs', 'manifest-rules.mjs', 'capability-rules.mjs'];

  it('never reaches the network or the upstream repository', () => {
    for (const name of sharedModules) {
      const source = fs.readFileSync(path.join(SHARED, name), 'utf8');
      assert.ok(!source.includes('fetch('), `${name} does not fetch`);
      assert.ok(!source.includes('api.github.com'), `${name} does not reference the GitHub API`);
      assert.ok(!source.includes('node:https'), `${name} does not import node:https`);
      assert.ok(!source.includes('execSync'), `${name} does not spawn a process`);
      // The upstream repository name may appear only as provenance text, never
      // as something to connect to.
      for (const line of source.split('\n')) {
        if (!line.includes('hypercycle-development')) continue;
        assert.ok(
          line.includes('repository') || line.includes('??') || line.includes('default'),
          `${name} names the upstream repository only as provenance: ${line.trim()}`
        );
      }
    }
  });

  it('introduces no filesystem or process access in the shared rules', () => {
    for (const name of sharedModules) {
      const source = fs.readFileSync(path.join(SHARED, name), 'utf8');
      for (const forbidden of ['node:fs', 'node:http', 'node:child_process', 'node:net']) {
        assert.ok(!source.includes(forbidden), `${name} does not import ${forbidden}`);
      }
    }
  });

});

// ── 9. Studio-specific rules still work ─────────────────────────────────────

describe('Studio-specific rules', () => {
  it('keeps the npm script allowlist', () => {
    assert.strictEqual(isPermittedScriptName('build'), true);
    assert.strictEqual(isPermittedScriptName('test'), true);
    assert.strictEqual(isPermittedScriptName('pretest'), false);
    assert.strictEqual(isPermittedScriptName('postinstall'), false);
    assert.strictEqual(isPermittedScriptName('test:unit'), true);
  });

  it('keeps the update-check modes', () => {
    assert.deepStrictEqual([...UPDATE_CHECK_MODES], ['manual', 'automatic']);
  });

  it('keeps the IPC namespace derivation', () => {
    assert.strictEqual(deriveIpcNamespace('vault'), 'vault-addon');
    assert.strictEqual(deriveIpcNamespace('my-addon'), 'my-addon');
  });

  it('still validates a well-formed manifest', () => {
    const result = validateMosaicManifest(BASE_MANIFEST);
    assert.deepStrictEqual(result.errors, []);
    assert.strictEqual(result.valid, true);
  });
});

// ── 10. The Studio enforces the artefact's own values ───────────────────────
//
// The expected values here are literals transcribed from the pinned artifact,
// never a value read back from the accessor under test. A rule that quotes
// the artefact's pattern and limits in its own error message must be caught
// when the artifact changes — and a rule that enforces the artefact's limits
// must be caught when the Studio drifts away from them.

describe('the artefact values, not copies of them', () => {
  it('refuses an id the official pattern refuses', () => {
    const tooShort = validateMosaicManifest(withManifest({ id: 'a' }));
    assert.strictEqual(tooShort.valid, false, '1 character is refused');

    const tooLong = validateMosaicManifest(withManifest({ id: 'a'.repeat(42) }));
    assert.strictEqual(tooLong.valid, false, '42 characters are refused');

    const accepted = validateMosaicManifest(withManifest({ id: 'a'.repeat(41) }));
    assert.strictEqual(accepted.valid, true, '41 characters are accepted');
  });

  it('applies the name limit of 40 characters', () => {
    assert.strictEqual(
      validateMosaicManifest(withManifest({ name: 'x'.repeat(40) })).valid,
      true,
      '40 characters are accepted'
    );
    assert.strictEqual(
      validateMosaicManifest(withManifest({ name: 'x'.repeat(41) })).valid,
      false,
      '41 characters are refused'
    );
  });

  it('refuses a name of 40 characters plus trailing whitespace (app measures raw length)', () => {
    const name = 'x'.repeat(40) + ' ';
    const result = validateMosaicManifest(withManifest({ name }));
    assert.strictEqual(result.valid, false, '41 raw characters (40 + space) are refused by the app');
    assert.ok(result.errors.some(e => e.includes('name') && e.includes('40')));
  });

  it('applies the description limit of 200 characters', () => {
    assert.strictEqual(
      validateMosaicManifest(withManifest({ description: 'x'.repeat(200) })).valid,
      true,
      '200 characters are accepted'
    );
    assert.strictEqual(
      validateMosaicManifest(withManifest({ description: 'x'.repeat(201) })).valid,
      false,
      '201 characters are refused'
    );
  });

  it('applies the tab label limit of 24 characters', () => {
    const withLabel = length => withManifest({
      tab: { label: 'x'.repeat(length), icon: 'Sparkles' }
    });

    assert.strictEqual(validateMosaicManifest(withLabel(24)).valid, true, '24 characters are accepted');
    assert.strictEqual(validateMosaicManifest(withLabel(25)).valid, false, '25 characters are refused');
  });
});

// ── 11. The error messages quote the artefact's own values ─────────────────

describe('error messages carry the artefact values', () => {
  it('quotes the official id pattern when the id does not match', () => {
    const result = validateMosaicManifest(withManifest({ id: 'Not An Id' }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.includes('id must match ' + OFFICIAL_ID_PATTERN + '.'),
      'the error carries the official id pattern'
    );
  });

  it('quotes the official ipc namespace pattern when the ipcNamespace does not match', () => {
    const result = validateMosaicManifest(withManifest({ ipcNamespace: 'Not An Id' }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.includes('ipcNamespace must match ' + OFFICIAL_IPC_NAMESPACE_PATTERN + '.'),
      'the error carries the official ipc namespace pattern'
    );
  });

  it('quotes the official bucket label limit of 40 characters', () => {
    const result = validateMosaicManifest(withManifest({
      permissions: ['buckets:publish'],
      buckets: {
        publishes: [{ id: 'feed', kind: 'feed', label: 'x'.repeat(41) }],
        reads: []
      }
    }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.includes('Each published bucket label must contain 1 to 40 characters.'),
      'the error carries the official limit'
    );
  });

  it('names the publishing permission rather than a null one', () => {
    const result = validateMosaicManifest(withManifest({
      buckets: { publishes: [{ id: 'feed', kind: 'feed' }], reads: [] }
    }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.includes('Publishing buckets requires the buckets:publish permission.'),
      'the permission is named'
    );
    assert.ok(
      !result.errors.some(e => e.includes('null')),
      'no message names a null permission'
    );
  });
});

// ── 12. The deep-link param is a non-empty string, as the application wants ─

describe('tab.deepLink', () => {
  it('refuses an empty param', () => {
    const result = validateMosaicManifest(withManifest({
      tab: { label: 'Test', icon: 'Sparkles', deepLink: { param: '' } }
    }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.includes('tab.deepLink must be an object with a non-empty string param.'),
      'the empty param is refused'
    );
  });

  it('accepts a non-empty param', () => {
    const result = validateMosaicManifest(withManifest({
      tab: { label: 'Test', icon: 'Sparkles', deepLink: { param: 'orders' } }
    }));

    assert.strictEqual(result.valid, true);
    assert.deepStrictEqual(result.errors, []);
  });
});

// ── 13. Rules that must survive a refactor ────────────────────────────────
//
// Every rule below was checked by mutation: the rule was deleted from the
// production code and the suite still passed. A rule nobody exercises is a
// rule that can be removed without anyone noticing, so each one now has a
// test that fails when the rule is gone.

describe('manifest rules that protect the add-on', () => {
  it('refuses duplicate permissions', () => {
    const result = validateMosaicManifest(withManifest({
      permissions: ['wallet:read', 'wallet:read']
    }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.includes('permissions must not contain duplicates.'),
      `the duplicate is named: ${JSON.stringify(result.errors)}`
    );
  });

  it('refuses more published buckets than the application publishes', () => {
    const publishes = Array.from({ length: MAX_BUCKETS_PUBLISHED + 1 }, (_, i) => ({
      id: `bucket-${i}`,
      kind: 'log'
    }));
    const result = validateMosaicManifest(withManifest({
      permissions: ['buckets:publish'],
      buckets: { publishes, reads: [] }
    }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.some(e => e.includes(`at most ${MAX_BUCKETS_PUBLISHED} entries`)),
      `the official limit is quoted: ${JSON.stringify(result.errors)}`
    );
  });

  it('refuses more read bucket kinds than the application publishes', () => {
    const reads = Array.from({ length: MAX_BUCKET_KINDS_READ + 1 }, (_, i) => `kind-${i}`);
    const result = validateMosaicManifest(withManifest({
      buckets: { publishes: [], reads }
    }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.some(e => e.includes(`at most ${MAX_BUCKET_KINDS_READ} entries`)),
      `the official limit is quoted: ${JSON.stringify(result.errors)}`
    );
  });

  it('refuses a renderer entry that escapes the add-on directory', () => {
    const result = validateMosaicManifest(withManifest({
      renderer: { entry: '../outside.js' }
    }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.some(e => e.includes('renderer.entry')),
      `the offending field is named: ${JSON.stringify(result.errors)}`
    );
  });

  it('refuses the publishing permission when no bucket is published', () => {
    // The rule was reachable only when a `buckets` block was present, so an
    // add-on could hold the publishing permission — which the application
    // pairs with the destructive `buckets.clear` — with nothing published.
    const result = validateMosaicManifest(withManifest({
      permissions: ['buckets:publish']
    }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.includes('buckets:publish permission requires at least one published bucket.'),
      `the missing bucket is named: ${JSON.stringify(result.errors)}`
    );
  });
});

// ── 14. The release floor must cover the APIs the add-on calls ────────────

describe('the release floor', () => {
  const MANIFEST = {
    ...BASE_MANIFEST,
    permissions: [],
    minAppVersion: '0.1.0'
  };

  it('refuses a floor older than the API the add-on calls', () => {
    const result = checkAddonCapabilitiesInFiles(
      [{ file: 'renderer/app.js', source: 'addonAPI.buckets.write("k", "v");' }],
      { ...MANIFEST, permissions: ['buckets:publish'] }
    );

    assert.ok(
      result.errors.some(e => e.includes('minAppVersion')),
      `the floor is named: ${JSON.stringify(result.errors)}`
    );
  });

  it('accepts a floor that covers the API the add-on calls', () => {
    const result = checkAddonCapabilitiesInFiles(
      [{ file: 'renderer/app.js', source: 'addonAPI.buckets.write("k", "v");' }],
      { ...MANIFEST, minAppVersion: '0.1.13', permissions: ['buckets:publish'] }
    );

    assert.deepStrictEqual(result.errors, [], `unexpected errors: ${JSON.stringify(result.errors)}`);
  });
});

// ── 15. A global the application does not expose ──────────────────────────

describe('a global the application does not expose', () => {
  it('refuses window.mosaicAPI, which the application does not provide', () => {
    const result = checkAddonCapabilitiesInFiles(
      [{ file: 'renderer/app.js', source: 'const x = window.mosaicAPI.agents.list();' }],
      BASE_MANIFEST
    );

    assert.ok(
      result.errors.some(e => e.includes('mosaicAPI')),
      `the wrong global is named: ${JSON.stringify(result.errors)}`
    );
  });

  it('does not refuse an add-on own object that happens to share the name', () => {
    // The check is about reaching for a HOST global. An identifier the
    // add-on chose for itself is not that, and refusing it blocked a
    // correct add-on over a name it picked.
    const result = checkAddonCapabilitiesInFiles(
      [{ file: 'renderer/app.js', source: 'const mosaicAPI = { agents: [] };\nconst x = mosaicAPI.agents;\n' }],
      BASE_MANIFEST
    );

    assert.deepStrictEqual(result.errors, [], `unexpected errors: ${JSON.stringify(result.errors)}`);
  });
});

// ── 16. The scanner must not be defeated by ordinary source ──────────────

describe('the scanner sees through ordinary source', () => {
  it('finds a call that follows a regex literal', () => {
    // A regex literal whose body contains a comment opener used to blank the
    // rest of the file, so the call after it was never reported and the
    // Studio certified an add-on calling a method that does not exist.
    const result = checkAddonCapabilitiesInFiles(
      [{
        file: 'renderer/app.js',
        source: 'const re = /a/*b/;\nconst x = addonAPI.agents.nopeDoesNotExist();\n'
      }],
      BASE_MANIFEST
    );

    assert.ok(
      result.errors.some(e => e.includes('nopeDoesNotExist')),
      `the call is reported: ${JSON.stringify(result.errors)}`
    );
  });

  it('does not mistake a division for a regex literal', () => {
    const result = checkAddonCapabilitiesInFiles(
      [{ file: 'renderer/app.js', source: 'const q = a / b;\nconst x = 1;\n' }],
      BASE_MANIFEST
    );

    assert.deepStrictEqual(result.errors, [], `unexpected errors: ${JSON.stringify(result.errors)}`);
  });
});

// ── 17. The Studio's own add-on passes the Studio's own validator ────────

// ── 18. Rules that guard the add-on directory on disk ────────────────────

// ── 19. Main-process code is reserved ────────────────────────────────────

describe('main-process code', () => {
  it('refuses main.entry for an add-on outside the allowlist', () => {
    // Main-process code runs outside the permission model, so the runtime
    // restricts it to a reviewed allowlist keyed on the add-on id.
    const result = validateMosaicManifest(withManifest({
      main: { entry: 'main.js' }
    }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.some(e => e.includes('main.entry')),
      `the offending field is named: ${JSON.stringify(result.errors)}`
    );
  });
});

// ── 20. Permissions must be a list ───────────────────────────────────────

describe('the permissions field', () => {
  it('refuses a permissions value that is not a list', () => {
    const result = validateMosaicManifest(withManifest({ permissions: 'wallet:read' }));

    assert.strictEqual(result.valid, false);
    assert.ok(
      result.errors.includes('permissions must be an array.'),
      `the type is named: ${JSON.stringify(result.errors)}`
    );
  });
});

// ── 21. A permission-gated call must declare its permission ──────────────

describe('a permission-gated call', () => {
  it('refuses a call whose permission the manifest does not declare', () => {
    // The application refuses this add-on — `perm-used-undeclared` is a
    // blocking gate in the upstream adjudicator — so the Studio must refuse
    // it too. It did not: only the reverse direction was checked, so an
    // add-on could call a permission-gated API and ask for nothing.
    const result = checkAddonCapabilitiesInFiles(
      [{ file: 'renderer/app.js', source: 'addonAPI.wallet.getAddress();' }],
      { ...BASE_MANIFEST, permissions: [] }
    );

    assert.ok(
      result.errors.some(e => e.includes('wallet:read')),
      `the missing permission is named: ${JSON.stringify(result.errors)}`
    );
  });

  it('accepts the call when the permission is declared', () => {
    const result = checkAddonCapabilitiesInFiles(
      [{ file: 'renderer/app.js', source: 'addonAPI.wallet.getAddress();' }],
      { ...BASE_MANIFEST, permissions: ['wallet:read'], minAppVersion: '0.1.13' }
    );

    assert.deepStrictEqual(result.errors, [], `unexpected errors: ${JSON.stringify(result.errors)}`);
  });
});

// ── 22. The scanner must not invent or misread calls ─────────────────────

describe('the scanner reads calls, and only calls', () => {
  it('does not read a call out of a string literal', () => {
    // A call written in a literal is documentation. Reading it as a call
    // produced an error about a method that does not exist and blocked a
    // correct add-on.
    const result = checkAddonCapabilitiesInFiles(
      [{ file: 'renderer/app.js', source: 'const q = "addonAPI.agents.list()";\n' }],
      BASE_MANIFEST
    );

    assert.deepStrictEqual(result.errors, [], `unexpected errors: ${JSON.stringify(result.errors)}`);
  });

  it('does not read a call out of a template literal', () => {
    const result = checkAddonCapabilitiesInFiles(
      [{ file: 'renderer/app.js', source: 'const q = `addonAPI.agents.list()`;\n' }],
      BASE_MANIFEST
    );

    assert.deepStrictEqual(result.errors, [], `unexpected errors: ${JSON.stringify(result.errors)}`);
  });

  it('does not read an add-on own object as the API object', () => {
    // `client.addonAPI` is a member of the add-on's own object. Reading it
    // as the API reported a call to a method that does not exist.
    const result = checkAddonCapabilitiesInFiles(
      [{ file: 'renderer/app.js', source: 'client.addonAPI.list();\n' }],
      BASE_MANIFEST
    );

    assert.deepStrictEqual(result.errors, [], `unexpected errors: ${JSON.stringify(result.errors)}`);
  });

  it('still reads the API object however it is spelled', () => {
    const shapes = [
      'addonAPI.agents.list();\n',
      'window.addonAPI.agents.list();\n',
      'window?.addonAPI.agents.list();\n',
      'const api = addonAPI;\napi.agents.list();\n',
      'const api = window.addonAPI;\napi.agents.list();\n',
      'addonAPI["agents"]["list"]();\n',
      'addonAPI?.agents?.list();\n'
    ];

    for (const source of shapes) {
      const result = checkAddonCapabilitiesInFiles(
        [{ file: 'renderer/app.js', source }],
        { ...BASE_MANIFEST, permissions: [], minAppVersion: '0.1.13' }
      );

      assert.ok(
        result.calls.some(c => c.key === 'agents.list'),
        `the call is found in: ${JSON.stringify(source)} — ${JSON.stringify(result.calls)}`
      );
    }
  });
});
