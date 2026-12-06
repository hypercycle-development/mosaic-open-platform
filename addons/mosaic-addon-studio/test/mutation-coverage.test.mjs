/**
 * Rules the mutation check (scripts/mutation-check.mjs) found unprotected.
 * Each test drives the production validator; none re-implements a rule.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { validateMosaicManifest } from '../shared/manifest-rules.mjs';
import { checkAddonCapabilitiesInFiles } from '../shared/capability-rules.mjs';
import { classifyLicense } from '../shared/license-texts.mjs';
import { buildStarterManifest } from '../shared/starter-project.mjs';

const base = () => buildStarterManifest({ name: 'Mutant', id: 'mutant-test', description: 'Mutation fixture' });
const errorsOf = manifest => validateMosaicManifest(manifest, 'mutant-test').errors;
const has = (errors, text) => errors.some(error => error.includes(text));

describe('mutation: manifest fields', () => {
  it('the unmodified fixture is valid', () => {
    assert.deepEqual(errorsOf(base()), []);
  });

  it('tab.order: refuses a float and a string, accepts a negative integer and an absent value', () => {
    for (const order of [1.5, '5', null, NaN]) {
      assert.ok(has(errorsOf({ ...base(), tab: { ...base().tab, order } }), 'tab.order must be an integer'), String(order));
    }
    assert.deepEqual(errorsOf({ ...base(), tab: { ...base().tab, order: -3 } }), []);

    const tab = { ...base().tab };
    delete tab.order;
    assert.deepEqual(errorsOf({ ...base(), tab }), []);
  });

  it('renderer.entry: refuses blank, whitespace and absolute paths', () => {
    for (const entry of ['', '   ', '/abs/index.html', 'C:\\abs\\index.html']) {
      const errors = errorsOf({ ...base(), renderer: { entry } });
      assert.ok(has(errors, 'renderer.entry'), JSON.stringify(entry));
    }
    assert.ok(has(errorsOf({ ...base(), renderer: { entry: '/abs/index.html' } }), 'safe relative path'));
    assert.ok(has(errorsOf({ ...base(), renderer: {} }), 'renderer.entry is required'));
  });

  it('main.entry: an allowlisted add-on may not escape its directory', () => {
    const manifest = { ...base(), id: 'hyperinsight', main: { entry: '../outside.js' } };
    assert.ok(has(validateMosaicManifest(manifest, 'hyperinsight').errors, 'main.entry must not escape'));
    assert.ok(!has(validateMosaicManifest({ ...manifest, main: { entry: 'main/index.js' } }, 'hyperinsight').errors, 'main.entry must not escape'));
  });

  it('updates.checkMode: refuses a value outside the enum, accepts both modes', () => {
    assert.ok(has(errorsOf({ ...base(), updates: { checkMode: 'weekly' } }), 'updates.checkMode'));
    assert.ok(has(errorsOf({ ...base(), updates: 'manual' }), 'updates.checkMode'));
    for (const checkMode of ['manual', 'automatic']) {
      assert.deepEqual(errorsOf({ ...base(), updates: { checkMode } }), []);
    }
  });

  it('minAppVersion: refuses anything that is not a SemVer string', () => {
    for (const minAppVersion of ['not-a-version', '1.2', 'v', 1, true, null]) {
      assert.ok(has(errorsOf({ ...base(), minAppVersion }), 'minAppVersion must be a valid SemVer'), String(minAppVersion));
    }
    for (const minAppVersion of ['0.1.13', '1.0.0-beta.1']) {
      assert.deepEqual(errorsOf({ ...base(), minAppVersion }), []);
    }
  });
});

describe('mutation: buckets', () => {
  it('refuses a read bucket kind declared twice', () => {
    assert.ok(has(errorsOf({ ...base(), buckets: { publishes: [], reads: ['feed-kind', 'feed-kind'] } }), 'Duplicate read bucket kind'));
  });

  it('refuses a published bucket id declared twice', () => {
    const manifest = {
      ...base(),
      permissions: ['buckets:publish'],
      buckets: { publishes: [{ id: 'same-id', kind: 'a-kind' }, { id: 'same-id', kind: 'b-kind' }], reads: [] }
    };
    assert.ok(has(errorsOf(manifest), 'Duplicate published bucket ID'));
  });
});

describe('mutation: minAppVersion against the calls an add-on makes', () => {
  const file = source => [{ file: 'renderer/app.js', source }];
  const check = (source, minAppVersion) =>
    checkAddonCapabilitiesInFiles(file(source), { ...base(), permissions: ['agents:read'], ...(minAppVersion ? { minAppVersion } : {}) });
  const both = 'addonAPI.agents.list();\naddonAPI.buckets.list();\n';

  it('field absent: an add-on that calls a versioned API must declare it', () => {
    const result = check(both);
    assert.ok(has(result.errors, 'minAppVersion is not declared'));
    assert.ok(has(result.errors, '0.1.13'), 'names the highest floor, not the first');
  });

  it('field absent and no versioned call: nothing to declare', () => {
    assert.ok(!has(check('const x = 1;\n').errors, 'minAppVersion'));
  });

  it('declared below the highest floor: error naming the highest floor', () => {
    const result = check(both, '0.1.10');
    assert.ok(has(result.errors, 'Raise minAppVersion to "0.1.13"'));
  });

  it('declared exactly at the floor: accepted', () => {
    const result = check(both, '0.1.13');
    assert.ok(!has(result.errors, 'minAppVersion'));
    assert.ok(result.checks.some(c => c.includes('covers every API')));
  });

  it('declared above the floor: accepted', () => {
    assert.ok(!has(check(both, '9.0.0').errors, 'minAppVersion'));
  });

  it('declared as a prerelease of the floor is below the floor', () => {
    assert.ok(has(check(both, '0.1.13-rc.1').errors, 'Raise minAppVersion'));
  });

  it('declared but not SemVer: left to the manifest rule, no crash and no coverage claim', () => {
    const result = check(both, 'banana');
    assert.ok(!result.checks.some(c => c.includes('covers every API')));
  });
});

describe('mutation: licence completeness', () => {
  const MIT_SHORT =
    'MIT License\nPermission is hereby granted\nThe above copyright notice and this permission notice\nTHE SOFTWARE IS PROVIDED "AS IS"';
  const APACHE_SHORT =
    'Apache License\nVersion 2.0\nEND OF TERMS AND CONDITIONS\nAPPENDIX: How to apply the Apache License to your work';
  const GPL_SHORT =
    'GNU GENERAL PUBLIC LICENSE\nVersion 3\nEND OF TERMS AND CONDITIONS\nHow to Apply These Terms to Your New Programs';

  it('a text with every marker but far too short is not a licence', () => {
    assert.equal(classifyLicense(MIT_SHORT), null);
    assert.equal(classifyLicense(APACHE_SHORT), null);
    assert.equal(classifyLicense(GPL_SHORT), null);
  });

  it('padding the same text past the length floor makes it count', () => {
    assert.equal(classifyLicense(MIT_SHORT + '\n' + 'x'.repeat(700)), 'MIT');
    assert.equal(classifyLicense(APACHE_SHORT + '\n' + 'x'.repeat(9000)), 'Apache-2.0');
    assert.equal(classifyLicense(GPL_SHORT + '\n' + 'x'.repeat(30000)), 'GPL-3.0-or-later');
  });
});

describe('SEC-04: buckets:publish and the buckets block', () => {
  const PUBLISH = 'buckets:publish';
  const bucket = { id: 'feed-one', kind: 'feed-kind' };
  const withBuckets = (permissions, buckets) => {
    const manifest = { ...base(), permissions };
    delete manifest.buckets;
    return buckets === undefined ? manifest : { ...manifest, buckets };
  };

  it('permission without any buckets block is refused', () => {
    assert.ok(has(errorsOf(withBuckets([PUBLISH])), 'requires at least one published bucket'));
  });

  it('permission with publishes: [] is refused', () => {
    assert.ok(has(errorsOf(withBuckets([PUBLISH], { publishes: [], reads: [] })), 'requires at least one published bucket'));
  });

  it('permission with only reads is refused', () => {
    assert.ok(has(errorsOf(withBuckets([PUBLISH], { reads: ['feed-kind'] })), 'requires at least one published bucket'));
  });

  it('publishing without the permission is refused', () => {
    assert.ok(has(errorsOf(withBuckets([], { publishes: [bucket] })), 'requires the buckets:publish permission'));
  });

  it('a valid publication passes', () => {
    assert.deepEqual(errorsOf(withBuckets([PUBLISH], { publishes: [bucket], reads: ['other-kind'] })), []);
  });

  it('reading buckets needs no permission', () => {
    assert.deepEqual(errorsOf(withBuckets([], { reads: ['feed-kind'] })), []);
  });

  it('malformed structures are refused without throwing', () => {
    for (const buckets of ['x', 5, [], { publishes: 'x' }, { publishes: [null] }, { publishes: [{ id: 'A', kind: 'b' }] }, { reads: [1] }, { reads: 'x' }]) {
      assert.ok(errorsOf(withBuckets([], buckets)).length > 0, JSON.stringify(buckets));
    }
  });
});
