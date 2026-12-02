/**
 * The starter project the Studio writes for a new add-on.
 *
 * One generator for every place a project is born: the CLI
 * (`scripts/addon-tools.mjs`), the in-Mosaic host (`src/host.js`) and the
 * builder's live preview (`src/App.jsx`). They used to carry three copies
 * that had drifted apart (the in-Mosaic host wrote an excerpt of the Apache
 * and GPL licences that the validator refuses). The copies are gone; a test
 * proves the three entry points now produce the same bytes.
 *
 * Browser-safe: no filesystem, no Node-only imports.
 */

import { APACHE_2_0, GPL_3_0_OR_LATER } from './license-texts.mjs';
import { isStrictSemver } from './manifest-rules.mjs';
import {
  DEFAULT_TAB_ORDER,
  ICON_FALLBACK,
  ID_PATTERN,
  MANIFEST_VERSION,
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  MAX_TAB_LABEL_LENGTH,
  MOUNT_POINTS,
  RENDERABLE_ICONS,
  SUPPORTED_LICENSES,
  UPDATE_CHECK_MODES,
  deriveIpcNamespace
} from './mosaic-schema.mjs';

/** The icon a new add-on asks for first. */
export const PREFERRED_TAB_ICON = 'Sparkles';

/**
 * The icon a generated manifest declares.
 *
 * The preferred icon when the pinned surface can render it. When a future
 * surface drops it, the surface's own fallback is used, and only if that is
 * not renderable either, the first renderable icon. The manifest validator
 * rejects an icon that is not renderable, so a generated project must never
 * name one.
 *
 * @param {string[]} [renderable] The icons the surface renders.
 * @param {string|null} [fallback] The surface's own fallback icon.
 * @returns {string}
 */
export function defaultTabIcon(renderable = RENDERABLE_ICONS, fallback = ICON_FALLBACK) {
  if (renderable.includes(PREFERRED_TAB_ICON)) return PREFERRED_TAB_ICON;
  if (fallback && renderable.includes(fallback)) return fallback;
  if (renderable.length) return renderable[0];
  throw new Error('The pinned Mosaic add-on surface lists no renderable icon.');
}

// Newlines in these would break the README, the LICENSE and the manifest layout.
const hasControlCharacters = text =>
  [...text].some(character => {
    const code = character.codePointAt(0);
    // C0, DEL, C1, the line/paragraph separators, and format characters (bidi
    // overrides, zero-width and soft hyphen) that change how a name reads.
    return code < 32 || (code >= 127 && code <= 159) || code === 0x2028 || code === 0x2029 || /\p{Cf}/u.test(character);
  });
const WINDOWS_DEVICE_NAMES = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/;

