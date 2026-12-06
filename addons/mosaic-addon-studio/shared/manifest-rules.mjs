/**
 * Mosaic manifest rules — the browser-safe half of the validator.
 *
 * These are the rules the Mosaic Companion runtime applies to a manifest at
 * install time, derived from the official `addon-surface.json` artifact
 * published by Mosaic Companion.
 *
 * Nothing here touches the filesystem: the function takes a parsed manifest
 * and returns findings. That is what makes it usable from a renderer, where
 * there is no filesystem to touch — only `window.addonAPI`.
 *
 * The Node-side validator (`scripts/mosaic-manifest-validator.mjs`) imports
 * this module and adds the checks that genuinely need a disk: the LICENSE
 * text, the package.json, whether the renderer entry was built.
 */

import semver from 'semver';

/**
 * Strict SemVer. `semver.valid` alone also accepts `v1.2.3`, `=1.2.3` and
 * padded text; build metadata (`1.2.3+build`) is valid SemVer and stays valid.
 */
export const isStrictSemver = value =>
  typeof value === 'string' && semver.valid(value) !== null && !/^[\s=v]|\s$/i.test(value);

import {
  BUCKET_ID_PATTERN,
  BUCKET_KIND_PATTERN,
  BUCKET_PUBLISH_METHOD,
  ID_PATTERN,
  IPC_NAMESPACE_PATTERN,
  MAIN_ENTRY_ALLOWLIST,
  MAX_BUCKET_LABEL_LENGTH,
  MAX_BUCKET_KINDS_READ,
  MAX_BUCKETS_PUBLISHED,
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  MAX_TAB_LABEL_LENGTH,
  PERMISSION_VOCABULARY,
  permissionForCall,
  RESERVED_IPC_NAMESPACES,
  RESERVED_PERMISSIONS,
  hasPathTraversal,
  isAbsolutePath,
  isObject,
  validText,
  BUCKET_HISTORY_VALUES,
  RENDERABLE_ICONS,
  ICON_FALLBACK,
  hasSurfaceErrors,
  surfaceErrors,
  MANIFEST_VERSION,
  MOUNT_POINTS,
  UPDATE_CHECK_MODES
} from './mosaic-schema.mjs';

/**
 * Validate a parsed manifest against the v1 schema.
 *
 * @param {unknown} manifest The parsed manifest.
 * @param {string} [directoryName] The add-on directory name, when known.
 * @returns {{ valid: boolean, errors: string[], warnings: string[] }}
 */
