// ============================================================================
// Adjudication policy — the fixed vocabularies and pattern sets the
// deterministic checker enforces against a contributed addon patch.
//
// SOURCE OF TRUTH for the manifest vocabularies below is the app itself:
//   mosaic-companion/electron/addons/manifest.ts
//     - PERMISSION_VOCABULARY
//     - RESERVED_PERMISSIONS
//     - RESERVED_IPC_NAMESPACES
// The app's validateManifest() is the authoritative FULL validator, run at
// install time. This file mirrors only the policy subset that matters for
// *review* (what capabilities a contribution may declare), so a reviewer sees
// a violation before install rather than after. Keep these in sync by hand;
// `adjudicate.mjs --app-src <path>` can cross-check for drift when a
// mosaic-companion checkout is available.
// ============================================================================

/** Permissions an addon may declare in v1. (manifest.ts §5.2) */
export const PERMISSION_VOCABULARY = [
  "wallet:read",
  "agents:read",
  "agents:write",
  "mcp:read",
  "mcp:call",
  "nodes:read",
  "shell:open-external",
  "buckets:publish",
  "media:camera",
  "media:microphone",
  "folders:read",
  // Create-only Vault Box creation and opening a Box's Agent Access tab.
  // Mirrors host PR #176 (createBox / openBox); vault:read stays reserved.
  "vault:write",
];

/** Named so the strings are stable, but REJECTED at install in v1. Declaring
 * any of these is a hard failure. (manifest.ts §5.2) */
export const RESERVED_PERMISSIONS = [
  "wallet:sign",
  "agents:delete",
  "vault:read",
  "notifications",
];

/** ipcNamespace values an addon may not claim (collision with core). */
export const RESERVED_IPC_NAMESPACES = [
  "nodes", "ai-agents", "ai-agents-history", "themes", "gmail", "web3",
  "vault", "media", "window", "dialog", "sandbox", "toolSandbox",
  "chronicle", "tools", "mcp", "chat", "ide", "aimnodes", "payments-jit",
  "addon", "addon-api", "addons", "tab-prefs",
];

// Manifest field constraints mirrored from manifest.ts.
export const ID_PATTERN = /^[a-z][a-z0-9-]{1,40}$/;
export const IPC_NAMESPACE_PATTERN = /^[a-z][a-z0-9-]{1,40}$/;
export const MAX_NAME_LENGTH = 40;
export const MAX_DESCRIPTION_LENGTH = 200;
export const MAX_TAB_LABEL_LENGTH = 24;
// Subset of node-semver — mosaic-open-platform has no semver dependency. Good enough
// to catch a malformed version; the app applies the full check at install.
export const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

