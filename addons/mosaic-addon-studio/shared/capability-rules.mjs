/**
 * Mosaic capability checks — the browser-safe half.
 *
 * The manifest schema can tell an add-on whether its fields are shaped
 * correctly. It cannot tell the add-on whether the icon it chose will ever
 * render, whether the API method it calls exists, or whether the app version
 * it asks for is new enough to have that method. Those are the failures the
 * Mosaic catalogue's issue #19 measured across four review rounds: an
 * add-on called a method that does not exist, and nothing failed until a
 * person read the code.
 *
 * These checks read the official Mosaic add-on surface artifact published by
 * Mosaic Companion, vendored at `shared/addon-surface.json` and loaded through
 * `shared/mosaic-schema.mjs`. The rules are therefore derived from the
 * application at a pinned version, not from a list someone typed and forgot
 * to update.
 *
 * The source of an add-on arrives here as a list of `{ file, source }`
 * entries rather than as a directory, because a renderer has no filesystem:
 * inside Mosaic the files come from `addonAPI.files`, and in the local
 * Studio they come from disk. The rules are identical either way.
 */

import semver from 'semver';

import {
  SURFACE_ERRORS,
  SURFACE_IS_VALID,
  ADDON_SURFACE,
  exposedMethods,
  internalMethods,
  rootMembers,
  namespaceNames,
  namespaceMethods,
  renderableIcons,
  iconFallback,
  permissionForCall as surfacePermissionForCall,
  releaseFloor as surfaceReleaseFloor,
  surfaceProvenance
} from './mosaic-schema.mjs';

// The renderer reaches the app only through `window.addonAPI`. The add-on's
// own main-process context (`ctx`) carries `ipc`, `events`, `paths`,
// `settings` and `log` — no `api` — so a `ctx.api.*` call is a call to
// something that was never there.
const API_OBJECT = 'addonAPI';

// The wrong global. `window.mosaicAPI` does not exist; `window.addonAPI`
// does. Naming it here means the error can say what to use instead.
//
// It is anchored to `window.` on purpose. The upstream adjudicator looks
// for `window.<something>API` and nothing else, because the question is
// whether the add-on is reaching for a host global. A bare identifier is
// not that: `const mosaicAPI = {}` is an add-on's own object, and refusing
// it blocks a correct add-on over a name it chose. A false block costs
// more than a missed flag.
const WRONG_GLOBAL_PATTERN = /(?<![\w$.])\b(?:window|globalThis|self)\s*\??\.\s*(mosaicAPI)(?![A-Za-z0-9_$])/g;

/**
 * Blank out comments, preserving every line break.
 *
 * A comment that mentions a removed entry is the normal way to record a
 * removal, so a scan that cannot tell a comment from code will read a name
 * the app has deliberately freed and report a method that exists as missing.
 * This is not hypothetical: `electron/addons/buckets.ts` mentioned inside a
 * comment reads as a call to `addonAPI.buckets.ts`.
 *
 * String literals are left alone — a URL inside a string is not a comment,
 * and blanking from the `//` would swallow the rest of the line.
 *
 * Regex literals are recognised too. A `/` can begin a comment, a division
 * or a regex literal, and the previous token decides which. Without that
 * distinction, a literal that contains a comment opener opens a "block
 * comment" that is closed by the next comment terminator anywhere in the
 * file — or, when there is none, runs to the end of it — so the whole
 * remainder of the file is blanked and every check computed on it sees
 * nothing. An add-on could then carry a call to a method that does not
 * exist and the Studio would certify it.
 *
 * @param {string} source
 * @returns {string} The same text, with comment bodies replaced by spaces.
 */
export function blankComments(source) {
  const text = String(source ?? '');
  let out = '';
  let i = 0;

  // What the previous significant token was, which is what tells a regex
  // literal from a division. A regex may only begin where an expression may
  // begin: after an operator, an opening bracket, a comma, or a keyword
  // that takes an expression. After a value — an identifier, a number, a
  // string, `)` or `]` — a `/` is a division.
  let afterValue = false;

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    if (ch === '"' || ch === "'" || ch === '`') {
      // literalEnd skips a template's `${ ... }` as a unit, so a quote or a
      // backtick inside an interpolation cannot end the literal early and
      // leave a following comment to be read as code.
      const end = literalEnd(text, i);
      out += text.slice(i, end);
      i = end;
      afterValue = true;
      continue;
    }

    // A regex literal, when the previous token allows one. Its body is blanked
    // like a comment: `/addonAPI.files.read()/` is a pattern, not a call.
    if (ch === '/' && next !== '*' && next !== '/' && !afterValue) {
      const end = regexLiteralEnd(text, i);
      if (end !== -1) {
        const closing = text.lastIndexOf('/', end - 1);
        out += `/${' '.repeat(closing - i - 1)}${text.slice(closing, end)}`;
        i = end;
        afterValue = true;
        continue;
      }
      // Not a regex after all: an unterminated `/` is not a literal, so it
      // is treated as an operator and the text after it is scanned as code.
    }

    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? text.length : end + 2;
      for (let j = i; j < stop; j += 1) out += text[j] === '\n' ? '\n' : ' ';
      i = stop;
      continue;
    }

    if (ch === '/' && next === '/') {
      const end = text.indexOf('\n', i);
      const stop = end === -1 ? text.length : end;
      for (let j = i; j < stop; j += 1) out += ' ';
      i = stop;
      continue;
    }

    out += ch;
    i += 1;

    if (isIdentifierChar(ch)) {
      // A keyword that takes an expression still allows a regex to follow.
      afterValue = !EXPRESSION_KEYWORDS.has(identifierEndingAt(text, i));
    } else if (ch === ')' || ch === ']' || ch === '}') {
      afterValue = true;
    } else if ((ch === '+' || ch === '-') && text[i - 2] === ch) {
      // `n++ / 2`: after a postfix increment the `/` is a division.
      afterValue = true;
    } else if (!/\s/.test(ch)) {
      // Whitespace says nothing: in `a / b` the `/` still follows a value.
      afterValue = false;
    }
  }

  return out;
}