export function validateMosaicManifest(manifest, directoryName) {
  // Bail out honestly when the pinned surface is unusable.
  if (hasSurfaceErrors()) {
    return {
      valid: false,
      errors: ['The pinned Mosaic add-on surface is invalid, so the manifest cannot be validated:', ...surfaceErrors()],
      warnings: []
    };
  }

  const errors = [];
  const warnings = [];

  const error = message => errors.push(message);

  if (!isObject(manifest)) {
    return {
      valid: false,
      errors: ['Manifest must be a JSON object.'],
      warnings
    };
  }

  if (manifest.manifestVersion !== MANIFEST_VERSION) {
    error(`manifestVersion must be exactly ${MANIFEST_VERSION}.`);
  }

  if (typeof manifest.id !== 'string' || !ID_PATTERN.test(manifest.id)) {
    error(`id must match ${ID_PATTERN.source}.`);
  } else if (directoryName && manifest.id !== directoryName) {
    error('Manifest ID must match the add-on directory name.');
  }

  if (!validText(manifest.name, 1, MAX_NAME_LENGTH)) {
    error(`name must contain between 1 and ${MAX_NAME_LENGTH} characters.`);
  }

  if (!validText(manifest.description, 1, MAX_DESCRIPTION_LENGTH)) {
    error(`description must contain between 1 and ${MAX_DESCRIPTION_LENGTH} characters.`);
  }

  if (!isStrictSemver(manifest.version)) {
    error('version must be a valid SemVer version.');
  }

  for (const field of ['author', 'homepage']) {
    if (manifest[field] !== undefined && typeof manifest[field] !== 'string') {
      error(`${field} must be a string when provided.`);
    }
  }

  if (
    manifest.minAppVersion !== undefined &&
    !isStrictSemver(manifest.minAppVersion)
  ) {
    error('minAppVersion must be a valid SemVer version.');
  }

  if (
    typeof manifest.ipcNamespace !== 'string' ||
    !IPC_NAMESPACE_PATTERN.test(manifest.ipcNamespace)
  ) {
    error(`ipcNamespace must match ${IPC_NAMESPACE_PATTERN.source}.`);
  } else if (RESERVED_IPC_NAMESPACES.includes(manifest.ipcNamespace)) {
    error(`ipcNamespace "${manifest.ipcNamespace}" is reserved by Mosaic.`);
  }

  if (!MOUNT_POINTS.includes(manifest.mountPoint)) {
    error(`mountPoint must be one of: ${MOUNT_POINTS.join(', ')}.`);
  }

  if (!isObject(manifest.tab)) {
    error('tab must be an object.');
  } else {
    if (!validText(manifest.tab.label, 1, MAX_TAB_LABEL_LENGTH)) {
      error(`tab.label must contain between 1 and ${MAX_TAB_LABEL_LENGTH} characters.`);
    }

    // Icon validation against the official surface. The application accepts
    // any non-empty icon string, so no length limit of our own.
    if (typeof manifest.tab.icon !== 'string' || !manifest.tab.icon.length) {
      error('tab.icon must be a non-empty icon name.');
    } else if (!RENDERABLE_ICONS.includes(manifest.tab.icon)) {
      const fallback = ICON_FALLBACK
        ? ` (the app falls back to "${ICON_FALLBACK}")`
        : ' (the app uses its default fallback)';
      error(`tab.icon "${manifest.tab.icon}" is not a renderable icon.${fallback}`);
    }

    if (
      manifest.tab.order !== undefined &&
      (!Number.isInteger(manifest.tab.order))
    ) {
      error('tab.order must be an integer when provided.');
    }

    if (manifest.tab.deepLink !== undefined) {
      const deepLink = manifest.tab.deepLink;

      // The application requires a non-empty param, so the Studio refuses an
      // empty one and a missing one alike.
      if (
        !isObject(deepLink) ||
        typeof deepLink.param !== 'string' ||
        !deepLink.param.length
      ) {
        error('tab.deepLink must be an object with a non-empty string param.');
      }
    }
  }

  if (
    !isObject(manifest.renderer) ||
    typeof manifest.renderer.entry !== 'string' ||
    !manifest.renderer.entry.trim()
  ) {
    error('renderer.entry is required.');
  } else if (
    isAbsolutePath(manifest.renderer.entry) ||
    hasPathTraversal(manifest.renderer.entry)
  ) {
    error('renderer.entry must be a safe relative path without traversal.');
  }

  if (manifest.main !== undefined) {
    if (
      !isObject(manifest.main) ||
      typeof manifest.main.entry !== 'string' ||
      !manifest.main.entry.trim()
    ) {
      error('main must be an object with a non-empty entry.');
    } else if (hasPathTraversal(manifest.main.entry)) {
      error('main.entry must not escape the add-on directory.');
    } else if (!MAIN_ENTRY_ALLOWLIST.includes(manifest.id)) {
      // Main-process code runs in the Mosaic main process, outside the
      // permission model. The runtime restricts it to a reviewed allowlist
      // keyed on add-on id, so an id outside it is refused at install time.
      error(
        `main.entry is reserved. The Mosaic runtime only allows main-process ` +
        `code for reviewed add-ons (${MAIN_ENTRY_ALLOWLIST.join(', ')}), ` +
        `because main-process code is not covered by the permission model.`
      );
    }
  }

  if (!Array.isArray(manifest.permissions)) {
    error('permissions must be an array.');
  } else {
    for (const permission of manifest.permissions) {
      if (typeof permission !== 'string') {
        error('Every permission must be a string.');
      } else if (RESERVED_PERMISSIONS.includes(permission)) {
        error(`Permission "${permission}" is reserved and cannot be requested.`);
      } else if (!PERMISSION_VOCABULARY.includes(permission)) {
        error(`Unknown permission: "${permission}".`);
      }
    }

    if (new Set(manifest.permissions).size !== manifest.permissions.length) {
      error('permissions must not contain duplicates.');
    }
  }

  if (manifest.buckets !== undefined) {
    if (!isObject(manifest.buckets)) {
      error('buckets must be an object.');
    } else {
      // `null` is not "absent": only a missing key defaults to an empty list.
      const publishes = 'publishes' in manifest.buckets ? manifest.buckets.publishes : [];
      const reads = 'reads' in manifest.buckets ? manifest.buckets.reads : [];

      if (!Array.isArray(publishes) || publishes.length > MAX_BUCKETS_PUBLISHED) {
        error(`buckets.publishes must be an array with at most ${MAX_BUCKETS_PUBLISHED} entries.`);
      } else {
        const ids = new Set();

        for (const item of publishes) {
          if (
            !isObject(item) ||
            typeof item.id !== 'string' ||
            !BUCKET_ID_PATTERN.test(item.id) ||
            typeof item.kind !== 'string' ||
            !BUCKET_KIND_PATTERN.test(item.kind)
          ) {
            error('Each published bucket requires valid id and kind values.');
            continue;
          }

          if (ids.has(item.id)) error(`Duplicate published bucket ID: "${item.id}".`);
          ids.add(item.id);

          if (
            item.history !== undefined &&
            !BUCKET_HISTORY_VALUES.includes(item.history)
          ) {
            error(`Bucket "${item.id}" has an invalid history value. Allowed: ${BUCKET_HISTORY_VALUES.join(', ')}.`);
          }

          if (item.label !== undefined && !validText(item.label, 1, MAX_BUCKET_LABEL_LENGTH)) {
            error(`Each published bucket label must contain 1 to ${MAX_BUCKET_LABEL_LENGTH} characters.`);
          }
        }
      }

      if (!Array.isArray(reads) || reads.length > MAX_BUCKET_KINDS_READ) {
        error(`buckets.reads must be an array with at most ${MAX_BUCKET_KINDS_READ} entries.`);
      } else {
        const kinds = new Set();

        for (const kind of reads) {
          if (typeof kind !== 'string' || !BUCKET_KIND_PATTERN.test(kind)) {
            error('Each read bucket kind must be a valid identifier.');
            continue;
          }
          if (kinds.has(kind)) error(`Duplicate read bucket kind: "${kind}".`);
          kinds.add(kind);
        }
      }

    }
  }

  // The permission that unlocks publishing is the one the application
  // pairs with the buckets namespace, not a name typed here.
  //
  // The pairing is checked against a NORMALISED bucket set, not only when
  // the manifest carries a `buckets` block. Inside that block the rule was
  // unreachable whenever the block was absent, so an add-on could hold the
  // publishing permission — which the application pairs with the
  // destructive `buckets.clear` — without declaring a single bucket.
  const publishMethodPermission = permissionForCall(
    BUCKET_PUBLISH_METHOD.namespace,
    BUCKET_PUBLISH_METHOD.method
  );

  const publishPermission =
    PERMISSION_VOCABULARY.find(
      permission => publishMethodPermission === permission
    ) ?? null;

  if (!publishPermission) {
    // The surface publishes no permission for that method, so the rule
    // cannot be checked — name the method, never a null permission.
    error(
      'The add-on surface publishes no permission for ' +
      `${BUCKET_PUBLISH_METHOD.namespace}.${BUCKET_PUBLISH_METHOD.method}, ` +
      'so the bucket publishing permission cannot be checked.'
    );
  } else {
    const declaredPublishes = manifest.buckets?.publishes;
    const hasPublishes = Array.isArray(declaredPublishes) && declaredPublishes.length > 0;
    const hasPublishPermission =
      Array.isArray(manifest.permissions) &&
      manifest.permissions.includes(publishPermission);

    if (hasPublishes && !hasPublishPermission) {
      error(`Publishing buckets requires the ${publishPermission} permission.`);
    }

    if (!hasPublishes && hasPublishPermission) {
      error(`${publishPermission} permission requires at least one published bucket.`);
    }
  }

  if (manifest.updates !== undefined) {
    if (
      !isObject(manifest.updates) ||
      (manifest.updates.checkMode !== undefined &&
       !UPDATE_CHECK_MODES.includes(manifest.updates.checkMode))
    ) {
      error(`updates.checkMode must be one of: ${UPDATE_CHECK_MODES.join(', ')}.`);
    }
  }

  if (
    manifest.linkVisibilityToActivation !== undefined &&
    typeof manifest.linkVisibilityToActivation !== 'boolean'
  ) {
    error('linkVisibilityToActivation must be a boolean.');
  }

  return { valid: errors.length === 0, errors, warnings };
}