/** An http(s) URL with no whitespace in it. */
function isHttpUrl(value) {
  if (/\s/.test(value)) return false;
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/**
 * Trim and check what the user typed. Both entry points that create a project
 * run it, so a project created from the renderer is held to the same rules as
 * one created from the command line.
 *
 * @param {object} input
 * @returns {{ value: object, errors: string[] }}
 */
export function normalizeStarterInput(input = {}) {
  const text = (value, fallback = '') => String(value ?? fallback).trim();
  const notText = key => input[key] !== undefined && input[key] !== null && typeof input[key] !== 'string';
  const value = {
    name: text(input.name),
    id: text(input.id).toLowerCase(),
    description: text(input.description),
    license: text(input.license, 'pending'),
    author: text(input.author),
    homepage: text(input.homepage),
    minAppVersion: text(input.minAppVersion)
  };
  const errors = [];

  for (const key of ['name', 'id', 'description', 'license', 'author', 'homepage', 'minAppVersion']) {
    if (notText(key)) errors.push(`${key} must be a string.`);
  }

  for (const key of ['name', 'description', 'author']) {
    if (hasControlCharacters(value[key])) errors.push(`${key} must not contain control characters.`);
  }

  if (WINDOWS_DEVICE_NAMES.test(value.id)) {
    errors.push(`ID "${value.id}" is a reserved device name on Windows and cannot be a folder.`);
  }

  if (!value.name || value.name.length > MAX_NAME_LENGTH) {
    errors.push(`Add-on name must contain between 1 and ${MAX_NAME_LENGTH} characters.`);
  }
  if (!ID_PATTERN.test(value.id)) {
    errors.push('Invalid ID. Use 2–41 lowercase characters, numbers and hyphens; start with a letter.');
  }
  if (!value.description || value.description.length > MAX_DESCRIPTION_LENGTH) {
    errors.push(`Description must contain between 1 and ${MAX_DESCRIPTION_LENGTH} characters.`);
  }
  if (!SUPPORTED_LICENSES.includes(value.license)) {
    errors.push('Unsupported license selection.');
  }
  if (value.author.length > 100) {
    errors.push('Author must contain at most 100 characters.');
  }
  if (value.homepage && !isHttpUrl(value.homepage)) {
    errors.push('Homepage must be an http or https URL.');
  }
  if (value.minAppVersion && !isStrictSemver(value.minAppVersion)) {
    errors.push('Minimum app version must be a valid SemVer version.');
  }

  return { value, errors };
}

/**
 * The manifest of a new add-on. Input is trimmed, not otherwise judged: call
 * `normalizeStarterInput` first when it has not been checked.
 *
 * @param {object} input
 * @returns {object}
 */
export function buildStarterManifest(input) {
  const { name, id, description, author, homepage, minAppVersion } = normalizeStarterInput(input).value;

  return {
    manifestVersion: MANIFEST_VERSION,
    id,
    name,
    version: '0.1.0',
    description,
    ...(author ? { author } : {}),
    ...(homepage ? { homepage } : {}),
    ...(minAppVersion ? { minAppVersion } : {}),
    ipcNamespace: deriveIpcNamespace(id),
    mountPoint: MOUNT_POINTS[0],
    tab: {
      label: name.slice(0, MAX_TAB_LABEL_LENGTH),
      icon: defaultTabIcon(),
      order: DEFAULT_TAB_ORDER
    },
    renderer: {
      entry: 'renderer/index.html'
    },
    permissions: [],
    updates: {
      checkMode: UPDATE_CHECK_MODES[0]
    },
    linkVisibilityToActivation: true,
    buckets: {
      publishes: [],
      reads: []
    }
  };
}

/** Escape text for an HTML text node or attribute. */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

/**
 * Every file of a new add-on project, keyed by relative path.
 *
 * @param {object} input Already checked with `normalizeStarterInput`.
 * @param {{ year?: number }} [options] `year` is the copyright year of the MIT text.
 * @returns {{ id: string, name: string, license: string, manifest: object, files: Record<string, string> }}
 */
export function buildStarterFiles(input, { year = new Date().getFullYear() } = {}) {
  const { name, id, description, license } = normalizeStarterInput(input).value;
  const manifest = buildStarterManifest(input);

  const contents = {
    pending: `LICENSE NOT SELECTED

This is a placeholder, not a legal license.

Choose and insert the complete text of a license before publishing this add-on.
Do not distribute this placeholder as a license.
`,
    MIT: `MIT License

Copyright (c) ${year} The ${name} authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
`,
    'Apache-2.0': APACHE_2_0,
    'GPL-3.0-or-later': GPL_3_0_OR_LATER
  };

  const licenseText = contents[license];

  const files = {
    'manifest.json': JSON.stringify(manifest, null, 2),
    'LICENSE': licenseText,
    'renderer/index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <title>${escapeHtml(name)}</title>
  <style>
    body { margin: 0; padding: 48px 24px; background: #0b1020; color: #e8edf5; font: 16px system-ui, sans-serif; }
    main { max-width: 760px; margin: 10vh auto; }
    h1 { font-size: 42px; margin-bottom: 12px; }
    p { color: #a6b4c8; line-height: 1.7; }
    .eyebrow { color: #8ac8ff; letter-spacing: 2px; font-size: 12px; }
    .notice { padding: 16px; border: 1px solid #33435b; border-radius: 10px; }
  </style>
</head>
<body>
  <main>
    <p class="eyebrow">MOSAIC ADD-ON</p>
    <h1>${escapeHtml(name)}</h1>
    <p>${escapeHtml(description)}</p>
    <p class="notice">Starter project generated by Mosaic Add-on Studio. Review the official Mosaic documentation before publication.</p>
  </main>
</body>
</html>
`,
    'README.md': `# ${name}

${description}

## Project structure

- \`manifest.json\`: Mosaic Add-on Manifest v1.
- \`renderer/index.html\`: isolated add-on renderer entry.
- \`LICENSE\`: selected license or a placeholder requiring your decision.

## Development

This starter uses static HTML and does not require a build step or npm dependencies.

## Before publication

1. Review the manifest and requested permissions.
2. Select and verify the complete license text.
3. Test the add-on in the target Mosaic Companion version.
4. Review the official submission requirements.
5. Remember that local validation does not constitute Mosaic approval.
`
  };

  return { id, name, license, manifest, files };
}