/**
 * Where the scanner stopped looking. Each bound below keeps the scan linear
 * on hostile input; when one is hit, code after it may go unread, so the
 * scan reports it (kind and position) instead of dropping it silently.
 * Module state is safe because the scan is synchronous.
 */
let limitSink = null;
const hitLimit = (kind, index) => limitSink?.push({ kind, index });

/** The longest `${ ... }` body that is read as code. */
const MAX_INTERPOLATION = 1500;

/** The longest regex literal that is recognised as one. */
const MAX_REGEX = 1500;

/** Template literals nested deeper than this are not looked into. */
const MAX_NESTING = 64;

const EXPRESSION_KEYWORDS = new Set([
  'return', 'typeof', 'case', 'in', 'of', 'new', 'delete', 'void',
  'instanceof', 'else', 'do', 'yield', 'await', 'throw'
]);

/**
 * Is this character part of an identifier?
 *
 * @param {string} ch
 * @returns {boolean}
 */
function isIdentifierChar(ch) {
  return /[A-Za-z0-9_$]/.test(ch);
}

/**
 * The identifier that ends at `end` (exclusive).
 *
 * @param {string} text
 * @param {number} end
 * @returns {string}
 */
function identifierEndingAt(text, end) {
  let start = end;
  while (start > 0 && isIdentifierChar(text[start - 1])) start -= 1;
  return text.slice(start, end);
}

/**
 * Where a regex literal starting at `start` ends, or -1 if it is not one.
 *
 * The literal ends at the first `/` that is neither escaped nor inside a
 * character class. A newline before that means the `/` was not a literal at
 * all — a regex cannot span lines — so the caller treats it as an operator.
 *
 * @param {string} text
 * @param {number} start
 * @returns {number}
 */
function regexLiteralEnd(text, start) {
  let j = start + 1;
  let inClass = false;

  // shortcut: a regex longer than MAX_REGEX is read as an operator, so a run
  // of `/[` costs a bounded scan each, not a scan to the end each.
  const stop = Math.min(text.length, start + MAX_REGEX);

  while (j < stop) {
    const c = text[j];

    if (c === '\\') {
      j += 2;
      continue;
    }
    if (c === '[') {
      inClass = true;
      j += 1;
      continue;
    }
    if (c === ']') {
      inClass = false;
      j += 1;
      continue;
    }
    if (c === '\n') return -1;
    if (c === '/' && !inClass) return j + 1;

    j += 1;
  }

  if (j >= stop && stop < text.length) hitLimit(`a regex literal longer than ${MAX_REGEX} characters`, start);
  return -1;
}

/**
 * Put source into the shape the call scanner can read.
 *
 * Three rewrites, and none of them changes what a call *does* — only how it
 * is spelled:
 *
 * - Comments are blanked, so a file that mentions a path in prose does not
 *   read as a call.
 * - TypeScript casts are dropped: `(window as any).addonAPI` and
 *   `(addonAPI as AddonAPI | undefined)?.buckets` are the same call as
 *   `window.addonAPI` and `addonAPI.buckets`. A scanner that cannot see
 *   through a cast reports a method that exists as missing.
 * - Optional chaining is dropped: `addonAPI?.agents?.list` is one call, not
 *   two, and the `?` is not part of the method name.
 *
 * @param {string} source
 * @returns {string}
 */
