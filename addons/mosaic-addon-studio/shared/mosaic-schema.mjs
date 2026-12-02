/**
 * Mosaic add-on schema — the single source of truth.
 *
 * Every vocabulary, pattern and limit the Studio enforces lives here. The
 * validator, the project generator, the local API and the UI all import from
 * this module, so they cannot disagree with each other.
 *
 * The application-defined values are now derived from the official
 * `addon-surface.json` artifact published by Mosaic Companion, vendored
 * alongside this module. The Studio-specific values (npm script allowlist,
 * licence catalogue, update-check modes) remain hand-maintained because the
 * artifact does not publish them.
 *
 * When the application updates its schema, the Studio updates by re-vendoring
 * the artifact and running `npm run surface:verify`. The old drift-check
 * script is replaced by the verifier.
 *
 * This module is deliberately dependency-free and side-effect-free: it must
 * stay importable from a browser renderer as well as from Node, so that the
 * same rules can run inside a Mosaic add-on.
 */

import surface from './addon-surface.json' with { type: 'json' };
import provenance from './addon-surface.provenance.json' with { type: 'json' };

// ── Schema validation helpers ────────────────────────────────────────────

/** The surface schema this module understands. */
export const SUPPORTED_SCHEMA = 1;

/** Is this a non-empty array of strings? */
function isStringArray(value) {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

/** Compile a published pattern into a RegExp. Returns null if it does not compile. */
function toRegExp(pattern) {
  if (typeof pattern !== 'string' || !pattern) return null;
  try { return new RegExp(pattern); } catch { return null; }
}

/**
 * Check the artifact's structure and collect every problem.
 *
 * @param {unknown} candidate
 * @returns {string[]} The problems found. Empty means the surface is usable.
 */
export function validateSurface(candidate) {
  const errors = [];

  if (!isObject(candidate)) {
    return ['The add-on surface is not a JSON object.'];
  }

  if (candidate.schema !== SUPPORTED_SCHEMA) {
    errors.push(
      `The add-on surface declares schema ${JSON.stringify(candidate.schema)}, ` +
      `but this Studio understands schema ${SUPPORTED_SCHEMA}.`
    );
    return errors;
  }

  // ── the application the surface describes ─────────────────────────────────
  if (!isObject(candidate.app)) {
    errors.push('The add-on surface has no "app" block.');
  } else {
    for (const field of ['name', 'version', 'commit']) {
      if (typeof candidate.app[field] !== 'string' || !candidate.app[field]) {
        errors.push(`The add-on surface has no "app.${field}".`);
      }
    }
  }

  if (typeof candidate.sinceHorizon !== 'string' || !candidate.sinceHorizon) {
    errors.push('The add-on surface has no "sinceHorizon".');
  }

  // ── the API surface ───────────────────────────────────────────────────────
  if (!isObject(candidate.api)) {
    errors.push('The add-on surface has no "api" block.');
  } else {
    if (!isObject(candidate.api.namespaces)) {
      errors.push('The add-on surface has no "api.namespaces".');
    } else {
      for (const [namespace, spec] of Object.entries(candidate.api.namespaces)) {
        if (!isObject(spec) || !isObject(spec.methods)) {
          errors.push(`The namespace "${namespace}" has no "methods".`);
          continue;
        }
        for (const [method, detail] of Object.entries(spec.methods)) {
          if (!isObject(detail)) {
            errors.push(`The method "${namespace}.${method}" has no definition.`);
            continue;
          }
          if (detail.permission !== null && typeof detail.permission !== 'string') {
            errors.push(
              `The method "${namespace}.${method}" has a permission that is ` +
              'neither a string nor null.'
            );
          }
          if (typeof detail.since !== 'string' || !detail.since) {
            errors.push(`The method "${namespace}.${method}" has no release floor.`);
          }
        }
      }
    }

    if (!isObject(candidate.api.members)) {
      errors.push('The add-on surface has no "api.members".');
    }

    if (!isObject(candidate.api.internal)) {
      errors.push('The add-on surface has no "api.internal" block.');
    }
  }

  // ── the permission vocabularies ───────────────────────────────────────────
  if (!isObject(candidate.permissions)) {
    errors.push('The add-on surface has no "permissions" block.');
  } else {
    if (!isObject(candidate.permissions.grantable)) {
      errors.push('The add-on surface has no "permissions.grantable".');
    }
    if (!isStringArray(candidate.permissions.reserved)) {
      errors.push('The add-on surface has no "permissions.reserved" list.');
    }
  }

  if (!isStringArray(candidate.reservedIpcNamespaces)) {
    errors.push('The add-on surface has no "reservedIpcNamespaces" list.');
  }

  if (!isStringArray(candidate.mainEntryAllowlist)) {
    errors.push('The add-on surface has no "mainEntryAllowlist" list.');
  }

  // ── the renderable icons ──────────────────────────────────────────────────
  if (!isObject(candidate.tabIcons)) {
    errors.push('The add-on surface has no "tabIcons" block.');
  } else {
    if (!isStringArray(candidate.tabIcons.names) || !candidate.tabIcons.names.length) {
      errors.push('The add-on surface publishes no "tabIcons.names".');
    }
    if (
      candidate.tabIcons.fallback !== null &&
      typeof candidate.tabIcons.fallback !== 'string'
    ) {
      errors.push('The add-on surface has a "tabIcons.fallback" that is neither a string nor null.');
    }
  }

  // ── the manifest rules ────────────────────────────────────────────────────
  if (!isObject(candidate.manifest)) {
    errors.push('The add-on surface has no "manifest" block.');
  } else {
    const numeric = [
      'manifestVersion',
      'maxNameLength',
      'maxDescriptionLength',
      'maxTabLabelLength',
      'defaultTabOrder',
      'maxBucketsPublished',
      'maxBucketKindsRead',
      'maxBucketLabelLength'
    ];
    for (const field of numeric) {
      if (typeof candidate.manifest[field] !== 'number') {
        errors.push(`The add-on surface has no numeric "manifest.${field}".`);
      }
    }
    for (const field of ['idPattern', 'ipcNamespacePattern', 'bucketIdPattern', 'bucketKindPattern']) {
      if (toRegExp(candidate.manifest[field]) === null) {
        errors.push(`The add-on surface has no usable "manifest.${field}".`);
      }
    }
    if (!isStringArray(candidate.manifest.mountPoints)) {
      errors.push('The add-on surface has no "manifest.mountPoints" list.');
    }
    if (!isStringArray(candidate.manifest.bucketHistoryValues)) {
      errors.push('The add-on surface has no "manifest.bucketHistoryValues" list.');
    }
  }

  return errors;
}

/** The problems in the vendored surface, if any. */
export const SURFACE_ERRORS = validateSurface(surface);

/** Is the vendored surface usable? */
export const SURFACE_IS_VALID = SURFACE_ERRORS.length === 0;

/** The pinned surface, or null when it is unusable. */
export const ADDON_SURFACE = SURFACE_IS_VALID ? surface : null;

// ── Helper ────────────────────────────────────────────────────────────────────
/** A regex that never matches — used when the surface is invalid so that
 *  every manifest check fails instead of silently passing. */
const NEVER_MATCHES = /^(?!)/;

/** Compile a pattern string from the artifact. Returns NEVER_MATCHES if the
 *  surface is invalid or the pattern does not compile. */
function compilePattern(pattern) {
  if (!SURFACE_IS_VALID) return NEVER_MATCHES;
  if (typeof pattern !== 'string' || !pattern) return NEVER_MATCHES;
  try { return new RegExp(pattern); } catch { return NEVER_MATCHES; }
}

/** Safe number getter — returns 0 when surface is invalid so that limits
 *  appear impossibly strict (every manifest fails) rather than infinitely
 *  permissive. */
function safeNumber(value) {
  return SURFACE_IS_VALID && typeof value === 'number' ? value : 0;
}

/** Safe array getter — returns [] when surface is invalid. */
function safeArray(value) {
  return SURFACE_IS_VALID && Array.isArray(value) ? value : [];
}

// ── Identity (from the artifact) ──────────────────────────────────────────────

/** Add-on id pattern. 2–41 characters. */
export const ID_PATTERN = compilePattern(ADDON_SURFACE?.manifest?.idPattern);

/** IPC namespace pattern — published separately from the id pattern. */
export const IPC_NAMESPACE_PATTERN = compilePattern(ADDON_SURFACE?.manifest?.ipcNamespacePattern);

/** Bucket id pattern — published separately from the bucket kind pattern. */
export const BUCKET_ID_PATTERN = compilePattern(ADDON_SURFACE?.manifest?.bucketIdPattern);

/** Bucket kind pattern — published separately from the bucket id pattern. */
export const BUCKET_KIND_PATTERN = compilePattern(ADDON_SURFACE?.manifest?.bucketKindPattern);

export const MAX_NAME_LENGTH = safeNumber(ADDON_SURFACE?.manifest?.maxNameLength);
export const MAX_DESCRIPTION_LENGTH = safeNumber(ADDON_SURFACE?.manifest?.maxDescriptionLength);
export const MAX_TAB_LABEL_LENGTH = safeNumber(ADDON_SURFACE?.manifest?.maxTabLabelLength);
export const MAX_BUCKET_LABEL_LENGTH = safeNumber(ADDON_SURFACE?.manifest?.maxBucketLabelLength);
export const MAX_BUCKETS_PUBLISHED = safeNumber(ADDON_SURFACE?.manifest?.maxBucketsPublished);
export const MAX_BUCKET_KINDS_READ = safeNumber(ADDON_SURFACE?.manifest?.maxBucketKindsRead);

/** The only manifest version this runtime accepts. */
export const MANIFEST_VERSION = safeNumber(ADDON_SURFACE?.manifest?.manifestVersion);

/** The only mount point in v1. */
export const MOUNT_POINTS = safeArray(ADDON_SURFACE?.manifest?.mountPoints);

/** Default tab order when the manifest omits one. */
export const DEFAULT_TAB_ORDER = safeNumber(ADDON_SURFACE?.manifest?.defaultTabOrder);

/** Allowed bucket history values (for the bucket.kind field). */
export const BUCKET_HISTORY_VALUES = safeArray(ADDON_SURFACE?.manifest?.bucketHistoryValues);

// ── Reserved IPC namespaces (from the artifact) ────────────────────────────────
// The runtime compares by exact match, not by prefix.

export const RESERVED_IPC_NAMESPACES = reservedIpcNamespaces();

// ── Permissions (from the artifact) ───────────────────────────────────────────
// Grantable permissions are those an add-on may request. Reserved permissions
// are refused at install time — they are not "request and be denied".

export const PERMISSION_VOCABULARY = grantablePermissions();

export const RESERVED_PERMISSIONS = reservedPermissions();

/**
 * The method whose permission unlocks bucket publishing.
 *
 * Named once so the rule that pairs a published bucket with its permission
 * cannot drift from the method the application pairs it with.
 */
export const BUCKET_PUBLISH_METHOD = { namespace: 'buckets', method: 'write' };

// ── Main-process entry (from the artifact) ────────────────────────────────────
// An add-on's `main.entry` is imported into the Mosaic main process, where
// the permission model does not apply. The runtime restricts it to a
// one-entry allowlist, keyed on add-on id.

export const MAIN_ENTRY_ALLOWLIST = mainEntryAllowlist();

// ── Renderable icons (from the artifact) ──────────────────────────────────────

/** The names the application's sidebar can render. */
export const RENDERABLE_ICONS = renderableIcons();

/** The fallback icon name, or null when the surface publishes none. */
export const ICON_FALLBACK = iconFallback();


// ── npm script names (Studio-specific — not published by the artifact) ────────
//
// Transcribed from `mosaic-open-platform/scripts/adjudicate/policy.mjs`
// (ALLOWED_ADDON_SCRIPTS).
//
// This is an allowlist, not a denylist, and deliberately so: npm decides
// which script names it runs on install, and for any script `X` it also runs
// `preX` and `postX`. A denylist is a list of names npm controls, where
// anything unlisted is safe by default — which is not true.
//
// A namespaced name (`test:unit`) is permitted when the segment BEFORE the
// colon is on the list. npm has no namespaced lifecycle hooks, so nothing
// installs, publishes or runs a script by reaching such a name. The segment
// before the colon is what gets checked, so `pretest:unit` is refused exactly
// like `pretest`.

export const ALLOWED_ADDON_SCRIPTS = [
  'build',
  'dev',
  'test',
  'lint',
  'typecheck',
  'format',
  'clean',
  'watch',
  'preview',
];

/**
 * Is this an npm script name an add-on may declare?
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isPermittedScriptName(name) {
  if (typeof name !== 'string' || name === '') return false;
  if (ALLOWED_ADDON_SCRIPTS.includes(name)) return true;
  return ALLOWED_ADDON_SCRIPTS.includes(name.split(':')[0]);
}

// ── Update-check modes (Studio-specific — not published by the artifact) ──────
// The application's manifest.ts defines these, but the artifact does not
// publish them. They are hand-maintained; see docs/ADDON_SURFACE.md.

export const UPDATE_CHECK_MODES = ['manual', 'automatic'];

// ── Surface data accessors ────────────────────────────────────────────────────

/** The methods an add-on may call, keyed `namespace.method`. */
export function exposedMethods() {
  const index = new Map();
  if (!ADDON_SURFACE) return index;

  for (const [namespace, spec] of Object.entries(ADDON_SURFACE.api.namespaces)) {
    for (const [method, detail] of Object.entries(spec.methods)) {
      index.set(`${namespace}.${method}`, {
        permission: detail.permission ?? null,
        since: detail.since,
        namespace,
        method
      });
    }
  }
  return index;
}

/** The methods the application has but does not expose to add-ons. */
export function internalMethods() {
  const internal = new Set();
  if (!ADDON_SURFACE) return internal;
  for (const key of Object.keys(ADDON_SURFACE.api.internal ?? {})) {
    internal.add(key);
  }
  return internal;
}

/** The top-level members of `window.addonAPI`. */
export function rootMembers() {
  if (!ADDON_SURFACE) return [];
  return Object.keys(ADDON_SURFACE.api.members ?? {});
}

/** The namespaces an add-on may reach. */
export function namespaceNames() {
  if (!ADDON_SURFACE) return [];
  return Object.keys(ADDON_SURFACE.api.namespaces);
}

/** The methods of one namespace, as an add-on would write them. */
export function namespaceMethods(namespace) {
  if (!ADDON_SURFACE) return [];
  const spec = ADDON_SURFACE.api.namespaces[namespace];
  if (!spec) return [];
  return Object.keys(spec.methods);
}

/** The permission an API call requires. */
export function permissionForCall(namespace, method) {
  const index = exposedMethods();
  return index.get(`${namespace}.${method}`)?.permission ?? null;
}

/** The release floor for an API — the oldest Mosaic that has it. */
export function releaseFloor(namespace, method) {
  const index = exposedMethods();
  return index.get(`${namespace}.${method}`)?.since ?? null;
}

/** The icon names the application's sidebar can render. */
export function renderableIcons() {
  if (!ADDON_SURFACE) return [];
  return [...ADDON_SURFACE.tabIcons.names];
}

/** The icon the application falls back to for a name it does not know. */
export function iconFallback() {
  if (!ADDON_SURFACE) return null;
  return ADDON_SURFACE.tabIcons.fallback ?? null;
}

/** The permissions an add-on may request. */
export function grantablePermissions() {
  if (!ADDON_SURFACE) return [];
  return Object.keys(ADDON_SURFACE.permissions.grantable);
}

/** The permissions the application refuses outright. */
export function reservedPermissions() {
  if (!ADDON_SURFACE) return [];
  return [...ADDON_SURFACE.permissions.reserved];
}

/** The IPC namespaces the application reserves for itself. */
export function reservedIpcNamespaces() {
  if (!ADDON_SURFACE) return [];
  return [...ADDON_SURFACE.reservedIpcNamespaces];
}

/** The add-on ids allowed to ship main-process code. */
export function mainEntryAllowlist() {
  if (!ADDON_SURFACE) return [];
  return [...ADDON_SURFACE.mainEntryAllowlist];
}

/** The manifest rules the application applies. */
export function manifestRules() {
  if (!ADDON_SURFACE) return {};
  return ADDON_SURFACE.manifest;
}

/** The oldest Mosaic release the add-on bridge itself exists in. */
export function sinceHorizon() {
  if (!ADDON_SURFACE) return null;
  return ADDON_SURFACE.sinceHorizon ?? null;
}

/** Where the vendored surface came from. */
export function surfaceProvenance() {
  const artifact = provenance?.artifact ?? {};
  const application = provenance?.application ?? {};

  return {
    repository: artifact.repository ?? 'hypercycle-development/mosaic-open-platform',
    path: artifact.path ?? 'scripts/adjudicate/addon-surface.json',
    commit: artifact.commit ?? '',
    sha256: artifact.sha256 ?? '',
    retrievedAt: artifact.retrievedAt ?? '',
    appVersion: application.version ?? '',
    appCommit: application.commit ?? '',
    appName: application.name ?? '',
    appDescribe: application.describe ?? ''
  };
}

/** Are there any problems with the pinned add-on surface? */
export function hasSurfaceErrors() {
  return SURFACE_ERRORS.length > 0;
}

/** The problems with the pinned add-on surface, if any. */
export function surfaceErrors() {
  return [...SURFACE_ERRORS];
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Is this a plain object (not an array, not null)?
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Is this a non-blank string whose raw length does not exceed max?
 *
 * The application (mosaic-companion electron/addons/manifest.ts) measures
 * raw string length for the upper bound. This function mirrors that for
 * the max check, but still requires at least one non-whitespace character
 * (trimmed length >= min) as a conservative Studio-specific rule.
 *
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @returns {boolean}
 */
export function validText(value, min, max) {
  return (
    typeof value === 'string' &&
    value.trim().length >= min &&
    value.length <= max
  );
}

/**
 * Does this relative path escape its own root?
 *
 * Rejects any path with a `..` segment, on either separator.
 *
 * @param {string} relPath
 * @returns {boolean}
 */
export function hasPathTraversal(relPath) {
  return String(relPath).split(/[\\/]/).some(segment => segment === '..');
}

/**
 * Is this an absolute path? True for POSIX roots and Windows drive roots.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isAbsolutePath(value) {
  if (typeof value !== 'string') return false;
  // POSIX root, Windows drive root (either case), UNC share or a rooted backslash.
  return value.startsWith('/') || value.startsWith('\\') || /^[A-Za-z]:[\\/]/.test(value);
}

/**
 * Derive an IPC namespace from an add-on id, avoiding the reserved list.
 *
 * The Mosaic guide advises prefixing with the id, which makes a collision
 * very unlikely. When the id itself is reserved, the `-addon` suffix keeps
 * the namespace distinct from the reserved one.
 *
 * @param {string} id
 * @returns {string}
 */
export function deriveIpcNamespace(id) {
  const trimmed = String(id ?? '').trim();
  return RESERVED_IPC_NAMESPACES.includes(trimmed)
    ? `${trimmed}-addon`
    : trimmed;
}

/** The licence texts an add-on may declare, by SPDX identifier. */
export const SUPPORTED_LICENSES = [
  'MIT',
  'Apache-2.0',
  'GPL-3.0-or-later',
  'pending',
];