// ── Scope: everything a patch touches must live under addons/<id>/ ──────────
// Paths matching these are never part of a legitimate addon contribution and,
// if touched, escalate the scope violation from "unexpected" to "critical".
export const SENSITIVE_PATH_PATTERNS = [
  { re: /(^|\/)addon-registry\.json$/, why: "the signed addon registry" },
  { re: /\.sig$/, why: "a signature file" },
  { re: /(^|\/)fixtures\//, why: "signing-key fixtures" },
  { re: /(^|\/)\.github\//, why: "CI / release workflows" },
  { re: /(^|\/)scripts\//, why: "build / signing / adjudication tooling" },
  { re: /^package(-lock)?\.json$/, why: "root repo tooling manifest" },

  // Package-manager configuration, anywhere in the patch — including inside
  // the addon's own directory, which is why these are here and not in the
  // "outside addons/<id>/" check.
  //
  // `npm install` reads an `.npmrc` from the package directory it runs in, so
  // a submitted `.npmrc` re-points the registry — or supplies a token — for
  // the install that builds the addon we are about to sign. The dependency
  // ranges in package.json would still read as ordinary registry ranges while
  // resolving to something else entirely, which defeats reviewing the
  // dependencies at all. The yarn/pnpm/bun equivalents do the same job.
  { re: /(^|\/)\.npmrc$/, why: "npm config — can re-point the registry for the build" },
  { re: /(^|\/)\.yarnrc(\.yml)?$/, why: "yarn config — can re-point the registry for the build" },
  { re: /(^|\/)pnpm-workspace\.yaml$/, why: "pnpm workspace config" },
  { re: /(^|\/)\.pnpmfile\.cjs$/, why: "pnpm hook file — executes during install" },
  { re: /(^|\/)bunfig\.toml$/, why: "bun config — can re-point the registry for the build" },

  // Git configuration that changes what a DIFF shows, which is a different
  // kind of danger from the ones above: it does not alter what the build does,
  // it alters what a reviewer sees.
  //
  // `.gitattributes` inside the addon's own directory, containing `*.js -diff`,
  // makes `git format-patch` emit `GIT binary patch` for every JavaScript file
  // in the submission. The parsed patch then has no added lines, so the stage 5
  // capability scan has nothing to read and the judgment queue comes back
  // `(none)`. Verified 2026-11-27: a file containing `child_process`, `exec(`,
  // `eval(` and a `wss://` exfiltration host produced `VERDICT: PASS — no items
  // flagged`. The gates that read the tree rather than the patch are
  // unaffected, so this hides the report rather than passing a gate — but the
  // report is the reviewer's agenda, and a scan that silently reads nothing is
  // worse than no scan.
  { re: /(^|\/)\.gitattributes$/, why: "git attributes — can suppress the diff a reviewer reads" },
  { re: /(^|\/)\.mailmap$/, why: "git mailmap — can rewrite the authorship a reviewer sees" },
];

// The complete set of `scripts` keys an addon's package.json may declare.
//
// This is an ALLOWLIST, and that is the whole point. npm decides which script
// names it runs by itself at install time, not us, and it has more of them than
// are obvious: for any script X it also runs `preX` before and `postX` after.
// A denylist of "dangerous" names has to enumerate a set npm controls and can
// extend, and an unlisted name is then safe by default — which is exactly
// backwards. Measured on npm 11: `preinstall`, `install`, `postinstall`,
// `preprepare`, `prepare`, `postprepare` and `prepublish` all execute on a
// plain `npm install`, in a package with no dependencies and no `prepare`
// script. The previous denylist here held five of those seven.
//
// The need is small enough that inverting costs nothing real: scripts/build-addon.mjs
// runs exactly one script from a submitted addon, `build`. Everything else below
// is author convenience that the pipeline never invokes. An addon needing a name
// that is not here should say why in its pull request, and this list should grow
// deliberately rather than a submission slipping past because npm invented a
// hook we had not heard of.
export const ALLOWED_ADDON_SCRIPTS = [
  "build", "dev", "test", "lint", "typecheck", "format", "clean", "watch", "preview",
];

/**
 * Is this script name permitted? A name passes when it is on the list above, or
 * when the segment before its first colon is.
 *
 * The namespaced form was added for #14, after a submission was refused for
 * `typecheck:tests` while `typecheck` was permitted. npm has no namespaced
 * lifecycle hooks: nothing installs, publishes or runs another script in a way
 * that reaches `typecheck:tests`, so the exact-match refusal was turning away a
 * name that cannot do what this gate exists to prevent.
 *
 * The pre/post surface that motivates the allowlist is untouched, and that is
 * the property to preserve when editing this. `pretest` is not on the list, so
 * neither `pretest` nor `pretest:unit` passes — the base segment is checked, not
 * merely stripped. Likewise `postinstall` and `prepare` are refused exactly as
 * before, by not being on the list under any form.
 */
export function isPermittedScriptName(name) {
  if (typeof name !== "string" || name === "") return false;
  if (ALLOWED_ADDON_SCRIPTS.includes(name)) return true;
  return ALLOWED_ADDON_SCRIPTS.includes(name.split(":")[0]);
}

// Kept only to make a rejection message more useful: if the offending name is
// one of these, the submitter gets told it executes on install rather than just
// that it is not permitted. Never used as the check itself — see above.
//
// These are exactly the names measured to run on a plain `npm install` (npm 11).
// `prepublishOnly`, `preuninstall` and `postuninstall` are deliberately NOT here:
// they do not run on install, and telling a submitter otherwise is its own small
// false statement. They are still refused — by not being on the allowlist.
export const INSTALL_LIFECYCLE_SCRIPTS = [
  "preinstall", "install", "postinstall",
  "preprepare", "prepare", "postprepare",
  "prepublish",
];

// A dependency specifier that is not a plain semver/range from the registry
// (git URLs, tarball URLs, local paths, github: shorthand, bare user/repo, or
// an aliased package) — hard failure: each defeats source review by pinning to
// something mutable, or by installing a package other than the one named.
//
// Two forms are easy to miss and both were live here until 2026-08-25:
//
//   "lodash": "attacker/lodash"   bare user/repo. npm resolves this to a
//                                 GitHub tarball at the default branch HEAD —
//                                 mutable, and reviewed by nobody. Only the
//                                 `user/repo#ref` form used to be caught.
//   "lodash": "npm:evil@1.0.0"    an alias. The name in the manifest is not
//                                 the package that gets installed.
//
// Anything that is not a bare semver range should be treated as suspect here;
// the allowlist below is deliberately narrow.
// The path forms are anchored to a following slash on purpose: a bare `~` or
// `.` prefix also matches ordinary semver ranges, and `~2.0.0` is about as
// common a dependency spec as exists. The previous character class rejected it.
export const NON_REGISTRY_DEP_RE =
  /^(git\+|git:|https?:|file:|link:|portal:|github:|npm:|workspace:|patch:|[^@\s]+\/[^@\s]+(#|$)|\.{1,2}\/|~\/|\/)/i;

// A lockfile entry's `resolved` URL must be a tarball on the public registry.
// Anchored to the host so a lookalike path cannot satisfy it, and the scheme is
// pinned to https so a plain-http mirror is refused too.
//
// Deliberately narrower than NON_REGISTRY_DEP_RE's inverse: that one asks "is
// this declared range something other than a semver range", which is a question
// about intent. This asks "did npm actually record a URL on the registry",
// which is a question about fact, and admits no forms beyond the one.
export const REGISTRY_TARBALL_RE = /^https:\/\/registry\.npmjs\.org\//;

// The app's own trust boundary for main-process code, mirrored. An addon whose
// id is not here may not ship `main.entry` at all: main-process code runs
// unsandboxed with full Node and Electron access, and the permission model
// does not apply to it. The app rejects the install outright
// (`electron/addons/manifest.ts`), so a patch that adds `main.entry` to any
// other addon cannot ever be published — the pipeline must say so rather than
// leaving it to a reviewer to notice.
// Bucket declarations, mirrored from manifest.ts. A bucket is one addon's data
// exposed to another, so what a submission publishes and what it is willing to
// read are reviewable facts — they belong in the diff beside its permissions.
export const BUCKET_ID_PATTERN = /^[a-z][a-z0-9-]{1,40}$/;
export const BUCKET_KIND_PATTERN = /^[a-z][a-z0-9-]{1,40}$/;
export const MAX_BUCKETS_PUBLISHED = 8;
export const MAX_BUCKET_KINDS_READ = 8;
export const MAX_BUCKET_LABEL_LENGTH = 40;
export const BUCKET_HISTORY_VALUES = ["all"];

export const MAIN_ENTRY_ALLOWLIST = ["hyperinsight"];

// ── Capability scan — produces the JUDGMENT QUEUE, never a verdict ──────────
// Each hit is a file:line a human must read and rule on. Categories are
// ordered roughly by how much they matter for an isolated addon.
export const SCAN_CATEGORIES = [
  {
    key: "native-exec",
    label: "Native/process execution (runs outside the webview sandbox)",
    patterns: [
      /\bchild_process\b/,
      /\bspawn(Sync)?\s*\(/,
      // `.exec(` on its own is RegExp.prototype.exec, which any scanner,
      // validator or syntax highlighter uses — so a dotted bare `exec` is
      // excluded and only the unqualified call is kept. The named variants
      // have no RegExp counterpart and stay matchable either way; a
      // `cp.execSync()` is still reached through child_process above.
      /(?<![.\w$])exec\s*\(/,
      /\bexec(File|Sync|FileSync)\s*\(/,
      /["']node:child_process["']/,
    ],
  },
  {
    key: "sandbox-escape",
    label: "Direct Electron/IPC access (addons must use window.addonAPI only)",
    patterns: [
      /require\(\s*["']electron["']\s*\)/,
      /\bipcRenderer\b/,
      /\bwindow\.electronAPI\b/,
      /\bnodeIntegration\b/,
      /\bwebPreferences\b/,
    ],
  },
  {
    key: "dynamic-eval",
    label: "Dynamic code evaluation",
    patterns: [/\beval\s*\(/, /new\s+Function\s*\(/, /\bvm\.(runIn|compile)/],
  },
  {
    key: "wallet-signing",
    label: "Transaction signing / submission (the withheld wallet:sign surface)",
    patterns: [/\bsignTx\b/, /\bsubmitTx\b/, /\bsignData\b/, /\bpartialSign\b/, /\.enable\s*\(\s*\)/],
  },
  {
    key: "network",
    label: "Network egress (no host allowlist exists yet — enumerate & judge)",
    patterns: [/\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\bWebSocket\b/, /\baxios\b/, /\bnet\.connect\b/, /\bdns\./],
  },
  {
    key: "fs-write",
    label: "Filesystem writes (must stay within ctx.paths.data)",
    patterns: [/fs\.(write|append|unlink|rm|rmdir|mkdir|chmod|symlink)/, /writeFileSync/],
  },
  {
    key: "secrets",
    label: "Secret / key material handling",
    patterns: [
      /\b(privateKey|mnemonic|seedPhrase|secretKey)\b/i,
      /process\.env\.[A-Z0-9_]*(KEY|TOKEN|SECRET|PASSWORD|PASSPHRASE)/,
    ],
  },
  {
    key: "obfuscation",
    label: "Possible obfuscation (hand-review the source it hides)",
    patterns: [/[A-Za-z0-9+/]{240,}={0,2}/, /(\\x[0-9a-fA-F]{2}){8,}/, /String\.fromCharCode\s*\(/],
  },
];

// Extract bare hostnames from any URL literals, for the network judgment list.
//
// `https?` alone is not the egress surface. A renderer reaches the network
// over WebSocket as readily as over HTTP, and WebRTC names its relays with
// `stun:`/`turn:` and no `//` at all. An add-on whose only two hosts are a
// `wss://` relay and a STUN server therefore enumerated as contacting
// nothing, while the reviewer was shown hosts harvested from its README —
// a list that is worse than no list, because it reads as a complete one.
// Match the capturing group that fired: m[1] for the authority forms,
// m[2] for the scheme-only ones.
export const URL_RE =
  /\b(?:https?|wss?):\/\/([^\s/"'`)]+)|\b(?:stuns?|turns?):([^\s/"'`)]+)/g;