export function normalizeSource(source) {
  // The rewrites below must not reach inside a string or a template
  // literal. `const q = "addonAPI.agents.list()"` is documentation, not a
  // call, and rewriting it produced a call the add-on never made — which
  // then failed on a method that does not exist and blocked a correct
  // add-on. The segments are therefore rewritten one by one: the string
  // literals are left exactly as they are.
  //
  // The string bodies are then blanked, keeping their length and their line
  // breaks, so the scanner cannot read a call out of a literal either.
  const rewritten = mapOutsideStrings(blankComments(source), segment => {
    let out = segment;

    // `(expr as Type)` -> `(expr)`. The type may itself contain a union, so
    // the body runs to the closing parenthesis.
    // A rewrite keeps the line breaks it removes, so a later line keeps its number.
    const breaks = text => text.replace(/[^\n]/g, '');
    out = out.replace(/\(\s*([A-Za-z_$][\w$.]*)\s+as\s+[^()]*\)/g, (match, id) => `(${id})${breaks(match)}`);

    // `?.` -> `.`, but only where a member follows: `a ? .5 : b` is a
    // ternary and must survive untouched.
    out = out.replace(/\?\.(?=[A-Za-z_$])/g, '.');

    // A parenthesised API object: `(window).addonAPI` -> `window.addonAPI`.
    out = out.replace(/\(\s*(window|addonAPI)\s*\)\s*\./g, (match, id) => `${id}.${breaks(match)}`);

    return out;
  });

  // `window['addonAPI']` is `window.addonAPI`. Padded to the same length so
  // offsets into the text stay offsets into the text.
  return blankStringBodies(rewritten).replace(
    /\b(window|globalThis|self)\s*\[\s*(['"`])(addonAPI|mosaicAPI)\2\s*\]/g,
    (match, object, _quote, name) => `${object}.${name}`.padEnd(match.length)
  );
}

/**
 * Walk text from `i` until the context stack is empty or the text ends.
 *
 * The stack holds the quote of every open literal and `{` for every open
 * `${` interpolation or brace inside one. It is a loop, not recursion, so a
 * hostile input of nested `${` cannot overflow the call stack.
 */
function walkLiteral(text, i, stack, stop = text.length) {
  while (i < stop && stack.length) {
    const top = stack[stack.length - 1];
    const c = text[i];

    if (top === '{') {
      if (c === '"' || c === "'" || c === '`' || c === '{') stack.push(c);
      else if (c === '}') stack.pop();
      i += 1;
    } else if (c === '\\') {
      i += 2;
    } else if (c === top) {
      stack.pop();
      i += 1;
    } else if (top === '`' && c === '$' && text[i + 1] === '{') {
      stack.push('{');
      i += 2;
    } else {
      i += 1;
    }
  }

  return Math.min(i, stop);
}

/**
 * Index just past the closing quote of the literal that opens at `start`.
 * A template's `${ ... }` is skipped as a unit, so a quote inside it does not
 * end the template.
 */
function literalEnd(text, start) {
  return walkLiteral(text, start + 1, [text[start]]);
}

/**
 * Index of the `}` that closes a template `${` whose body starts at `start`,
 * or -1 when it never closes.
 */
function interpolationEnd(text, start) {
  const stack = ['{'];
  // shortcut: an interpolation longer than MAX_INTERPOLATION is read as plain
  // text, so a hostile run of unclosed `${` costs a bounded scan each, not a
  // scan to the end of the file each. Raise it if real code needs more.
  const end = walkLiteral(text, start, stack, Math.min(text.length, start + MAX_INTERPOLATION));
  if (stack.length && start + MAX_INTERPOLATION < text.length) {
    hitLimit(`a template interpolation longer than ${MAX_INTERPOLATION} characters`, start);
  }

  return stack.length === 0 ? end - 1 : -1;
}

/**
 * Blank the body of every string and template literal, keeping the length
 * and the line breaks.
 *
 * A literal is not code, so a call written inside one is not a call. The
 * body is replaced by spaces — a call spans the same number of characters
 * either way, so an offset into the text stays an offset into the text.
 *
 * @param {string} text
 * @returns {string}
 */
function blankStringBodies(text, depth = 0) {
  let out = '';
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (ch !== '"' && ch !== "'" && ch !== '`') {
      out += ch;
      i += 1;
      continue;
    }

    const quote = ch;
    const start = i;

    // The literal is built apart and appended once: slicing the whole output
    // for every member literal made this quadratic in the file size.
    let piece = ch;
    i += 1;

    while (i < text.length) {
      if (text[i] === '\\') {
        // A backslash at the very end has no character to escape: pad only
        // what exists, or the output would be longer than the input.
        piece += i + 1 < text.length ? '  ' : ' ';
        i += 2;
        continue;
      }
      if (text[i] === quote) {
        piece += quote;
        i += 1;
        break;
      }
      // `${ ... }` inside a template is code, not text.
      const end = quote === '`' && depth < MAX_NESTING && text.startsWith('${', i) ? interpolationEnd(text, i + 2) : -1;
      if (end !== -1) {
        piece += '${' + blankStringBodies(text.slice(i + 2, end), depth + 1) + '}';
        i = end + 1;
        continue;
      }
      piece += text[i] === '\n' ? '\n' : ' ';
      i += 1;
    }

    // A literal used as a member name — `addonAPI["agents"]["list"]()` —
    // is part of the call, not documentation. The one that follows a `.` or
    // an opening bracket directly is kept; every other literal is blanked.
    const before = text.slice(Math.max(0, start - 2), start);
    // Only an identifier is a member name: `['addonAPI.agents.list()']` is a
    // string in an array, not a call.
    const isMemberName = /[.[]$/.test(before) && /^[A-Za-z_$][\w$]*$/.test(text.slice(start + 1, i - 1));

    out += isMemberName ? text.slice(start, i) : piece;
  }

  return out;
}

/**
 * Apply a rewrite to the parts of the text that are code.
 *
 * A string or template literal is passed through untouched; everything
 * between them is handed to `rewrite`.
 *
 * @param {string} text
 * @param {(segment: string) => string} rewrite
 * @returns {string}
 */
function mapOutsideStrings(text, rewrite, depth = 0) {
  let out = '';
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;

      out += ch;
      i += 1;

      while (i < text.length) {
        if (text[i] === '\\') {
          out += text[i] + (text[i + 1] ?? '');
          i += 2;
          continue;
        }
        const end = quote === '`' && depth < MAX_NESTING && text.startsWith('${', i) ? interpolationEnd(text, i + 2) : -1;
        if (end !== -1) {
          out += '${' + mapOutsideStrings(text.slice(i + 2, end), rewrite, depth + 1) + '}';
          i = end + 1;
          continue;
        }
        out += text[i];
        if (text[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }

      continue;
    }

    // Collect the code up to the next string.
    let j = i;
    while (j < text.length && text[j] !== '"' && text[j] !== "'" && text[j] !== '`') j += 1;

    out += rewrite(text.slice(i, j));
    i = j;
  }

  return out;
}

const GLOBAL_OBJECT = String.raw`(?:window|globalThis|self)`;
const NAME = String.raw`[A-Za-z_$][\w$]*`;
const GLOBAL_NAMES = new Set(['window', 'globalThis', 'self']);

const QUOTED = '[\'"`]';

/** A destructuring pattern longer than this is not read (hostile input). */
const MAX_DESTRUCTURING_LENGTH = 4000;

/** The bounds above, for tests and for the messages that name them. */
export const SCANNER_LIMITS = Object.freeze({
  interpolation: MAX_INTERPOLATION,
  regex: MAX_REGEX,
  destructuring: MAX_DESTRUCTURING_LENGTH
});

const MEMBER_ACCESS = String.raw`\s*(?:\.\s*(${NAME})|\[\s*${QUOTED}(${NAME})${QUOTED}\s*\])`;
/** The start of a use of a name, with or without `window.` in front. */
/**
 * Not a member of another object: the name is not preceded by a `.` (with or without
 * whitespace after it), except the `...` of a spread, which is not a member access.
 */
const NOT_MEMBER = String.raw`(?:(?<!\.\s*)|(?<=\.\.\.\s*))`;
// The lookahead comes first so a run of whitespace costs one test per character, not a
// look-behind each. Only a `.` (with or without whitespace after it) makes the name a
// member of another object: an identifier before it is just code, as in `return addonAPI.x()`.
const REFERENCE = String.raw`(?=[A-Za-z_$])(?<![\w$])${NOT_MEMBER}(?:${GLOBAL_OBJECT}\s*\??\.\s*)?`;
const ASSIGNMENT = new RegExp(String.raw`(?<![\w$])(${NAME})\s*=(?!=)`, 'g');

const DECLARATION = /\b(?:const|let|var)\s*\{/g;
const AFTER_DESTRUCTURING = new RegExp(
  String.raw`\s*=\s*(?:${GLOBAL_OBJECT}\s*\.\s*)?(${NAME})(?:\s*\.\s*(${NAME}))?(?![\w$.\[])`, 'y'
);
const DIRECT_ALIAS = new RegExp(
  String.raw`\b(?:const|let|var)\s+(${NAME})\s*=\s*(?:${GLOBAL_OBJECT}\s*\.\s*)?(${NAME})\s*(?![.\w$\[])`, 'g'
);
const SPREAD_ALIAS = new RegExp(
  String.raw`\b(?:const|let|var)\s+(${NAME})\s*=\s*\{\s*\.\.\.\s*(?:${GLOBAL_OBJECT}\s*\.\s*)?(${NAME})\s*[,}]`, 'g'
);
const CONTINUED_MEMBER = new RegExp(String.raw`\s*(?:\.\s*(${NAME})|\[\s*${QUOTED}(${NAME})${QUOTED}\s*\])`, 'y');
const OPEN_CALL = /\s*\(/y;

const ENTRY_REST = new RegExp(String.raw`^\.\.\.\s*(${NAME})$`);
const ENTRY_NESTED = new RegExp(String.raw`^(${NAME})\s*:\s*\{([\s\S]*)\}$`);
const ENTRY_RENAMED = new RegExp(String.raw`^(${NAME})\s*:\s*(${NAME})\s*(?:=[\s\S]*)?$`);
const ENTRY_PLAIN = new RegExp(String.raw`^(${NAME})\s*(?:=[\s\S]*)?$`);

/** The offset of the first character of every line. */
function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

/** The 1-based line of an offset, by binary search over `lineStarts`. */
function lineNumber(starts, index) {
  let low = 0;
  let high = starts.length - 1;

  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid] <= index) low = mid;
    else high = mid - 1;
  }

  return low + 1;
}

/** Split on the commas that are not inside a nested bracket. */
function splitTopLevel(body) {
  const parts = [];
  let depth = 0;
  let start = 0;

  for (let i = 0; i < body.length; i += 1) {
    const c = body[i];
    if (c === '{' || c === '[' || c === '(') depth += 1;
    else if (c === '}' || c === ']' || c === ')') depth -= 1;
    else if (c === ',' && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }

  parts.push(body.slice(start));
  return parts;
}

/**
 * The entries of an object destructuring pattern.
 * `{ files: { read }, agents: a, list, ...rest }`.
 */
function parseDestructuring(body) {
  const entries = [];

  for (const raw of splitTopLevel(body)) {
    const part = raw.trim();
    let m;

    if (!part) continue;
    if ((m = part.match(ENTRY_REST))) entries.push({ rest: m[1] });
    else if ((m = part.match(ENTRY_NESTED))) entries.push({ key: m[1], nested: m[2] });
    else if ((m = part.match(ENTRY_RENAMED))) entries.push({ key: m[1], local: m[2] });
    else if ((m = part.match(ENTRY_PLAIN))) entries.push({ key: m[1], local: m[1] });
  }

  return entries;
}

/**
 * Every `const { ... } = <name>[.<name>]` in the text, with the target.
 * The pattern may contain nested braces, so it is found by counting them.
 */
function findDestructurings(text) {
  const found = [];
  DECLARATION.lastIndex = 0;
  let match;

  while ((match = DECLARATION.exec(text)) !== null) {
    const open = match.index + match[0].length - 1;
    const limit = Math.min(text.length, open + MAX_DESTRUCTURING_LENGTH);
    let depth = 0;
    let close = -1;

    for (let i = open; i < limit; i += 1) {
      if (text[i] === '{') depth += 1;
      else if (text[i] === '}' && (depth -= 1) === 0) { close = i; break; }
    }

    if (close === -1) {
      if (limit < text.length) hitLimit(`a destructuring pattern longer than ${MAX_DESTRUCTURING_LENGTH} characters`, match.index);
      continue;
    }

    AFTER_DESTRUCTURING.lastIndex = close + 1;
    const target = AFTER_DESTRUCTURING.exec(text);
    if (!target) continue;

    found.push({
      index: match.index,
      entries: parseDestructuring(text.slice(open + 1, close)),
      object: target[1],
      namespace: target[2] ?? null
    });
  }

  return found;
}

/**
 * Find every API call an add-on makes.
 *
 * The scanner follows the shapes real add-ons use, because the catalogue's
 * own add-ons use all of them:
 *
 * - `addonAPI.agents.list()` and `addonAPI?.agents?.list()`
 * - `const api = window.addonAPI; api.agents.list()`
 * - `const buckets = addonAPI?.buckets; buckets.write()`
 * - `addonAPI["agents"]["list"]()`
 * - `const { agents, files: { read } } = addonAPI`, `const { list } = addonAPI.agents`
 * - `const { addonAPI: api } = window`, `const api = { ...addonAPI }`
 * - `globalThis.addonAPI.x.y()`
 *
 * A call it cannot resolve is a call it does not report. That direction is
 * deliberate: an unresolved call can cost the author a missed warning, while
 * a wrongly resolved one would block an add-on that is correct.
 *
 * The work is linear in the size of the file apart from a handful of passes
 * per distinct name; no step re-scans the text for every match.
 *
 * @param {{ file: string, source: string }[]} files The add-on's source files.
 * @param {object} [options]
 * @param {string[]} [options.namespaces] The API namespace names.
 * @returns {{ ns: string, method: string, file: string, line: number, root: boolean }[]}
 */
function* matchesWhere(pattern, text, accepts) {
  pattern.lastIndex = 0;

  for (let match; (match = pattern.exec(text)) !== null;) {
    if (accepts(match)) yield match;
    else pattern.lastIndex = match.index + 1;
  }
}

export function scanApiCallsInFiles(files, options = {}) {
  try {
    return scanFiles(files, options);
  } finally {
    limitSink = null;
  }
}

function scanFiles(files, options) {
  const namespaces = Array.isArray(options.namespaces) ? options.namespaces : [];
  const calls = [];
  const seen = new Set();

  for (const file of files) {
    const limits = [];
    limitSink = limits;
    const text = normalizeSource(file.source);
    const relative = file.file;
    const starts = lineStarts(text);
    const lineAt = index => lineNumber(starts, index);

    const record = (ns, method, index, root = false) => {
      const key = root ? `.${method}` : `${ns}.${method}`;
      if (seen.has(key)) return;
      seen.add(key);
      calls.push({ ns, method, key, file: relative, line: lineAt(index), root });
    };

    const destructurings = findDestructurings(text);

    // How often each name is assigned to, counted once. A name is an alias
    // only while its own declaration is its one assignment: after
    // `let api = addonAPI; api = other;` it is not the API object any more.
    const assignments = new Map();
    for (const [, name] of text.matchAll(ASSIGNMENT)) assignments.set(name, (assignments.get(name) ?? 0) + 1);

    // Every name that holds the API object: the global itself, plus any
    // variable bound to it directly, through another alias, by spreading it,
    // by `...rest`, or by destructuring it off the global object.
    //
    // A worklist over "declared as `= value`" lists, so each declaration is
    // looked at once however many aliases there are.
    const boundTo = new Map();
    const bind = (value, name, checked) => {
      if (!boundTo.has(value)) boundTo.set(value, []);
      boundTo.get(value).push({ name, checked });
    };

    for (const [, name, value] of text.matchAll(DIRECT_ALIAS)) bind(value, name, true);
    for (const [, name, value] of text.matchAll(SPREAD_ALIAS)) bind(value, name, true);

    const apiRefs = new Set([API_OBJECT]);
    const pending = [API_OBJECT];

    for (const d of destructurings) {
      if (d.namespace) continue;

      for (const entry of d.entries) {
        // `const { addonAPI: api } = window`
        if (GLOBAL_NAMES.has(d.object) && entry.key === API_OBJECT && entry.local && !apiRefs.has(entry.local)) {
          apiRefs.add(entry.local);
          pending.push(entry.local);
        } else if (entry.rest) {
          // `const { ...rest } = addonAPI`
          bind(d.object, entry.rest, false);
        }
      }
    }

    while (pending.length) {
      for (const { name, checked } of boundTo.get(pending.pop()) ?? []) {
        if (apiRefs.has(name) || (checked && (assignments.get(name) ?? 0) > 1)) continue;
        apiRefs.add(name);
        pending.push(name);
      }
    }

    // Names that hold one namespace of the API: `const buckets =
    // addonAPI.buckets;` and `const { buckets: b } = addonAPI;`.
    const holders = new Map();
    const hold = (name, ns) => {
      if (!holders.has(name)) holders.set(name, new Set());
      holders.get(name).add(ns);
    };

    // One pass over the text finds every `<alias>.<member>`, whatever the
    // alias; the alias is then looked up, instead of one pass per alias.
    const memberPattern = new RegExp(String.raw`${REFERENCE}(${NAME})${MEMBER_ACCESS}`, 'g');

    for (const match of matchesWhere(memberPattern, text, m => apiRefs.has(m[1]))) {
      const member = match[2] || match[3];
      const end = match.index + match[0].length;

      if (!namespaces.includes(member)) {
        // A property of the API object that is not a namespace. It is
        // either a root method — `parseError`, `invoke`, `init` — or a
        // name that does not exist, and it may still be followed by a
        // method: `addonAPI.vault.getBoxes()` is a namespace that is not
        // there, not a root call.
        CONTINUED_MEMBER.lastIndex = end;
        const continued = CONTINUED_MEMBER.exec(text);

        if (continued) {
          record(member, continued[1] || continued[2], match.index);
          continue;
        }

        OPEN_CALL.lastIndex = end;
        if (OPEN_CALL.test(text)) record('', member, match.index, true);
        continue;
      }

      const before = text.slice(Math.max(0, match.index - 120), match.index);
      const bound = before.match(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*$/);
      if (bound) hold(bound[1], member);
    }

    // `addonAPI.<namespace>.<method>`, in one pass for every alias.
    if (namespaces.length) {
      const methodPattern = new RegExp(String.raw`${REFERENCE}(${NAME})${MEMBER_ACCESS}${MEMBER_ACCESS}`, 'g');
      const isNamespaceCall = m => apiRefs.has(m[1]) && namespaces.includes(m[2] || m[3]);

      for (const match of matchesWhere(methodPattern, text, isNamespaceCall)) {
        record(match[2] || match[3], match[4] || match[5], match.index);
      }
    }

    // Destructuring binds names without a member access, so the patterns
    // above never see them.
    for (const d of destructurings) {
      if (GLOBAL_NAMES.has(d.object) && !d.namespace) continue;

      if (d.namespace) {
        // `const { list, get: g } = addonAPI.agents`
        if (!apiRefs.has(d.object) || !namespaces.includes(d.namespace)) continue;
        for (const entry of d.entries) if (entry.key) record(d.namespace, entry.key, d.index);
        continue;
      }

      if (!apiRefs.has(d.object)) continue;

      // `const { agents, buckets: b, files: { read } } = addonAPI`
      for (const entry of d.entries) {
        if (!entry.key || !namespaces.includes(entry.key)) continue;

        if (entry.nested !== undefined) {
          for (const inner of parseDestructuring(entry.nested)) if (inner.key) record(entry.key, inner.key, d.index);
          continue;
        }

        hold(entry.local, entry.key);
      }
    }

    // `<holder>.<method>` for every variable that holds a namespace.
    if (holders.size) {
      const useOf = new RegExp(String.raw`(?=[A-Za-z_$])(?<![\w$])${NOT_MEMBER}(${NAME})${MEMBER_ACCESS}`, 'g');

      for (const use of matchesWhere(useOf, text, m => holders.has(m[1]))) {
        for (const ns of holders.get(use[1])) record(ns, use[2] || use[3], use.index);
      }
    }

    // What the scan could not read, with where, so the caller can say so.
    const sourceStarts = lineStarts(file.source);
    const reportedLimits = new Set();

    for (const { kind, index } of limits) {
      const line = lineNumber(sourceStarts, index);
      if (reportedLimits.has(`${kind}|${line}`)) continue;
      reportedLimits.add(`${kind}|${line}`);
      options.onLimit?.({ file: relative, line, kind });
    }
  }

  return calls;
}

/**
 * Find references to a global the app does not expose.
 *
 * @param {{ file: string, source: string }[]} files The add-on's source files.
 * @returns {{ file: string, line: number, name: string }[]}
 */
export function scanUnknownGlobalsInFiles(files) {
  const found = [];

  for (const file of files) {
    // Comments and string bodies are blanked first: "this replaced
    // window.mosaicAPI", in a comment or a message, is not a use of it.
    const text = normalizeSource(file.source);

    WRONG_GLOBAL_PATTERN.lastIndex = 0;
    const starts = lineStarts(text);
    const seen = new Set();
    let match;

    while ((match = WRONG_GLOBAL_PATTERN.exec(text)) !== null) {
      // One finding per name and line: a minified file with thousands of
      // uses on one line is one problem, not thousands of messages.
      const line = lineNumber(starts, match.index);
      if (seen.has(`${match[1]}|${line}`)) continue;
      seen.add(`${match[1]}|${line}`);
      found.push({ name: match[1], file: file.file, line });
    }
  }

  return found;
}

/**
 * Find every API namespace the source mentions, however it is reached.
 *
 * This is deliberately broader than `scanApiCallsInFiles`: it does not need
 * to resolve where the API object came from, only that a namespace name is
 * used as a property. It exists so a permission check can be conservative —
 * an add-on that reaches the API through a React state variable the
 * scanner cannot follow still gets the benefit of the doubt.
 *
 * @param {{ file: string, source: string }[]} files The add-on's source files.
 * @param {string[]} namespaces The namespace names to look for.
 * @returns {Set<string>}
 */
export function scanMentionedNamespacesInFiles(files, namespaces) {
  const mentioned = new Set();
  if (!Array.isArray(namespaces) || !namespaces.length) return mentioned;

  const pattern = new RegExp(
    String.raw`\.\s*(${namespaces.join('|')})\b`,
    'g'
  );

  for (const file of files) {
    const text = blankComments(file.source);
    pattern.lastIndex = 0;
    let match;

    while ((match = pattern.exec(text)) !== null) {
      mentioned.add(match[1]);
    }
  }

  return mentioned;
}

/**
 * The namespaces whose APIs require a given permission.
 *
 * @param {string} permission
 * @returns {string[]}
 */
function namespacesForPermission(permission) {
  const namespaces = new Set();
  const index = exposedMethods();

  for (const [key, detail] of index.entries()) {
    if (detail.permission !== permission) continue;
    namespaces.add(key.slice(0, key.lastIndexOf('.')));
  }

  return [...namespaces];
}

/**
 * The highest release floor among the calls an add-on makes.
 *
 * @param {{ ns: string, method: string }[]} calls
 * @returns {{ version: string, call: { ns: string, method: string } }|null}
 */
function highestFloor(calls) {
  let best = null;

  for (const call of calls) {
    const floor = surfaceReleaseFloor(call.ns, call.method);
    if (!floor) continue;

    if (!best || semver.gt(floor, best.version)) {
      best = { version: floor, call };
    }
  }

  return best;
}

/**
 * The checks themselves. `checkAddonCapabilitiesInFiles` wraps it so an
 * unexpected failure is reported as a finding instead of escaping as an
 * exception. Check an add-on's capabilities against the official add-on surface.
 *
 * @param {{ file: string, source: string }[]} files The add-on's source files.
 * @param {object} manifest The parsed manifest.
 * @returns {{ errors: string[], warnings: string[], checks: string[], calls: object[] }}
 */
function runCapabilityChecks(files, manifest) {
  const errors = [];
  const warnings = [];
  const checks = [];

  // Bail out honestly when the surface is unusable.
  if (!SURFACE_IS_VALID) {
    return {
      errors: ['The pinned Mosaic add-on surface is invalid, so capabilities cannot be validated:', ...SURFACE_ERRORS],
      warnings: [],
      checks: [],
      calls: []
    };
  }

  const revision = ADDON_SURFACE?.app?.describe ?? 'the pinned Mosaic Companion version';
  const exposed = exposedMethods();
  const internal = internalMethods();
  const roots = rootMembers();
  const icons = renderableIcons();
  const fallback = iconFallback();

  // ── 1. the icon must be one the app renders ─────────────────────────────
  const icon = manifest?.tab?.icon;

  if (typeof icon === 'string' && icon && icons.length) {
    if (icons.includes(icon)) {
      checks.push(`tab.icon "${icon}" is one of the ${icons.length} icons Mosaic renders.`);
    } else {
      const fallbackMsg = fallback
        ? ` (the app falls back to "${fallback}")`
        : ' (the app uses its default fallback)';
      errors.push(
        `tab.icon "${icon}" is not an icon Mosaic renders. The app keeps a ` +
        `curated set of ${icons.length} names${fallbackMsg}, so this icon will never appear. ` +
        `Valid names: ${icons.join(', ')}.`
      );
    }
  }

  // ── 2. every API call must exist ────────────────────────────────────────
  const calls = scanApiCallsInFiles(files, {
    namespaces: namespaceNames(),
    // Code the scanner could not read is code whose API calls are unknown.
    // Approving it would let an add-on hide a call behind an oversized
    // construct, so it is an error, not a warning.
    onLimit: ({ file, line, kind }) => errors.push(
      `${file}:${line} contains ${kind}, which the capability scanner does not read, ` +
      'so the API calls after it cannot be verified. Split or simplify it.'
    )
  });

  for (const wrong of scanUnknownGlobalsInFiles(files)) {
    errors.push(
      `${wrong.file}:${wrong.line} references "${wrong.name}", which Mosaic ` +
      `does not expose. The add-on API is "window.addonAPI".`
    );
  }

  const validCalls = [];

  for (const call of calls) {
    if (call.root) {
      if (!roots.includes(call.method)) {
        errors.push(
          `${call.file}:${call.line} calls addonAPI.${call.method}(), but ` +
          `that does not exist. Mosaic ${revision} exposes ` +
          `addonAPI.${roots.join(', addonAPI.')} at the top level.`
        );
      }
      continue;
    }

    const methodDetail = exposed.get(`${call.ns}.${call.method}`);

    if (!methodDetail) {
      // Check if it's an internal method (exists in the app but not exposed).
      if (internal.has(`${call.ns}.${call.method}`)) {
        errors.push(
          `${call.file}:${call.line} calls addonAPI.${call.ns}.${call.method}(), ` +
          `but that method is internal to Mosaic ${revision} and is not callable by add-ons.`
        );
      } else {
        errors.push(
          `${call.file}:${call.line} calls addonAPI.${call.ns}.${call.method}(), ` +
          `but that method does not exist. Mosaic ${revision} exposes ` +
          `addonAPI.${call.ns}.${namespaceMethods(call.ns).join(', addonAPI.' + call.ns + '.')}.`
        );
      }
      continue;
    }

    validCalls.push(call);
  }

  if (calls.length) {
    checks.push(`Found ${calls.length} API call${calls.length === 1 ? '' : 's'} in the add-on source.`);
  }

  // ── 3. minAppVersion must cover the APIs used ───────────────────────────
  const required = highestFloor(validCalls);

  if (required) {
    const declared = manifest?.minAppVersion;

    if (!declared) {
      errors.push(
        `minAppVersion is not declared, but the add-on calls ` +
        `addonAPI.${required.call.ns}.${required.call.method}(), which Mosaic ` +
        `introduced in ${required.version}. Declare minAppVersion "${required.version}" ` +
        `or newer.`
      );
    } else if (semver.valid(declared) && semver.lt(declared, required.version)) {
      errors.push(
        `minAppVersion is "${declared}", but the add-on calls ` +
        `addonAPI.${required.call.ns}.${required.call.method}(), which Mosaic ` +
        `introduced in ${required.version}. Raise minAppVersion to ` +
        `"${required.version}" or newer.`
      );
    } else if (semver.valid(declared)) {
      checks.push(
        `minAppVersion "${declared}" covers every API the add-on calls ` +
        `(highest floor: ${required.version}).`
      );
    }
  }

  // ── 4. the permissions the calls require must be declared ───────────────
//
// The application refuses an add-on that calls an API whose permission the
// manifest does not declare (`perm-used-undeclared` in the upstream
// adjudicator, a blocking gate). Without this direction the Studio accepted
// add-ons the application itself refuses: an add-on could call a
// permission-gated API and ask for nothing.
  const declaredPermissions = Array.isArray(manifest?.permissions) ? manifest.permissions : [];

  for (const call of validCalls) {
    const needed = surfacePermissionForCall(call.ns, call.method);
    if (!needed) continue;

    if (!declaredPermissions.includes(needed)) {
      errors.push(
        `${call.file}:${call.line} calls addonAPI.${call.ns}.${call.method}(), ` +
        `which requires the "${needed}" permission. Declare it in the manifest.`
      );
    }
  }

// ── 5. every declared permission should be used ─────────────────────────
  const mentionedNamespaces = scanMentionedNamespacesInFiles(files, namespaceNames());

  for (const permission of declaredPermissions) {
    const called = validCalls.some(call => {
      const needed = surfacePermissionForCall(call.ns, call.method);
      return needed === permission;
    });

    // The namespace counts as used even when the scanner could not resolve
    // the call. An add-on that reaches the API through a state variable the
    // scanner cannot follow must not be told it declares a permission it
    // does not use — a false warning costs the author more than a missed
    // one.
    const mentioned = namespacesForPermission(permission).some(
      ns => mentionedNamespaces.has(ns)
    );

    if (!called && !mentioned) {
      warnings.push(
        `Permission "${permission}" is declared, but no API the add-on calls ` +
        `requires it.`
      );
    }
  }

  return { errors, warnings, checks, calls };
}

/**
 * The provenance of the pinned surface, for display.
 *
 * @returns {{ repository: string, revision: string, commit: string, sha256: string, retrievedAt: string }}
 */
export function referenceProvenance() {
  return surfaceProvenance();
}

/**
 * Check an add-on's capabilities against the official add-on surface.
 *
 * Never throws: a failure inside the scanner is returned as an error, so a
 * hostile or unusual file makes validation fail loudly instead of crashing
 * the caller (the CLI, the local API or the in-app validator).
 *
 * @param {{ file: string, source: string }[]} files The add-on's source files.
 * @param {object} manifest The parsed manifest.
 * @returns {{ errors: string[], warnings: string[], checks: string[], calls: object[] }}
 */
export function checkAddonCapabilitiesInFiles(files, manifest) {
  try {
    return runCapabilityChecks(files, manifest);
  } catch (error) {
    return {
      errors: [`The capability scanner failed (${error?.name ?? 'Error'}: ${error?.message ?? error}); the add-on could not be checked.`],
      warnings: [],
      checks: [],
      calls: []
    };
  }
}
