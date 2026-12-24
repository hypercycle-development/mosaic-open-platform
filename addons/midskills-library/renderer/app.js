// Midskills Library — add-on for Mosaic Companion.
//
// The UI is a working replica of https://midskills.sevryn.xyz/browse: same
// typography, light grid paper, pill filters, journey strip and three-up
// skill cards — wired to the add-on's real capabilities (packs, one-click
// Vault Box creation, loop kit).
//
// With `vault:write`, Move pack into Box calls the host's narrow Vault create
// API to create a real Box containing the pack's entries. The add-on still
// cannot read/edit existing Boxes or grant Agent Access — delegation stays
// in Mosaic → Vault → Agent Access.

import {
  createSource,
  SOURCE_REPO,
  CATEGORY_ORDER,
  categoryKey,
  categoryLabel,
} from "./midskills-source.js";
import {
  buildPackExport,
  buildLoopSeed,
  defaultBoxName,
  defaultBoxDescription,
} from "./export.js";

const api = window.addonAPI;
const SETTINGS_KEY = "midskills-library";
const THEME_KEY = "midskills-library-theme";
const EXPORT_BUDGET_CHARS = 120_000;

const DEFAULT_FILTERS = {
  q: "",
  category: "all",
  level: "all",
  track: "all",
  tool: "all",
  template: false,
  sort: "recommended",
  tag: "",
};

const LEVELS = [
  { key: "beginner", label: "Beginner" },
  { key: "intermediate", label: "Intermediate" },
  { key: "advanced", label: "Advanced" },
];
const LEVEL_RANK = { beginner: 0, intermediate: 1, advanced: 2 };

const TOOLS = [
  { key: "cursor", label: "Cursor", logo: "logos/cursor.png" },
  { key: "claude", label: "Claude Code", logo: "logos/claude.png" },
  { key: "codex", label: "Codex", logo: "logos/openai.png" },
  { key: "gemini", label: "Gemini", logo: "logos/gemini.png" },
  { key: "windsurf", label: "Windsurf", logo: "logos/windsurf.svg" },
  { key: "copilot", label: "GitHub Copilot", logo: "logos/github.png" },
  { key: "kiro", label: "Kiro", logo: "logos/kiro.png" },
  { key: "opencode", label: "OpenCode", logo: "logos/opencode.png" },
  { key: "1am-wallet", label: "1AM Wallet", logo: "logos/1am-wallet.svg" },
];
const FILTER_TOOLS = TOOLS.filter((t) => t.key !== "1am-wallet");

const ICONS = {
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  folder: '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  layout: '<rect width="18" height="7" x="3" y="3" rx="1"/><rect width="9" height="7" x="3" y="14" rx="1"/><rect width="5" height="7" x="16" y="14" rx="1"/>',
  layers: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  package: '<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
  rocket: '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/>',
  sparkles: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/>',
};

const state = {
  view: "library",
  source: null,
  sourceError: "",
  sourceLoaded: false,
  skills: [],
  filters: { ...DEFAULT_FILTERS },
  selectedSkillId: "",
  preview: null,
  detailPromptIdx: 0,
  previewPackId: "",
  packs: [],
  selectedPackId: "",
  agents: [],
  agentsError: "",
  checklist: {},
  loopAgentId: "",
  loopPrompt: null,
  loopSeed: null,
  contentCache: new Map(),
  contentErrors: {},
  busy: false,
  mascotTip: "",
};

const $ = (sel) => document.querySelector(sel);

/* ── DOM helpers ─────────────────────────────────────────────────────── */

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k === "value") node.value = v;
    else if (k === "checked") node.checked = Boolean(v);
    else if (k === "disabled") node.disabled = Boolean(v);
    else if (k === "hidden") node.hidden = Boolean(v);
    else if (k === "html") node.innerHTML = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function icon(name, size = 16, cls = "") {
  const box = el("span", { class: `ic${cls ? ` ${cls}` : ""}`, "aria-hidden": "true" });
  box.style.width = `${size}px`;
  box.style.height = `${size}px`;
  box.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;
  return box;
}

const uid = (prefix) =>
  `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;

const fmt = (n) => Number(n || 0).toLocaleString("en-US");
const escapeHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

/* ── errors, status, toast ───────────────────────────────────────────── */

function readError(error) {
  try {
    const { code, message } = api.parseError(error);
    if (code && code !== "UNKNOWN_ERROR") return `${code}: ${message}`;
    return message || String(error);
  } catch {
    return error instanceof Error ? error.message : String(error);
  }
}

function setStatus(text, kind = "") {
  const node = $("#status");
  if (node) node.textContent = text;
  const dot = $("#status-dot");
  if (dot) {
    dot.classList.remove("ok", "warn", "bad");
    if (kind) dot.classList.add(kind);
  }
}

let toastTimer;
function toast(text, bad = false) {
  const node = $("#toast");
  if (!node) return;
  node.textContent = text;
  node.className = `toast${bad ? " bad" : ""}`;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 2800);
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = el("textarea", { style: "position:fixed;opacity:0" });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  toast(`${label} copied`);
}

/* ── command deck, mascot, tiny celebrations ─────────────────────── */

function findAgent(id) {
  return state.agents.find((a) => String(a.id) === String(id)) || null;
}

function clearPackBox(pack) {
  if (!pack) return;
  delete pack.boxId;
  delete pack.boxedName;
  delete pack.boxEntryCount;
  delete pack.boxedAt;
}

function boxCreatedCount() {
  return state.packs.filter((p) => p.boxId).length;
}

const BIT_TIPS = [
  "Small packs win. 3–6 sharp skills beat a 30-skill kitchen sink.",
  "Create a pack, add skills, then hit Move pack into Box. Done.",
  "The Box description is read by your companion — write it like a mission brief.",
  "One pack per job: wallet work, contracts, and node ops stay tidy apart.",
  "Move pack into Box writes a real Box straight into Mosaic Vault.",
  "Vault delegation happens in Mosaic: open the new Box and pick your companion under Agent Access.",
  "A loop seed gives your pack a workflow. Import it in Stargate Loops.",
  "Boop count is rising. BIT is filing no paperwork about this.",
];

let bitTipIdx = 0;
let bitBoops = 0;

function bitNextStep() {
  if (!state.sourceLoaded) return { mood: "curious", text: "Booting the skill uplink…" };
  if (!state.source) return { mood: "sleepy", text: "No signal. Check MCP or the network, then hit refresh." };
  if (!state.skills.length) return { mood: "curious", text: "No skills loaded yet. Give refresh a tap." };
  if (!state.packs.length) return { mood: "eager", text: "Fresh recruit! Hit + Create Pack, then add some skills." };
  const target = state.packs.find((p) => p.id === state.previewPackId) || state.packs[0];
  if (target && !target.skillIds.length) return { mood: "eager", text: `“${target.name}” is empty. Add a few skills from Skills.` };
  const loadedPacks = state.packs.filter((p) => p.skillIds.length);
  if (loadedPacks.some((p) => !p.boxId)) return { mood: "eager", text: "Pack ready! Open Packs and hit Move pack into Box." };
  if (loadedPacks.length) return { mood: "proud", text: "Box is in Vault! Open Packs and click Delegate in Vault to pick a companion." };
  return { mood: "curious", text: "All quiet at base. Stack skills or boop me for a tip." };
}

function renderCommandDeck() {
  const root = $("#command-stats");
  if (root) {
    const tiles = [
      { icon: "book", label: "Skills online", value: state.source ? state.skills.length : 0, tone: "green", hint: "Skills", go: () => { switchView("library"); document.querySelector(".browse-section")?.scrollIntoView({ behavior: "smooth", block: "start" }); } },
      { icon: "package", label: "Packs", value: state.packs.length, tone: "violet", hint: "Packs", go: () => switchView("packs") },
      { icon: "rocket", label: "Boxes in Vault", value: boxCreatedCount(), tone: "amber", hint: "Boxes created in Vault by this add-on", go: () => switchView("packs") },
      { icon: "users", label: "Companions", value: state.agents.length, tone: "cyan", hint: "Read-only list", go: () => switchView("companions") },
    ];
    root.replaceChildren(...tiles.map((tile) =>
      el("button", {
        class: `stat-tile surface surface-hover tone-${tile.tone}`,
        type: "button",
        title: tile.hint,
        onclick: tile.go,
      },
        el("span", { class: "stat-icon" }, icon(tile.icon, 16)),
        el("span", { class: "stat-copy" },
          el("span", { class: "stat-value", text: fmt(tile.value) }),
          el("span", { class: "stat-label", text: tile.label }),
        ),
      ),
    ));
  }

  const btn = $("#mascot-btn");
  const bubble = $("#mascot-bubble");
  if (btn || bubble) {
    const next = bitNextStep();
    const tip = state.mascotTip;
    const text = tip || next.text;
    if (bubble) bubble.textContent = text;
    if (btn) {
      btn.dataset.mood = next.mood;
      btn.title = tip ? "Boop BIT for another tip" : "Boop BIT for a mission tip";
    }
  }
}

function boopMascot() {
  state.mascotTip = BIT_TIPS[bitTipIdx % BIT_TIPS.length];
  bitTipIdx += 1;
  bitBoops += 1;
  const btn = $("#mascot-btn");
  if (btn) {
    btn.classList.remove("is-booped");
    void btn.offsetWidth;
    btn.classList.add("is-booped");
  }
  renderCommandDeck();
  if (bitBoops % 5 === 0) {
    celebrate({ count: 18 });
    toast("BIT is thrilled. Tiny celebration!");
  }
}

function celebrate({ count = 28 } = {}) {
  if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const layer = el("div", { class: "confetti-layer", "aria-hidden": "true" });
  const colors = ["#0a0a0a", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4", "#84cc16", "#ec4899"];
  const originX = window.innerWidth / 2;
  const originY = window.innerHeight * 0.42;
  for (let i = 0; i < count; i += 1) {
    const bit = el("i", { class: "confetti-bit" });
    const angle = (-90 + (Math.random() * 120 - 60)) * (Math.PI / 180);
    const power = 130 + Math.random() * 240;
    bit.style.left = `${originX + (Math.random() * 90 - 45)}px`;
    bit.style.top = `${originY}px`;
    bit.style.background = colors[i % colors.length];
    bit.style.setProperty("--dx", `${(Math.cos(angle) * power * 1.15).toFixed(1)}px`);
    bit.style.setProperty("--dy", `${(Math.sin(angle) * power).toFixed(1)}px`);
    bit.style.setProperty("--fall", `${(230 + Math.random() * 140).toFixed(0)}px`);
    bit.style.setProperty("--rot", `${(Math.random() * 720 - 360).toFixed(0)}deg`);
    bit.style.animationDelay = `${(Math.random() * 0.08).toFixed(2)}s`;
    if (i % 3 === 0) bit.style.borderRadius = "50%";
    layer.append(bit);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 1500);
}

/* ── theme ───────────────────────────────────────────────────────────── */

function currentTheme() {
  return document.body.dataset.uiTheme === "dark" ? "dark" : "light";
}

function updateThemeButton() {
  const btn = $("#btn-theme");
  if (!btn) return;
  const dark = currentTheme() === "dark";
  btn.replaceChildren(icon(dark ? "sun" : "moon", 16));
  const label = dark ? "Switch to light theme" : "Switch to dark theme";
  btn.title = label;
  btn.setAttribute("aria-label", label);
}

function setTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  document.body.dataset.uiTheme = next;
  try { localStorage.setItem(THEME_KEY, next); } catch { /* storage may be disabled */ }
  updateThemeButton();
}

function applySavedTheme() {
  let saved = "";
  try { saved = localStorage.getItem(THEME_KEY) || ""; } catch { saved = ""; }
  document.body.dataset.uiTheme = saved === "dark" ? "dark" : "light";
  updateThemeButton();
}

/* ── persistence ────────────────────────────────────────────────────── */

async function saveSettings() {
  try {
    await api.settings.set({
      [SETTINGS_KEY]: {
        packs: state.packs,
        selectedPackId: state.selectedPackId,
        checklist: state.checklist,
        filters: state.filters,
        loopAgentId: state.loopAgentId,
      },
    });
  } catch (error) {
    setStatus(`Could not save: ${readError(error)}`, "bad");
  }
}

let saveTimer;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSettings, 400);
}

async function loadSettings() {
  let stored = {};
  try { stored = (await api.settings.get()) || {}; } catch { stored = {}; }
  const saved = stored[SETTINGS_KEY] || {};

  state.packs = (Array.isArray(saved.packs) ? saved.packs : [])
    .filter((p) => p && typeof p.id === "string")
    .map((p) => ({
      id: p.id,
      name: String(p.name || "Pack"),
      description: String(p.description || ""),
      skillIds: Array.isArray(p.skillIds) ? p.skillIds.filter((x) => typeof x === "string") : [],
      boxName: String(p.boxName || ""),
      boxDescription: String(p.boxDescription || ""),
      boxId: typeof p.boxId === "string" ? p.boxId : "",
      boxedName: typeof p.boxedName === "string" ? p.boxedName : "",
      boxEntryCount: Number(p.boxEntryCount) || 0,
      boxedAt: Number(p.boxedAt) || 0,
      createdAt: Number(p.createdAt) || Date.now(),
      updatedAt: Number(p.updatedAt) || Date.now(),
    }));
  state.checklist = saved.checklist && typeof saved.checklist === "object" ? saved.checklist : {};

  const sf = saved.filters && typeof saved.filters === "object" ? saved.filters : {};
  state.filters = {
    ...DEFAULT_FILTERS,
    ...sf,
    q: typeof sf.q === "string" ? sf.q : "",
    category: typeof sf.category === "string" ? categoryKey(sf.category) || "all" : "all",
    level: ["beginner", "intermediate", "advanced"].includes(sf.level) ? sf.level : "all",
    track: ["build", "protocol"].includes(sf.track) ? sf.track : "all",
    tool: typeof sf.tool === "string" ? sf.tool : "all",
    template: Boolean(sf.template),
    sort: ["recommended", "updated", "name", "level"].includes(sf.sort) ? sf.sort : "recommended",
    tag: typeof sf.tag === "string" ? sf.tag : "",
  };
  state.loopAgentId = typeof saved.loopAgentId === "string" ? saved.loopAgentId : "";
  state.selectedPackId = state.packs.some((p) => p.id === saved.selectedPackId)
    ? saved.selectedPackId
    : state.packs[0]?.id || "";
  state.previewPackId = state.selectedPackId;
}

/* ── source ────────────────────────────────────────────────────────── */

async function loadSource() {
  state.sourceError = "";
  refreshChrome();
  try {
    const source = await createSource(api);
    const skills = await source.listSkills();
    state.source = source;
    state.skills = skills;
    state.sourceLoaded = true;
  } catch (error) {
    state.source = null;
    state.skills = [];
    state.sourceLoaded = true;
    state.sourceError = readError(error);
  }
  normalizeFilters();
  syncChromeInputs();
  refreshChrome();
  if (state.source) {
    setStatus(`${state.skills.length} skills from ${state.source.label}.`, "ok");
  } else {
    setStatus(`Could not load Midskills: ${state.sourceError}`, "bad");
  }
  renderLibrary();
}

function normalizeFilters() {
  const skills = state.skills;
  const cats = new Set(skills.map((s) => s.category).filter(Boolean));
  const tags = new Set(skills.flatMap((s) => s.tags || []));
  const tools = new Set(skills.flatMap((s) => s.tools || []));
  if (state.filters.category !== "all" && !cats.has(state.filters.category)) state.filters.category = "all";
  if (state.filters.level !== "all" && !LEVELS.some((l) => l.key === state.filters.level)) state.filters.level = "all";
  if (state.filters.tool !== "all" && !tools.has(state.filters.tool) && !FILTER_TOOLS.some((t) => t.key === state.filters.tool)) state.filters.tool = "all";
  if (state.filters.tag && !tags.has(state.filters.tag)) state.filters.tag = "";
  if (state.filters.track !== "all" && !["build", "protocol"].includes(state.filters.track)) state.filters.track = "all";
  if (!state.packs.some((p) => p.id === state.previewPackId)) {
    state.previewPackId = state.packs.some((p) => p.id === state.selectedPackId)
      ? state.selectedPackId
      : state.packs[0]?.id || "";
  }
}

function syncChromeInputs() {
  const q = state.filters.q || "";
  const search = $("#search");
  if (search && search.value !== q) search.value = q;
  const global = $("#global-search");
  if (global && global.value !== q) global.value = q;
}

function refreshChrome() {
  const versionText = $("#version-text");
  const versionPill = $("#version-pill");
  if (versionText) versionText.textContent = state.source?.version || "—";
  if (versionPill) {
    const ok = Boolean(state.source);
    versionPill.textContent = ok ? "Latest" : state.sourceLoaded ? "Offline" : "…";
    versionPill.classList.toggle("is-offline", !ok);
  }

  const sourcePill = $("#source-pill");
  const sourceText = $("#source-pill-text");
  if (sourcePill && sourceText) {
    const stateName = state.source ? "ok" : state.sourceLoaded ? "bad" : "warn";
    sourcePill.dataset.state = stateName;
    if (state.source) {
      sourceText.textContent = state.source.kind === "mcp" ? "MCP connected" : "GitHub live";
      sourcePill.title = state.source.label;
    } else {
      sourceText.textContent = state.sourceLoaded ? "Source offline" : "Connecting…";
      sourcePill.title = state.sourceError || "Connecting";
    }
  }

  const meta = $("#source-meta");
  if (meta) {
    if (state.source) meta.textContent = `${state.skills.length} skills · ${state.source.label}`;
    else if (state.sourceLoaded && state.sourceError) meta.textContent = state.sourceError;
    else meta.textContent = SOURCE_REPO.replace("https://github.com/", "");
  }
}

/* ── companions data ──────────────────────────────────────────────── */

async function loadAgents() {
  try {
    state.agents = (await api.agents.list()) || [];
    state.agentsError = "";
  } catch (error) {
    state.agents = [];
    state.agentsError = readError(error);
  }
  renderCompanions();
}

/* ── library filters & rendering ──────────────────────────────────── */

function visibleSkills() {
  const f = state.filters;
  const q = f.q.trim().toLowerCase();
  const list = state.skills.filter((s) => {
    if (f.category !== "all" && s.category !== f.category) return false;
    if (f.level !== "all" && (s.difficulty || "").toLowerCase() !== f.level) return false;
    if (f.track !== "all" && s.track !== f.track) return false;
    if (f.tool !== "all" && !(s.tools || []).includes(f.tool)) return false;
    if (f.template && !s.templatePath) return false;
    if (f.tag && !(s.tags || []).includes(f.tag)) return false;
    if (!q) return true;
    const hay = [
      s.id, s.name, s.description, s.category, categoryLabel(s.category),
      s.difficulty, s.taskHint, ...(s.routerBullets || []), ...(s.tags || []),
    ].join(" ").toLowerCase();
    return hay.includes(q);
  });

  const freq = new Map(state.skills.map((s, i) => [s.id, i]));
  const sorters = {
    recommended: (a, b) => {
      const feat = Number(Boolean(b.featured)) - Number(Boolean(a.featured));
      if (feat) return feat;
      const ca = CATEGORY_ORDER.indexOf(a.category);
      const cb = CATEGORY_ORDER.indexOf(b.category);
      if (ca !== cb) return (ca < 0 ? 99 : ca) - (cb < 0 ? 99 : cb);
      return (freq.get(a.id) ?? 0) - (freq.get(b.id) ?? 0);
    },
    updated: (a, b) => (a.freshness?.ageDays ?? 99999) - (b.freshness?.ageDays ?? 99999),
    name: (a, b) => String(a.name).localeCompare(String(b.name)),
    level: (a, b) => (LEVEL_RANK[a.difficulty] ?? 9) - (LEVEL_RANK[b.difficulty] ?? 9) || String(a.name).localeCompare(String(b.name)),
  };
  return list.sort(sorters[f.sort] || sorters.recommended);
}

function applyFilter(patch, { rerender = true } = {}) {
  Object.assign(state.filters, patch);
  if (rerender) renderLibrary();
  scheduleSave();
}

function clearFilters() {
  const q = "";
  state.filters = { ...DEFAULT_FILTERS };
  syncChromeInputs();
  renderLibrary();
  scheduleSave();
}

function pillButton(label, active, onClick, extraClass = "", title = "") {
  const cls = ["pill", extraClass, active ? "active" : ""].filter(Boolean).join(" ");
  return el("button", {
    class: cls,
    type: "button",
    "aria-pressed": String(Boolean(active)),
    title: title || null,
    text: label,
    onclick: onClick,
  });
}

const LEVEL_CLASS = {
  beginner: "pill-beginner",
  intermediate: "pill-intermediate",
  advanced: "pill-advanced",
};

function renderCategoryPills() {
  const root = $("#category-pills");
  if (!root) return;
  const present = [...new Set(state.skills.map((s) => s.category).filter(Boolean))];
  const ordered = [
    ...CATEGORY_ORDER.filter((c) => present.includes(c)),
    ...present.filter((c) => !CATEGORY_ORDER.includes(c)).sort(),
  ];
  root.replaceChildren(
    pillButton("All", state.filters.category === "all", () => applyFilter({ category: "all" })),
    ...ordered.map((key) => pillButton(
      categoryLabel(key),
      state.filters.category === key,
      () => applyFilter({ category: state.filters.category === key ? "all" : key }),
    )),
  );
}

function renderLevelPills() {
  const root = $("#level-pills");
  if (!root) return;
  root.replaceChildren(
    pillButton("All levels", state.filters.level === "all", () => applyFilter({ level: "all" })),
    ...LEVELS.map((lvl) => pillButton(
      lvl.label,
      state.filters.level === lvl.key,
      () => applyFilter({ level: state.filters.level === lvl.key ? "all" : lvl.key }),
      LEVEL_CLASS[lvl.key],
    )),
  );
}

function renderToolChips() {
  const root = $("#tool-chips");
  if (!root || root.childElementCount) return;
  root.replaceChildren(...TOOLS.map((tool) => {
    const isFilterable = tool.key !== "1am-wallet";
    const chip = el(isFilterable ? "button" : "span", {
      class: "tool-chip",
      type: isFilterable ? "button" : null,
      title: tool.label,
    },
    el("img", { src: tool.logo, alt: "", width: "18", height: "18", loading: "lazy" }),
    el("span", { text: tool.label }));
    if (isFilterable) {
      chip.addEventListener("click", () => applyFilter({
        tool: state.filters.tool === tool.key ? "all" : tool.key,
      }));
    }
    return chip;
  }));
  updateToolChipStates();
}

function updateToolChipStates() {
  const root = $("#tool-chips");
  if (!root) return;
  [...root.children].forEach((chip, i) => {
    const tool = TOOLS[i];
    if (!tool || tool.key === "1am-wallet") return;
    const active = state.filters.tool === tool.key;
    chip.classList.toggle("active", active);
    chip.setAttribute("aria-pressed", String(active));
  });
}

function renderFilterControls() {
  const packSelect = $("#filter-pack");
  if (packSelect) {
    const id = fillPackSelect(packSelect, state.previewPackId);
    if (id) state.previewPackId = id;
  }

  const track = $("#filter-track");
  if (track) track.value = state.filters.track;

  const toolSelect = $("#filter-tool");
  if (toolSelect) {
    if (!toolSelect.options.length) {
      toolSelect.append(
        el("option", { value: "all", text: "Any tool" }),
        ...FILTER_TOOLS.map((t) => el("option", { value: t.key, text: t.label })),
      );
    }
    toolSelect.value = state.filters.tool;
  }

  const template = $("#filter-template");
  if (template) {
    const on = Boolean(state.filters.template);
    template.classList.toggle("active", on);
    template.setAttribute("aria-pressed", String(on));
  }

  const sort = $("#filter-sort");
  if (sort) sort.value = state.filters.sort;
}

function renderTagCloud() {
  const root = $("#tag-cloud");
  if (!root) return;
  const counts = new Map();
  for (const s of state.skills) {
    for (const tag of s.tags || []) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  const all = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const LIMIT = 9;
  let shown = all.slice(0, LIMIT);
  if (state.filters.tag && !shown.some(([t]) => t === state.filters.tag)) {
    const extra = all.find(([t]) => t === state.filters.tag);
    if (extra) shown = [...shown.slice(0, LIMIT - 1), extra];
  }
  if (!all.length) {
    root.replaceChildren();
    root.hidden = true;
    return;
  }
  root.hidden = false;
  const nodes = shown.map(([tag, count]) => {
    const active = state.filters.tag === tag;
    return el("button", {
      class: `tag-chip${active ? " active" : ""}`,
      type: "button",
      "aria-pressed": String(active),
      title: `${count} skill${count === 1 ? "" : "s"} tagged ${tag}`,
      text: tag,
      onclick: () => applyFilter({ tag: active ? "" : tag }),
    });
  });
  if (all.length > shown.length) {
    nodes.push(el("button", {
      class: "tag-chip tag-more",
      type: "button",
      text: `+${all.length - shown.length} more`,
      onclick: () => openTagsModal(all),
    }));
  }
  root.replaceChildren(...nodes);
}

function renderActiveFilters() {
  const root = $("#active-filters");
  if (!root) return;
  const f = state.filters;
  const chips = [];
  const add = (label, onClear) => chips.push(el("span", { class: "filter-chip" },
    el("span", { text: label }),
    el("button", { type: "button", class: "filter-chip-x", "aria-label": `Remove filter: ${label}`, onclick: onClear }, icon("x", 12)),
  ));
  if (f.q.trim()) add(`Search: “${f.q.trim()}”`, () => { state.filters.q = ""; syncChromeInputs(); renderLibrary(); scheduleSave(); });
  if (f.category !== "all") add(categoryLabel(f.category), () => applyFilter({ category: "all" }));
  if (f.level !== "all") add(LEVELS.find((l) => l.key === f.level)?.label || f.level, () => applyFilter({ level: "all" }));
  if (f.track !== "all") add(`Track: ${f.track}`, () => applyFilter({ track: "all" }));
  if (f.tool !== "all") add(TOOLS.find((t) => t.key === f.tool)?.label || f.tool, () => applyFilter({ tool: "all" }));
  if (f.template) add("Has template", () => applyFilter({ template: false }));
  if (f.tag) add(`#${f.tag}`, () => applyFilter({ tag: "" }));
  root.hidden = chips.length === 0;
  if (!chips.length) { root.replaceChildren(); return; }
  root.replaceChildren(
    el("span", { class: "active-filters-label", text: "Active" }),
    ...chips,
    el("button", { class: "text-link", type: "button", text: "Clear all", onclick: clearFilters }),
  );
}

/* ── journey / learning paths ─────────────────────────────────────── */

function pathIcon(path) {
  const id = String(path.id || "").toLowerCase();
  if (id.includes("defi")) return "layers";
  if (id.includes("node")) return "shield";
  if (id.includes("first")) return "rocket";
  return "route";
}

function pathSummary(path) {
  const metas = path.steps.map((st) => state.skills.find((s) => s.id === st.skillId));
  const summaries = path.steps
    .map((st, i) => st.summary || metas[i]?.taskHint || metas[i]?.name || st.skillId)
    .filter(Boolean);
  return summaries.slice(0, 2).join(" · ");
}

function pathLoadedCount(path, pack = addTargetPack()) {
  if (!pack) return 0;
  return path.steps.filter((step) => pack.skillIds.includes(step.skillId)).length;
}

function renderJourney() {
  const section = $("#journey-section");
  const grid = $("#journey-grid");
  if (!section || !grid) return;
  const paths = state.source?.learningPaths || [];
  if (!paths.length) {
    section.hidden = true;
    grid.replaceChildren();
    return;
  }
  section.hidden = false;
  const pack = addTargetPack();
  grid.replaceChildren(...paths.slice(0, 3).map((path) => {
    const total = path.steps.length;
    const loaded = pathLoadedCount(path, pack);
    const complete = total > 0 && loaded >= total;
    return el("button", {
      class: `journey-card surface surface-hover${complete ? " is-complete" : ""}`,
      type: "button",
      onclick: () => openPathModal(path),
    },
      el("div", { class: "journey-head" },
        el("span", { class: "journey-icon" }, icon(pathIcon(path), 18)),
        el("div", { class: "journey-head-copy" },
          el("h3", { class: "journey-title", text: path.title }),
          el("span", { class: "journey-target", text: pack ? `Pack: ${pack.name}` : "No pack yet" }),
        ),
      ),
      el("p", { class: "journey-summary", text: pathSummary(path) }),
      el("div", { class: "journey-progress", "aria-hidden": "true" },
        el("i", { style: `width:${total ? Math.round((loaded / total) * 100) : 0}%` }),
      ),
      el("div", { class: "journey-foot" },
        el("span", { class: "journey-count", text: `${total} SKILLS` }),
        el("span", { class: `journey-load${complete ? " done" : ""}`, text: complete ? "All in pack ✓" : loaded ? `${loaded}/${total} added` : "Tap to add" }),
      ),
    );
  }));
}

function pathSkills(path) {
  return path.steps.map((st) => state.skills.find((s) => s.id === st.skillId)).filter(Boolean);
}

async function addPathToPack(path) {
  if (!state.skills.length) return;
  let pack = addTargetPack();
  if (!pack) {
    pack = makePack();
    state.packs.push(pack);
    state.selectedPackId = pack.id;
    state.previewPackId = pack.id;
  }
  let added = 0;
  for (const step of path.steps) {
    if (!state.skills.some((s) => s.id === step.skillId)) continue;
    if (!pack.skillIds.includes(step.skillId)) {
      pack.skillIds.push(step.skillId);
      added += 1;
    }
  }
  pack.updatedAt = Date.now();
  clearPackBox(pack);
  if (state.loopPrompt?.packId === pack.id) state.loopPrompt = null;
  if (state.loopSeed?.packId === pack.id) state.loopSeed = null;
  await saveSettings();
  await ensurePackContent(pack);
  renderPacks();
  renderLibrary();
  if (state.selectedSkillId) renderDetail();
  closeModal();
  if (added) celebrate({ count: 18 });
  toast(added ? `Added ${added} skill${added === 1 ? "" : "s"} from “${path.title}” to ${pack.name}` : `All skills in “${path.title}” are already in ${pack.name}`);
}

function pathStepList(path) {
  const pack = addTargetPack();
  return el("ol", { class: "path-steps" }, ...path.steps.map((step, idx) => {
    const meta = state.skills.find((s) => s.id === step.skillId);
    const loaded = Boolean(pack && pack.skillIds.includes(step.skillId));
    return el("li", { class: `path-step${loaded ? " is-loaded" : ""}` },
      el("div", { class: "path-step-main" },
        el("div", { class: "path-step-label" },
          el("span", { class: `path-step-dot${loaded ? " done" : ""}`, text: loaded ? "✓" : String(idx + 1) }),
          el("span", { class: "path-step-name", text: meta?.name || step.skillId }),
        ),
        el("div", { class: "path-step-side" },
          el("span", { class: "path-step-id", text: step.skillId }),
          meta && el("button", {
            class: "btn btn-outline btn-sm path-step-open",
            type: "button",
            text: "Open",
            onclick: () => { closeModal(); selectSkill(step.skillId); },
          }),
        ),
      ),
      step.summary && el("p", { class: "path-step-sum", text: step.summary }),
    );
  }));
}

function openPathModal(path) {
  const skills = pathSkills(path);
  const pack = addTargetPack();
  const total = path.steps.length;
  const loaded = pathLoadedCount(path, pack);
  const complete = total > 0 && loaded >= total;
  openModal(el("div", { class: "modal-content" },
    el("p", { class: "eyebrow", text: "STARTER MISSION" }),
    el("h2", { id: "modal-title", class: "modal-title", text: path.title }),
    el("p", { class: "modal-sub", text: `${skills.length} curated skill${skills.length === 1 ? "" : "s"} — run them in order, or add the whole mission to ${pack ? `“${pack.name}”` : "a new pack"}.` }),
    el("div", { class: "mission-meter" },
      el("div", { class: "mission-meter-track" }, el("i", { style: `width:${total ? Math.round((loaded / total) * 100) : 0}%` })),
      el("span", { text: `${loaded}/${total} added` }),
    ),
    pathStepList(path),
    el("div", { class: "modal-actions" },
      el("button", {
        class: "btn btn-primary",
        type: "button",
        disabled: !state.skills.length || complete,
        onclick: () => addPathToPack(path),
      }, icon(complete ? "check" : "plus", 14), document.createTextNode(complete ? `All ${total} skills in pack` : `Add all ${total} skills to ${pack ? pack.name : "new pack"}`)),
      el("button", { class: "btn btn-outline", type: "button", text: "Close", onclick: closeModal }),
    ),
  ));
}

function openAllPathsModal() {
  const paths = state.source?.learningPaths || [];
  const pack = addTargetPack();
  openModal(el("div", { class: "modal-content" },
    el("p", { class: "eyebrow", text: "STARTER MISSIONS" }),
    el("h2", { id: "modal-title", class: "modal-title", text: "Pick a flight plan" }),
    el("p", { class: "modal-sub", text: "Curated skill sequences — contracts, wallets, node architecture and shipping a dApp. Add one to your active pack and customise from there." }),
    el("div", { class: "all-paths" }, ...paths.map((path) => {
      const total = path.steps.length;
      const loaded = pathLoadedCount(path, pack);
      const complete = total > 0 && loaded >= total;
      return el("div", { class: `path-card surface${complete ? " is-complete" : ""}` },
        el("div", { class: "journey-head" },
          el("span", { class: "journey-icon" }, icon(pathIcon(path), 18)),
          el("div", { class: "journey-head-copy" },
            el("h3", { class: "journey-title", text: path.title }),
            el("span", { class: "journey-target", text: complete ? "All in pack ✓" : loaded ? `${loaded}/${total} added` : `${total} skills` }),
          ),
        ),
        el("p", { class: "journey-summary", text: pathSummary(path) }),
        el("div", { class: "modal-actions" },
          el("button", { class: "btn btn-outline btn-sm", type: "button", text: "View steps", onclick: () => openPathModal(path) }),
          el("button", { class: "btn btn-primary btn-sm", type: "button", text: complete ? "All in pack" : `Add ${total} skills`, disabled: !state.skills.length || complete, onclick: () => addPathToPack(path) }),
        ),
      );
    })),
  ));
}

function openTagsModal(allTags) {
  openModal(el("div", { class: "modal-content" },
    el("p", { class: "eyebrow", text: "TAGS" }),
    el("h2", { id: "modal-title", class: "modal-title", text: "Browse by tag" }),
    el("p", { class: "modal-sub", text: "Filter the library by the tools, concepts and tasks a skill covers." }),
    el("div", { class: "tag-modal-cloud" }, ...allTags.map(([tag, count]) =>
      el("button", {
        class: `tag-chip${state.filters.tag === tag ? " active" : ""}`,
        type: "button",
        text: `${tag} · ${count}`,
        onclick: () => { closeModal(); applyFilter({ tag: state.filters.tag === tag ? "" : tag }); },
      }),
    )),
    el("div", { class: "modal-actions" },
      el("button", { class: "btn btn-outline", type: "button", text: "Close", onclick: closeModal }),
    ),
  ));
}

/* ── skill cards ──────────────────────────────────────────────────── */

function categoryIconName(category) {
  switch (category) {
    case "foundation": return "folder";
    case "wallet": return "wallet";
    case "sdk": return "code";
    case "domain": return "globe";
    case "full-template": return "layout";
    default: return "book";
  }
}

function badgeNodes(skill) {
  const nodes = [];
  const f = skill.freshness;
  if (f && typeof f === "object") {
    const age = Number.isFinite(f.ageDays) ? f.ageDays : null;
    const label = age === null
      ? "Updated recently"
      : `Updated ${age} day${age === 1 ? "" : "s"} ago`;
    const aging = String(f.status || "").toLowerCase() === "aging";
    nodes.push(el("span", { class: `badge badge-fresh${aging ? " is-aging" : ""}`, title: f.date ? `Last changed ${f.date.slice(0, 10)}` : null },
      el("span", { class: "fresh-dot", "aria-hidden": "true" }),
      document.createTextNode(label),
    ));
  }
  if (skill.category) nodes.push(el("span", { class: "badge badge-cat", text: categoryLabel(skill.category) }));
  const diff = String(skill.difficulty || "").toLowerCase();
  if (diff) nodes.push(el("span", { class: `badge badge-level badge-${diff}`, text: diff.charAt(0).toUpperCase() + diff.slice(1) }));
  if (f && typeof f === "object") {
    nodes.push(el("span", { class: "badge badge-reviewed" }, icon("shield", 11), document.createTextNode("Reviewed")));
  }
  if (skill.version) nodes.push(el("span", { class: "badge badge-version", text: skill.version.startsWith("v") ? skill.version : `v${skill.version}` }));
  return nodes;
}

function promptForSkill(skill) {
  const task = skill.taskHint || skill.description || skill.name;
  return `${task}. Use the "${skill.name}" skill from Midskills (${skill.id}) and follow its SKILL.md.`;
}

function promptVariants(skill) {
  const task = skill.taskHint || skill.description || skill.name;
  const desc = skill.description || task;
  const bullet = (skill.routerBullets && skill.routerBullets[0]) || desc;
  return [
    promptForSkill(skill),
    `I'm working on "${skill.name}". ${task}. Use the Midskills skill "${skill.id}" and its router guidance before writing code.`,
    `Read the Midskills skill "${skill.id}" (${skill.name}), then help me with this task: ${task}. Focus on: ${bullet}`,
  ];
}

function packHasSkill(packId, skillId) {
  const pack = state.packs.find((p) => p.id === packId);
  return Boolean(pack && pack.skillIds.includes(skillId));
}

function renderCard(skill) {
  const inPack = packHasSkill(state.previewPackId, skill.id);
  const tags = skill.tags || [];
  const shown = tags.slice(0, 3);
  const extra = tags.length - shown.length;
  const bullets = (skill.routerBullets || []).slice(0, 2);
  const titleId = `skill-title-${skill.id}`;

  const head = el("div", { class: "card-head" },
    el("span", { class: "card-icon" }, icon(categoryIconName(skill.category), 18)),
    el("div", { class: "card-title-wrap" },
      el("button", {
        class: "card-title-btn",
        type: "button",
        id: titleId,
        title: `Open ${skill.name}`,
        onclick: () => selectSkill(skill.id),
      }, el("h3", { class: "card-title", text: skill.name })),
      el("p", { class: "card-slug", text: `${skill.id}/` }),
    ),
  );

  const body = el("div", { class: "card-body" },
    head,
    el("div", { class: "badge-row" }, ...badgeNodes(skill)),
    skill.taskHint && el("div", { class: "best-for" },
      el("span", { class: "best-for-lead", text: "Best for" }),
      document.createTextNode(` · ${skill.taskHint}`),
    ),
    bullets.length
      ? el("ul", { class: "card-bullets" }, ...bullets.map((b) => el("li", { text: b })))
      : (skill.description && el("p", { class: "card-desc", text: skill.description })),
    tags.length > 0 && el("div", { class: "card-tags" },
      ...shown.map((tag) => el("button", {
        class: `tag-chip${state.filters.tag === tag ? " active" : ""}`,
        type: "button",
        title: `Filter by ${tag}`,
        text: tag,
        onclick: () => applyFilter({ tag: state.filters.tag === tag ? "" : tag }),
      })),
      extra > 0 && el("span", { class: "tag-chip tag-count", title: tags.slice(3).join(", "), text: `+${extra}` }),
    ),
  );

  const footer = el("div", { class: "card-footer" },
    el("div", { class: "card-actions" },
      el("button", {
        class: "btn btn-primary btn-use",
        type: "button",
        onclick: () => selectSkill(skill.id),
        "aria-describedby": titleId,
      }, document.createTextNode("Open skill"), icon("arrowRight", 13)),
      el("button", {
        class: `btn btn-outline btn-add${inPack ? " is-added" : ""}`,
        type: "button",
        title: inPack ? `Already in ${addTargetPack()?.name || "pack"}` : `Add to ${addTargetPack()?.name || "a new pack"}`,
        onclick: () => addSkillToPack(skill.id),
      }, icon(inPack ? "check" : "plus", 13), document.createTextNode(inPack ? "In pack" : "Add to pack")),
      el("button", {
        class: "btn btn-outline btn-prompt",
        type: "button",
        title: "Copy an example prompt for your AI agent",
        onclick: () => copyText(promptForSkill(skill), "Prompt"),
      }, icon("message", 13), document.createTextNode("Prompt")),
    ),
    el("div", { class: "card-links" },
      el("button", {
        class: "card-link-btn",
        type: "button",
        title: `Download ${skill.id}.zip`,
        onclick: () => downloadSkillZip(skill.id),
      }, icon("download", 14), document.createTextNode("ZIP")),
      el("button", {
        class: "card-link-btn",
        type: "button",
        title: `Download ${skill.id} SKILL.md`,
        onclick: () => downloadSkillMd(skill.id),
      }, icon("copy", 14), document.createTextNode("SKILL.md")),
    ),
  );

  return el("article", { class: `skill-card surface surface-hover${inPack ? " is-loaded" : ""}`, "aria-labelledby": titleId }, body, footer);
}

function renderSkillsGrid(skills) {
  const grid = $("#skills-grid");
  const empty = $("#skills-empty");
  if (!grid || !empty) return;
  if (!state.source) {
    grid.replaceChildren();
    empty.hidden = false;
    empty.replaceChildren(
      el("p", { class: "empty-title", text: state.sourceLoaded ? "No source connected" : "Connecting to the Midskills registry…" }),
      el("p", { class: "empty-sub", text: state.sourceLoaded
        ? (state.sourceError || "Connect the Midskills MCP server or check the network.")
        : "Loading the live skills registry." }),
      state.sourceLoaded && el("button", { class: "btn btn-outline", type: "button", text: "Retry", onclick: refreshAll }),
    );
    return;
  }
  if (!skills.length) {
    grid.replaceChildren();
    empty.hidden = false;
    empty.replaceChildren(
      el("p", { class: "empty-title", text: "No skills match these filters" }),
      el("p", { class: "empty-sub", text: "Try a broader search or clear one of the active filters." }),
      el("button", { class: "btn btn-primary", type: "button", text: "Clear filters", onclick: clearFilters }),
    );
    return;
  }
  empty.hidden = true;
  grid.replaceChildren(...skills.map(renderCard));
}

function renderLibrary() {
  if (!state.skills.length && state.sourceLoaded) normalizeFilters();
  renderToolChips();
  updateToolChipStates();
  renderCategoryPills();
  renderLevelPills();
  renderFilterControls();
  renderTagCloud();
  renderActiveFilters();
  renderJourney();
  const skills = visibleSkills();
  const count = $("#skill-count");
  if (count) count.textContent = `${skills.length} skill${skills.length === 1 ? "" : "s"}`;
  renderSkillsGrid(skills);
  renderPackSelects();
  syncChromeInputs();
  renderCommandDeck();
}

/* ── modal ────────────────────────────────────────────────────────── */

function openModal(content) {
  const modal = $("#modal");
  const body = $("#modal-body");
  if (!modal || !body) return;
  body.replaceChildren(content);
  modal.hidden = false;
  modal.scrollTop = 0;
  document.body.classList.add("modal-open");
  setTimeout(() => $("#modal-close")?.focus(), 0);
}

function closeModal() {
  const modal = $("#modal");
  if (!modal) return;
  modal.hidden = true;
  document.body.classList.remove("modal-open");
  const body = $("#modal-body");
  if (body) body.replaceChildren();
}

function openHowModal() {
  const step = (n, title, body) => el("div", { class: "how-step" },
    el("span", { class: "how-num", text: String(n) }),
    el("div", {}, el("h3", { class: "how-title", text: title }), el("p", { class: "how-body", text: body })),
  );
  openModal(el("div", { class: "modal-content" },
    el("p", { class: "eyebrow", text: "HOW IT WORKS" }),
    el("h2", { id: "modal-title", class: "modal-title", text: "Pack → Box → Companion" }),
    el("p", { class: "modal-sub", text: "Create a pack and add skills here. One click writes a real Box in Vault, then you pick its companion." }),
    el("div", { class: "how-steps" },
      step(1, "Create a pack", "Open Packs → Create Pack, then hit “Add to pack” on any skill card — or add a whole Starter Mission in one click. One pack maps to one Box."),
      step(2, "Move pack into Box", "Open the pack and hit “Move pack into Box”. A new Box is created automatically in Mosaic Vault with the pack's index and every skill as entries — nothing to copy."),
      step(3, "Delegate in Vault", "Click “Delegate in Vault” on the confirmation card — it opens your new Box straight on its Agent Access tab. Enable the companion you want; only you grant access."),
    ),
    el("p", { class: "hint", text: "Different packs become different Boxes, so you can delegate each Box to a different companion. A skill can be reused in as many packs as you like." }),
    el("div", { class: "modal-actions" },
      el("button", { class: "btn btn-primary", type: "button", text: "Got it", onclick: closeModal }),
      el("button", {
        class: "btn btn-outline",
        type: "button",
        text: "Open Packs",
        onclick: () => { closeModal(); switchView("packs"); },
      }),
    ),
  ));
}

/* ── lightweight markdown renderer for SKILL.md ───────────────────── */

function renderInlineMd(text) {
  const parts = String(text ?? "").split(/(`[^`\n]*`)/g);
  return parts.map((part) => {
    if (part.length >= 2 && part.startsWith("`") && part.endsWith("`")) {
      return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
    }
    let s = escapeHtml(part);
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^\w*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)"'<>]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return s;
  }).join("");
}

function splitTableRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((c) => c.trim());
}

function isTableDivider(line) {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line || "");
}

function renderMarkdown(raw) {
  let md = String(raw ?? "");
  md = md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;

  const listRe = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/;
  const headingRe = /^(#{1,6})\s+(.*)$/;
  const hrRe = /^\s*([-*_])\1{2,}\s*$/;
  const fenceRe = /^\s*```\s*([\w.+-]*)\s*$/;
  const isBlockStart = (idx) => {
    const line = lines[idx] ?? "";
    if (fenceRe.test(line) || headingRe.test(line) || hrRe.test(line)) return true;
    if (/^\s*>\s?/.test(line)) return true;
    if (listRe.test(line)) return true;
    if (line.includes("|") && isTableDivider(lines[idx + 1])) return true;
    return false;
  };

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }

    const fence = line.match(fenceRe);
    if (fence) {
      const lang = fence[1] || "code";
      const code = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) { code.push(lines[i]); i += 1; }
      if (i < lines.length) i += 1;
      out.push(`<div class="code-block"><div class="code-head"><span>${escapeHtml(lang)}</span><button type="button" class="code-copy" data-copy-code>Copy</button></div><pre><code>${escapeHtml(code.join("\n"))}</code></pre></div>`);
      continue;
    }

    const heading = line.match(headingRe);
    if (heading) {
      const lvl = Math.min(5, heading[1].length + 1);
      out.push(`<h${lvl}>${renderInlineMd(heading[2].replace(/\s*#+\s*$/, ""))}</h${lvl}>`);
      i += 1;
      continue;
    }

    if (hrRe.test(line)) { out.push("<hr />"); i += 1; continue; }

    if (line.includes("|") && isTableDivider(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      out.push(`<div class="table-wrap"><table><thead><tr>${headers.map((h) => `<th>${renderInlineMd(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${headers.map((_, idx) => `<td>${renderInlineMd(r[idx] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quote = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote>${renderMarkdown(quote.join("\n"))}</blockquote>`);
      continue;
    }

    if (listRe.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(listRe);
        if (!m) break;
        items.push(`<li>${renderInlineMd(m[1])}</li>`);
        i += 1;
      }
      out.push(ordered ? `<ol>${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`);
      continue;
    }

    const para = [line.trim()];
    i += 1;
    while (i < lines.length && lines[i].trim() && !isBlockStart(i)) {
      para.push(lines[i].trim());
      i += 1;
    }
    out.push(`<p>${renderInlineMd(para.join(" "))}</p>`);
  }
  return out.join("\n");
}

/* ── downloads: ZIP (store-only) and SKILL.md ─────────────────────── */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeZip(files) {
  const enc = new TextEncoder();
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() / 2) & 31);
  const dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);

  for (const file of files) {
    const name = enc.encode(file.name);
    const data = typeof file.data === "string" ? enc.encode(file.data) : file.data;
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    localChunks.push(new Uint8Array(local.buffer), name, data);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0, true);
    central.setUint16(10, 0, true);
    central.setUint16(12, dosTime, true);
    central.setUint16(14, dosDate, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, data.length, true);
    central.setUint16(28, name.length, true);
    central.setUint16(30, 0, true);
    central.setUint16(32, 0, true);
    central.setUint16(34, 0, true);
    central.setUint16(36, 0, true);
    central.setUint32(38, 0, true);
    central.setUint32(42, offset, true);
    centralChunks.push(new Uint8Array(central.buffer), name);

    offset += 30 + name.length + data.length;
  }

  let centralSize = 0;
  for (const part of centralChunks) centralSize += part.length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(4, 0, true);
  end.setUint16(6, 0, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  end.setUint16(20, 0, true);

  return new Blob([...localChunks, ...centralChunks, new Uint8Array(end.buffer)], { type: "application/zip" });
}

function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function downloadText(filename, text, mime = "application/json") {
  downloadBlob(filename, new Blob([text], { type: mime }));
}

async function ensureSkillContent(id) {
  if (state.contentCache.has(id)) return state.contentCache.get(id);
  if (!state.source) throw new Error("Connect a Midskills source first.");
  const skill = await state.source.getSkill(id);
  state.contentCache.set(id, skill.content);
  delete state.contentErrors[id];
  return skill.content;
}

async function downloadSkillMd(id) {
  try {
    const content = await ensureSkillContent(id);
    downloadBlob(`${id}-SKILL.md`, new Blob([content], { type: "text/markdown;charset=utf-8" }));
    toast(`Downloaded ${id}-SKILL.md`);
  } catch (error) {
    toast(readError(error), true);
  }
}

async function downloadSkillZip(id) {
  try {
    const content = await ensureSkillContent(id);
    const meta = state.skills.find((s) => s.id === id) || { id };
    const files = [
      { name: `${id}/SKILL.md`, data: content },
      {
        name: `${id}/skill.json`,
        data: JSON.stringify({
          id,
          name: meta.name || id,
          description: meta.description || "",
          category: meta.category || "",
          difficulty: meta.difficulty || "",
          version: meta.version || "",
          author: meta.author || "",
          source: SOURCE_REPO,
        }, null, 2),
      },
    ];
    downloadBlob(`${id}.zip`, makeZip(files));
    toast(`Downloaded ${id}.zip`);
  } catch (error) {
    toast(readError(error), true);
  }
}

/* ── add to pack ──────────────────────────────────────────────────── */

function skillName(id) {
  return state.skills.find((s) => s.id === id)?.name || id;
}

function addTargetPack() {
  return state.packs.find((p) => p.id === state.previewPackId)
    || state.packs.find((p) => p.id === state.selectedPackId)
    || state.packs[0]
    || null;
}

function fillPackSelect(select, selectedId, { allowNew = true } = {}) {
  if (!select) return "";
  select.replaceChildren();
  if (!state.packs.length) {
    select.append(el("option", { value: "", text: "New pack…" }));
    select.value = "";
    return "";
  }
  for (const pack of state.packs) {
    select.append(el("option", {
      value: pack.id,
      text: `${pack.name} · ${pack.skillIds.length}`,
    }));
  }
  if (allowNew) select.append(el("option", { value: "__new__", text: "+ New pack…" }));
  const id = state.packs.some((p) => p.id === selectedId) ? selectedId : state.packs[0].id;
  select.value = id;
  return id;
}

function renderPackSelectInto(select, selectedId) {
  const id = fillPackSelect(select, selectedId);
  if (id) state.previewPackId = id;
  return id;
}

function renderPackSelects() {
  const filterSelect = $("#filter-pack");
  if (filterSelect) fillPackSelect(filterSelect, state.previewPackId);
  const detailSelect = $("#detail-pack");
  if (detailSelect) fillPackSelect(detailSelect, state.previewPackId);
}

function selectAddPack(value) {
  if (value === "__new__") {
    newPack();
    return;
  }
  if (value && state.packs.some((p) => p.id === value)) {
    state.previewPackId = value;
    state.selectedPackId = value;
    scheduleSave();
  }
  renderLibrary();
  if (state.selectedSkillId && !$("#skill-detail")?.hidden) renderDetail();
}

async function addSkillToPack(id, packId = "") {
  let pack = state.packs.find((p) => p.id === (packId || state.previewPackId)) || addTargetPack();
  let created = false;
  if (!pack) {
    pack = makePack();
    state.packs.push(pack);
    created = true;
  }
  state.previewPackId = pack.id;
  state.selectedPackId = pack.id;
  if (pack.skillIds.includes(id)) {
    toast(`${skillName(id)} is already in ${pack.name}`);
    renderPackSelects();
    if (state.selectedSkillId) renderDetail();
    return;
  }
  pack.skillIds.push(id);
  pack.updatedAt = Date.now();
  clearPackBox(pack);
  if (state.loopPrompt?.packId === pack.id) state.loopPrompt = null;
  if (state.loopSeed?.packId === pack.id) state.loopSeed = null;
  await saveSettings();
  await ensurePackContent(pack);
  renderPacks();
  renderLibrary();
  if (state.selectedSkillId && !$("#skill-detail")?.hidden) renderDetail();
  toast(created ? `Created ${pack.name} and added ${skillName(id)}` : `Added ${skillName(id)} to ${pack.name}`);
}

/* ── skill detail view ────────────────────────────────────────────── */

function findPathForSkill(id) {
  const paths = state.source?.learningPaths || [];
  for (const path of paths) {
    const idx = path.steps.findIndex((st) => st.skillId === id);
    if (idx >= 0) return { path, idx };
  }
  return null;
}

function showDetail(on) {
  const browse = $("#library-browse");
  const detail = $("#skill-detail");
  if (browse) browse.hidden = Boolean(on);
  if (detail) detail.hidden = !on;
}

async function selectSkill(id) {
  state.view = "library";
  const detail = $("#skill-detail");
  if (detail?.hidden) state.browseScroll = window.scrollY || 0;
  state.selectedSkillId = id;
  state.detailPromptIdx = 0;
  const meta = state.skills.find((s) => s.id === id);
  const cached = state.contentCache.get(id);
  if (cached !== undefined) {
    state.preview = { id, name: meta?.name || id, meta, content: cached, loading: false };
    showDetail(true);
    renderDetail();
    window.scrollTo(0, 0);
    return;
  }
  state.preview = { id, name: meta?.name || id, meta, loading: true };
  showDetail(true);
  renderDetail();
  window.scrollTo(0, 0);
  try {
    const content = await ensureSkillContent(id);
    if (state.selectedSkillId !== id) return;
    state.preview = { id, name: meta?.name || id, meta, content, loading: false };
  } catch (error) {
    if (state.selectedSkillId !== id) return;
    state.preview = { id, name: meta?.name || id, meta, error: readError(error), loading: false };
  }
  renderDetail();
}

function closeDetail() {
  state.selectedSkillId = "";
  state.preview = null;
  showDetail(false);
  renderLibrary();
  requestAnimationFrame(() => window.scrollTo(0, state.browseScroll || 0));
}

function detailInstallPanel() {
  return el("section", { class: "install-panel surface", "aria-label": "Use with your AI agent" },
    el("span", { class: "install-icon" }, icon("terminal", 20)),
    el("div", { class: "install-copy" },
      el("h2", { class: "install-title", text: "Use with your AI agent" }),
      el("ul", { class: "install-steps" },
        el("li", {}, el("b", { text: "Add" }), document.createTextNode(" — put this skill into a pack")),
        el("li", {}, el("b", { text: "Inspect" }), document.createTextNode(" — preview SKILL.md, copy a suggested prompt, or download SKILL.md / ZIP")),
        el("li", {}, el("b", { text: "Delegate" }), document.createTextNode(" — move the pack into a Vault Box from Packs, then grant it in Mosaic → Vault → Agent Access")),
      ),
    ),
  );
}

function renderDetail() {
  const root = $("#skill-detail");
  if (!root) return;
  const p = state.preview;
  if (!p) { root.replaceChildren(); return; }

  const meta = state.skills.find((s) => s.id === p.id) || p.meta || { id: p.id, name: p.name };
  const back = el("div", { class: "detail-top" },
    el("button", { class: "back-link", type: "button", onclick: closeDetail },
      icon("arrowLeft", 14), document.createTextNode("Back to Browse")),
  );

  if (p.loading) {
    root.replaceChildren(el("div", { class: "detail-inner" },
      back,
      detailInstallPanel(),
      el("div", { class: "detail-grid" },
        el("article", { class: "detail-main" },
          el("h1", { class: "detail-title", text: meta.name || p.id }),
          el("div", { class: "badge-row" }, ...badgeNodes(meta)),
          el("div", { class: "detail-loading surface" }, el("span", { class: "spinner", "aria-hidden": "true" }), el("span", { text: "Loading SKILL.md…" })),
        ),
        el("aside", { class: "detail-side" }),
      ),
    ));
    return;
  }

  if (p.error) {
    root.replaceChildren(el("div", { class: "detail-inner" },
      back,
      detailInstallPanel(),
      el("div", { class: "detail-error surface" },
        el("p", { class: "empty-title", text: `Could not load ${meta.name || p.id}` }),
        el("p", { class: "empty-sub", text: p.error }),
        el("button", { class: "btn btn-primary", type: "button", text: "Retry", onclick: () => selectSkill(p.id) }),
      ),
    ));
    return;
  }

  const content = p.content || "";
  const taskHint = meta.taskHint || meta.description || "";
  const bullets = (meta.routerBullets && meta.routerBullets.length)
    ? meta.routerBullets
    : [meta.description].filter(Boolean);
  const prompts = promptVariants(meta);
  const promptIdx = Math.min(Math.max(0, state.detailPromptIdx || 0), prompts.length - 1);
  const pathHit = findPathForSkill(meta.id);
  const selectedPack = state.packs.find((pk) => pk.id === state.previewPackId)
    || state.packs.find((pk) => pk.id === state.selectedPackId)
    || state.packs[0]
    || null;
  const inPack = Boolean(selectedPack && selectedPack.skillIds.includes(meta.id));

  const pathCard = pathHit ? (() => {
    const { path, idx } = pathHit;
    const nextStep = path.steps[idx + 1];
    const nextMeta = nextStep ? state.skills.find((s) => s.id === nextStep.skillId) : null;
    return el("div", { class: "detail-path surface" },
      el("p", { class: "eyebrow", text: "LEARNING PATH" }),
      el("p", { class: "detail-path-line" },
        "Part of ", el("b", { text: path.title }), ` · Step ${idx + 1} of ${path.steps.length}`),
      nextStep && el("button", {
        class: "pill active next-pill",
        type: "button",
        onclick: () => selectSkill(nextStep.skillId),
      }, document.createTextNode(`Next: ${nextMeta?.name || nextStep.skillId}`), icon("arrowRight", 13)),
    );
  })() : null;

  const promptBox = el("div", { class: "prompt-box" },
    el("span", { class: "prompt-avatar" }, icon("users", 14)),
    el("p", { class: "prompt-text", text: prompts[promptIdx] }),
    el("button", {
      class: "icon-btn prompt-copy",
      type: "button",
      title: "Copy prompt",
      "aria-label": "Copy prompt",
      onclick: () => copyText(prompts[promptIdx], "Prompt"),
    }, icon("copy", 15)),
  );

  const previewPanel = el("section", { class: "agent-panel surface" },
    el("div", { class: "agent-panel-head" },
      el("span", { class: "agent-panel-title" }, icon("terminal", 15), document.createTextNode("Preview in agent")),
      el("span", { class: "agent-panel-sub", text: "Suggested prompts" }),
    ),
    el("div", { class: "prompt-tabs", role: "tablist", "aria-label": "Suggested prompts" },
      ...prompts.map((_, i) => el("button", {
        class: `prompt-tab${i === promptIdx ? " active" : ""}`,
        type: "button",
        role: "tab",
        "aria-selected": String(i === promptIdx),
        text: `Prompt ${i + 1}`,
        onclick: () => { state.detailPromptIdx = i; renderDetail(); },
      })),
    ),
    promptBox,
    el("div", { class: "prompt-actions" },
      el("button", {
        class: "btn btn-outline btn-sm",
        type: "button",
        onclick: () => copyText(prompts[promptIdx], "Prompt"),
      }, icon("copy", 13), document.createTextNode("Copy prompt")),
    ),
  );

  const docHead = el("div", { class: "skill-doc-head" },
    el("span", { class: "skill-doc-label" }, icon("book", 15), document.createTextNode("SKILL.md")),
    el("span", { class: "skill-doc-meta", text: `${fmt(content.length)} chars` }),
    el("button", {
      class: "btn btn-outline btn-sm",
      type: "button",
      onclick: () => copyText(content, "SKILL.md"),
    }, icon("copy", 13), document.createTextNode("Copy")),
  );
  const prose = el("div", { class: "prose" });
  prose.innerHTML = renderMarkdown(content);
  prose.querySelectorAll("[data-copy-code]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pre = btn.closest(".code-block")?.querySelector("pre");
      if (pre) copyText(pre.textContent || "", "Code");
    });
  });
  const docPanel = el("section", { class: "skill-doc surface", "aria-label": "SKILL.md content" }, docHead, prose);

  const main = el("article", { class: "detail-main" },
    el("h1", { class: "detail-title", text: meta.name || p.id }),
    el("div", { class: "badge-row" }, ...badgeNodes(meta)),
    pathCard,
    taskHint && el("div", { class: "agent-pick" },
      document.createTextNode("Agent picks this when: "),
      el("span", { text: taskHint }),
    ),
    meta.description && el("p", { class: "detail-lead", text: meta.description }),
    el("section", { class: "good-for surface" },
      el("p", { class: "eyebrow", text: "GOOD FOR" }),
      el("ul", { class: "good-list" }, ...bullets.map((b) => el("li", { text: b }))),
    ),
    previewPanel,
    docPanel,
  );

  const packSelect = el("select", {
    class: "select-pill select-block",
    id: "detail-pack",
    "aria-label": "Pack to add this skill to",
    onchange: (e) => selectAddPack(e.target.value),
  });
  fillPackSelect(packSelect, state.previewPackId);
  if (selectedPack) packSelect.value = selectedPack.id;

  const startCard = el("div", { class: "side-card surface" },
    el("p", { class: "side-eyebrow", text: "START IN 2 STEPS" }),
    el("ol", { class: "side-steps" },
      el("li", {}, el("b", { text: "Install" }), " — add SKILL.md or download the ZIP"),
      el("li", {}, el("b", { text: "Prompt" }), " — paste the example into your agent"),
    ),
  );

  const packCard = el("div", { class: "side-card surface" },
    el("p", { class: "side-eyebrow", text: "ADD TO PACK" }),
    packSelect,
    el("button", {
      class: `btn btn-primary btn-block${inPack ? " is-added" : ""}`,
      type: "button",
      disabled: inPack,
      onclick: () => addSkillToPack(meta.id, packSelect.value === "__new__" ? "" : packSelect.value),
    }, icon(inPack ? "check" : "plus", 14), document.createTextNode(inPack ? `Already in ${selectedPack.name}` : "Add to pack")),
    el("p", { class: "hint", text: "Move a pack into a Vault Box with one click in the Packs tab. Creating the Box and granting Agent Access stay in Mosaic Vault." }),
  );

  const installCard = el("div", { class: "side-card surface" },
    el("p", { class: "side-eyebrow", text: "INSTALL THIS SKILL ONLY" }),
    el("div", { class: "code-row" },
      el("code", { class: "code-snippet", text: `${meta.id}/SKILL.md` }),
      el("button", {
        class: "icon-btn",
        type: "button",
        title: "Copy skill id",
        "aria-label": "Copy skill id",
        onclick: () => copyText(meta.id, "Skill id"),
      }, icon("copy", 14)),
    ),
    meta.templatePath && el("div", { class: "template-note" },
      el("span", { class: "side-eyebrow", text: "INCLUDES TEMPLATE" }),
      el("code", { class: "code-snippet", text: meta.templatePath }),
    ),
    el("div", { class: "side-links" },
      el("button", {
        class: "btn btn-outline btn-sm",
        type: "button",
        onclick: () => downloadSkillMd(meta.id),
      }, icon("copy", 13), document.createTextNode("SKILL.md")),
      el("button", {
        class: "btn btn-outline btn-sm",
        type: "button",
        onclick: () => downloadSkillZip(meta.id),
      }, icon("download", 13), document.createTextNode("ZIP")),
    ),
    meta.tools && meta.tools.length > 0 && el("div", { class: "side-tools" },
      el("p", { class: "side-eyebrow", text: "COMPATIBLE TOOLS" }),
      el("div", { class: "tool-mini-row" },
        ...meta.tools.map((key) => {
          const tool = TOOLS.find((t) => t.key === key);
          return tool ? el("span", { class: "tool-mini", title: tool.label },
            el("img", { src: tool.logo, alt: "", width: "15", height: "15" }),
            el("span", { text: tool.label })) : null;
        }),
      ),
    ),
  );

  const promptCard = el("div", { class: "side-card surface" },
    el("p", { class: "side-eyebrow", text: "EXAMPLE AGENT PROMPT" }),
    el("p", { class: "side-prompt", text: prompts[0] }),
    el("button", {
      class: "btn btn-outline btn-sm btn-block",
      type: "button",
      onclick: () => copyText(prompts[0], "Prompt"),
    }, icon("copy", 13), document.createTextNode("Copy prompt")),
  );

  const aside = el("aside", { class: "detail-side" }, startCard, packCard, installCard, promptCard);

  root.replaceChildren(el("div", { class: "detail-inner" }, back, detailInstallPanel(), el("div", { class: "detail-grid" }, main, aside)));
}

/* ── packs view ───────────────────────────────────────────────────── */

function makePack() {
  let n = state.packs.length + 1;
  let name = `Pack ${n}`;
  while (state.packs.some((p) => p.name === name)) { n += 1; name = `Pack ${n}`; }
  return {
    id: uid("pack"),
    name,
    description: "",
    skillIds: [],
    boxName: "",
    boxDescription: "",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function selectedPack() {
  return state.packs.find((p) => p.id === state.selectedPackId) || null;
}

async function newPack() {
  const pack = makePack();
  state.packs.push(pack);
  state.selectedPackId = pack.id;
  state.previewPackId = pack.id;
  await saveSettings();
  renderPacks();
  renderLibrary();
  if (state.selectedSkillId && !$("#skill-detail")?.hidden) renderDetail();
  toast(`${pack.name} created — add skills next`);
  return pack;
}

async function deletePack(id) {
  const pack = state.packs.find((p) => p.id === id);
  if (!pack) return;
  if (!window.confirm(`Delete "${pack.name}"? This only removes the pack here — it does not touch any Box in Vault.`)) return;
  state.packs = state.packs.filter((p) => p.id !== id);
  delete state.checklist[id];
  if (state.loopPrompt?.packId === id) state.loopPrompt = null;
  if (state.loopSeed?.packId === id) state.loopSeed = null;
  if (state.selectedPackId === id) state.selectedPackId = state.packs[0]?.id || "";
  if (state.previewPackId === id) state.previewPackId = state.selectedPackId;
  await saveSettings();
  renderPacks();
  renderLibrary();
  if (state.selectedSkillId && !$("#skill-detail")?.hidden) renderDetail();
  toast(`Pack removed: ${pack.name}`);
}

function packSize(pack) {
  const loadedSkills = pack.skillIds
    .map((id) => ({ id, name: state.skills.find((s) => s.id === id)?.name || id, content: state.contentCache.get(id) }))
    .filter((s) => s.content);
  // Measure what the Box will actually contain: headers and the loop seed
  // included, not just the raw skill bodies.
  const chars = loadedSkills.length ? composeExport(pack, loadedSkills).chars : 0;
  return {
    loaded: loadedSkills.length,
    total: pack.skillIds.length,
    chars,
    tokens: Math.round(chars / 4),
    pct: Math.min(100, (chars / EXPORT_BUDGET_CHARS) * 100),
  };
}

function composeExport(pack, skills) {
  const version = state.source?.version || "unknown";
  const result = buildPackExport({ pack, skills, version });
  if (state.loopSeed?.packId === pack.id && state.loopSeed.json) {
    const entry = {
      label: `loop-seed@${version}`,
      content: [
        `# Loop seed for ${result.boxName}`,
        "",
        "Proposed Stargate Loops draft for this pack. Import it into Loops, or read it as the intended workflow.",
        "",
        "```json",
        state.loopSeed.json,
        "```",
        "",
      ].join("\n"),
    };
    result.entries.push(entry);
    result.chars += entry.content.length;
    result.approxTokens = Math.round(result.chars / 4);
  }
  return result;
}

async function ensurePackContent(pack) {
  if (!state.source) return;
  const missing = pack.skillIds.filter((id) => !state.contentCache.has(id));
  if (!missing.length) return;
  await Promise.allSettled(missing.map(async (id) => {
    try {
      const skill = await state.source.getSkill(id);
      state.contentCache.set(id, skill.content);
      delete state.contentErrors[id];
    } catch (error) {
      state.contentErrors[id] = readError(error);
    }
  }));
}

function packStatus(pack) {
  if (!pack.skillIds.length) return { label: "Empty", cls: "" };
  if (pack.boxId) return { label: "In Vault", cls: "badge-ok" };
  return { label: "Pack ready", cls: "badge-warn" };
}

function renderPackList() {
  const list = $("#pack-list");
  if (!list) return;
  if (!state.packs.length) {
    list.replaceChildren(el("li", { class: "pack-list-empty", text: "No packs yet." }));
    return;
  }
  list.replaceChildren(...state.packs.map((pack) => {
    const status = packStatus(pack);
    return el("li", {
      class: `pack-card${pack.id === state.selectedPackId ? " active" : ""}`,
      role: "button",
      tabindex: "0",
      onclick: () => selectPack(pack.id),
      onkeydown: (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectPack(pack.id); }
      },
    },
      el("span", { class: "pack-card-top" },
        el("span", { class: "pack-card-name", text: pack.name }),
        el("span", { class: `badge${status.cls ? ` ${status.cls}` : ""}`, text: status.label }),
      ),
      el("span", { class: "pack-card-meta" },
        el("span", { class: "badge badge-cat", text: `${pack.skillIds.length} skill${pack.skillIds.length === 1 ? "" : "s"}` }),
        pack.description && el("span", { class: "pack-card-desc", text: pack.description.slice(0, 46) }),
      ),
    );
  }));
}

async function selectPack(id) {
  state.selectedPackId = id;
  state.previewPackId = id;
  renderPackList();
  renderPackDetail();
  scheduleSave();
  const pack = selectedPack();
  if (pack) {
    await ensurePackContent(pack);
    if (state.selectedPackId === id) renderPackDetail();
  }
}

async function buildExportFor(pack) {
  if (!state.source) throw new Error("Connect a Midskills source first.");
  await ensurePackContent(pack);

  // Never create a partial Box: every skill the user put in the pack must be
  // readable before anything is written to Vault.
  const missingIds = pack.skillIds.filter((id) => {
    const content = state.contentCache.get(id);
    return typeof content !== "string" || !content.trim();
  });
  if (missingIds.length) {
    const names = missingIds
      .slice(0, 3)
      .map((id) => state.skills.find((s) => s.id === id)?.name || id)
      .join(", ");
    const more = missingIds.length > 3 ? ` (+${missingIds.length - 3} more)` : "";
    throw new Error(
      `Couldn't load ${missingIds.length} skill${missingIds.length === 1 ? "" : "s"} (${names}${more}). ` +
      "No Box was created — try Move pack into Box again or hit Refresh first.",
    );
  }

  const skills = pack.skillIds.map((id) => ({
    id,
    name: state.skills.find((s) => s.id === id)?.name || id,
    content: state.contentCache.get(id),
  }));
  return composeExport(pack, skills);
}

async function movePackToBox(pack) {
  if (!pack || state.busy) return;
  if (pack.boxId) { toast(`${pack.boxedName || "This Box"} is already in Vault`); return; }
  if (!state.source) { toast("Connect a source first.", true); return; }
  if (!pack.skillIds.length) { toast("Add a few skills to this pack first.", true); return; }

  const createBox = api?.vault?.createBox;
  if (typeof createBox !== "function") {
    toast("This Mosaic build can't create Vault Boxes from add-ons yet — update/restart Mosaic.", true);
    setStatus("Mosaic's addonAPI.vault.createBox is unavailable.", "bad");
    return;
  }

  state.busy = true;
  renderPackDetail();
  try {
    const result = await buildExportFor(pack);
    const created = await createBox({
      name: result.boxName,
      description: result.boxDescription,
      entries: result.entries.map((entry) => ({ label: entry.label, content: entry.content })),
    });
    if (!created?.id) throw new Error("Mosaic did not return the new Box id.");

    pack.boxId = String(created.id);
    pack.boxedName = String(created.name || result.boxName);
    pack.boxEntryCount = Number(created.entryCount) || result.entries.length;
    pack.boxedAt = Date.now();
    pack.updatedAt = Date.now();
    await saveSettings();

    setStatus(`${pack.boxedName} created in Vault with ${pack.boxEntryCount} entries.`, "ok");
    toast(`Box created in Vault: ${pack.boxedName}`);
    celebrate({ count: 28 });
  } catch (error) {
    let detail = readError(error);
    try {
      const { code, message } = api.parseError(error);
      if (code === "PERMISSION_DENIED") detail = "Vault permission missing — grant vault:write to this add-on, then try again.";
      else if (code) detail = message;
    } catch { /* use readError */ }
    setStatus(detail, "bad");
    toast(detail, true);
  } finally {
    state.busy = false;
    renderPackDetail();
    renderPackList();
    renderCommandDeck();
  }
}

async function openBoxInVault(pack) {
  if (!pack?.boxId) return;
  const openBox = api?.vault?.openBox;
  if (typeof openBox !== "function") {
    toast("Open Mosaic → Vault, then click the new Box → Agent Access.", true);
    return;
  }
  try {
    await openBox(pack.boxId);
  } catch (error) {
    toast(readError(error), true);
  }
}

function renderVaultBoxCard(pack) {
  if (!pack.boxId) return null;
  const name = pack.boxedName || pack.boxName || defaultBoxName(pack);
  return el("section", { class: "box-created-card surface", id: "box-created", "aria-label": "Vault Box created" },
    el("div", { class: "box-created-head" },
      el("span", { class: "box-ready-mark" }, icon("check", 16)),
      el("div", {},
        el("p", { class: "eyebrow", text: "CREATED IN MOSAIC VAULT" }),
        el("h3", { class: "box-created-title", text: name }),
        el("p", { class: "box-created-meta", text: `${pack.boxEntryCount || 0} entries saved in this Box` }),
      ),
    ),
    el("div", { class: "box-created-actions" },
      el("button", {
        class: "btn btn-primary btn-lg",
        id: "btn-delegate-in-vault",
        type: "button",
        onclick: () => openBoxInVault(pack),
      }, icon("users", 15), document.createTextNode("Delegate in Vault")),
      el("span", { class: "box-created-next", text: "Opens this Box's Agent Access tab — pick the companion you want." }),
    ),
    el("p", { class: "hint", text: "Only you grant Agent Access. Changing this pack clears its In Vault status so you can create another Box." }),
  );
}

function renderPackDetail() {
  const root = $("#pack-detail");
  if (!root) return;
  const pack = selectedPack();

  root.classList.toggle("empty", !pack);
  if (!pack) {
    root.replaceChildren(el("div", { class: "pack-empty" },
      el("p", { class: "empty-title", text: "No pack selected yet." }),
      el("p", { class: "empty-sub", text: "Create a pack, add skills to it, then move it into a Vault Box." }),
      el("button", { class: "btn btn-primary", type: "button", text: "+ Create Pack", onclick: newPack }),
    ));
    return;
  }

  const size = packSize(pack);
  const version = state.source?.version || "unknown";
  const boxed = Boolean(pack.boxId);

  const invalidate = (id) => {
    clearPackBox(state.packs.find((p) => p.id === id));
  };

  const loopAgentSelect = el("select", {
    class: "select-pill",
    "aria-label": "Companion for loop design",
    onchange: async (e) => {
      state.loopAgentId = e.target.value;
      if (state.loopPrompt?.packId === pack.id) state.loopPrompt = null;
      if (state.loopSeed?.packId === pack.id) state.loopSeed = null;
      await saveSettings();
      renderPackDetail();
    },
  });
  if (state.agents.length) {
    loopAgentSelect.append(...state.agents.map((a) => el("option", { value: String(a.id), text: a.name || String(a.id) })));
    const preferred = state.agents.find((a) => String(a.id) === String(state.loopAgentId)) || state.agents[0];
    loopAgentSelect.value = String(preferred.id);
    state.loopAgentId = loopAgentSelect.value;
  } else {
    loopAgentSelect.append(el("option", { value: "", text: "No companion" }));
    loopAgentSelect.disabled = true;
  }

  const nameInput = el("input", {
    class: "input input-title",
    value: pack.name,
    "aria-label": "Pack name",
    oninput: (e) => { pack.name = e.target.value; },
    onchange: async (e) => {
      pack.name = e.target.value.trim() || "Pack";
      pack.updatedAt = Date.now();
      invalidate(pack.id);
      await saveSettings();
      renderPackList();
      renderPackSelects();
      renderPackDetail();
      renderCommandDeck();
      renderLibrary();
    },
  });

  const description = el("textarea", {
    class: "input",
    rows: "2",
    placeholder: "What this pack is for, e.g. wallet connection and signing on Midnight",
    oninput: (e) => { pack.description = e.target.value; },
    onchange: async (e) => {
      pack.description = e.target.value;
      pack.updatedAt = Date.now();
      invalidate(pack.id);
      await saveSettings();
      renderPackList();
      renderPackDetail();
      renderCommandDeck();
    },
  }, pack.description);

  const boxName = el("input", {
    class: "input",
    value: pack.boxName,
    placeholder: defaultBoxName(pack),
    oninput: (e) => { pack.boxName = e.target.value; },
    onchange: async (e) => {
      pack.boxName = e.target.value.trim();
      invalidate(pack.id);
      await saveSettings();
      renderPackDetail();
      renderPackList();
      renderCommandDeck();
    },
  });

  const boxDescription = el("textarea", {
    class: "input",
    rows: "2",
    placeholder: defaultBoxDescription(pack, version, pack.skillIds.length),
    oninput: (e) => { pack.boxDescription = e.target.value; },
    onchange: async (e) => {
      pack.boxDescription = e.target.value.trim();
      invalidate(pack.id);
      await saveSettings();
      renderPackDetail();
      renderPackList();
      renderCommandDeck();
    },
  }, pack.boxDescription);

  const skillsBlock = pack.skillIds.length
    ? el("ul", { class: "pack-skills" }, ...pack.skillIds.map((id) => {
        const meta = state.skills.find((s) => s.id === id);
        return el("li", { class: "pack-skill" },
          el("span", { class: "pack-skill-name", text: meta?.name || id }),
          el("span", { class: `badge ${state.contentCache.has(id) ? "badge-ok" : state.contentErrors[id] ? "badge-bad" : "badge-warn"}`, text: state.contentCache.has(id) ? "ready" : (state.contentErrors[id] ? "error" : "pending") }),
          el("button", {
            class: "btn btn-sm btn-outline",
            type: "button",
            text: "Remove",
            onclick: async () => {
              pack.skillIds = pack.skillIds.filter((x) => x !== id);
              if (state.loopPrompt?.packId === pack.id) state.loopPrompt = null;
              if (state.loopSeed?.packId === pack.id) state.loopSeed = null;
              invalidate(pack.id);
              pack.updatedAt = Date.now();
              await saveSettings();
              renderPackDetail();
              renderPackList();
              renderPackSelects();
              renderCommandDeck();
              renderLibrary();
            },
          }),
        );
      }))
    : el("div", { class: "pack-empty-skills" },
        el("p", { class: "muted", text: "No skills in this pack yet. Add a few from Skills." }),
        el("button", { class: "btn btn-outline btn-sm", type: "button", text: "Open Skills", onclick: () => switchView("library") }),
      );

  const hasLoopOutput = (state.loopSeed?.packId === pack.id) || (state.loopPrompt?.packId === pack.id);
  const boxSub = !pack.skillIds.length
    ? "Add at least one skill to unlock this button."
    : boxed
      ? `Already in Vault as “${pack.boxedName || defaultBoxName(pack)}” with ${pack.boxEntryCount || 0} entries.`
      : "One click creates a real Box in Mosaic Vault with this pack's skills inside.";

  root.replaceChildren(...[
    el("div", { class: "pack-head" },
      nameInput,
      el("div", { class: "pack-head-actions" },
        el("button", {
          class: "btn btn-outline btn-sm",
          type: "button",
          text: "Open Skills",
          onclick: () => switchView("library"),
        }),
        el("button", { class: "btn btn-danger btn-sm", type: "button", text: "Delete", onclick: () => deletePack(pack.id) }),
      ),
    ),
    el("div", { class: `box-move-card${boxed ? " is-ready" : ""}${!pack.skillIds.length ? " is-locked" : ""}` },
      el("div", { class: "box-move-copy" },
        el("div", { class: "pack-step-head" },
          el("span", { class: `step-badge${boxed ? " done" : ""}` }, boxed ? icon("check", 12) : document.createTextNode("2")),
          el("div", {},
            el("h3", { class: "pack-step-title", text: "Move pack into Box" }),
            el("p", { class: "pack-step-sub", text: boxSub }),
          ),
        ),
      ),
      el("button", {
        class: "btn btn-primary btn-lg",
        id: "btn-move-to-box",
        type: "button",
        disabled: !pack.skillIds.length || state.busy || boxed,
        onclick: () => movePackToBox(pack),
      }, state.busy
        ? el("span", { class: "btn-label" }, el("span", { class: "spinner spinner-sm" }), document.createTextNode("Creating Box…"))
        : el("span", { class: "btn-label" }, icon(boxed ? "check" : "rocket", 15), document.createTextNode(boxed ? "Box created in Vault" : "Move pack into Box"))),
    ),
    renderVaultBoxCard(pack),
    el("div", { class: "pack-step-block" },
      el("div", { class: "pack-step-head" },
        el("span", { class: "step-badge", text: "1" }),
        el("div", {},
          el("h3", { class: "pack-step-title", text: "Skills in this pack" }),
          el("p", { class: "pack-step-sub", text: pack.skillIds.length ? `${pack.skillIds.length} skill${pack.skillIds.length === 1 ? "" : "s"} ready · ${fmt(size.chars)} chars · ≈${fmt(size.tokens)} tokens` : "Add skills from the Skills tab or a Starter Mission." }),
        ),
      ),
      skillsBlock,
      pack.skillIds.length > 0 && el("div", { class: "size-meter" },
        el("i", { class: size.pct > 90 ? "bad" : size.pct > 60 ? "warn" : "", style: `width:${size.pct}%` }),
      ),
    ),
    el("details", { class: "pack-advanced" },
      el("summary", {}, icon("folder", 14), document.createTextNode("Pack settings (Box name & description)")),
      el("label", { class: "field" },
        el("span", { class: "label", text: "What this pack is for" }),
        description,
      ),
      el("div", { class: "box-fields" },
        el("label", { class: "field" },
          el("span", { class: "label", text: "Box name" }),
          boxName,
          el("span", { class: "hint", text: `Default: ${defaultBoxName(pack)}` }),
        ),
        el("label", { class: "field" },
          el("span", { class: "label", text: "Box description (shown to the companion)" }),
          boxDescription,
        ),
      ),
    ),
    el("details", { class: "pack-advanced loop-advanced", open: hasLoopOutput },
      el("summary", {}, icon("sparkles", 14), document.createTextNode("Loops (advanced)")),
      el("div", { class: "loop-bar" },
        el("span", { class: "loop-label", text: "Design a loop with" }),
        loopAgentSelect,
        el("button", {
          class: "btn btn-outline btn-sm",
          type: "button",
          disabled: pack.skillIds.length === 0,
          onclick: () => buildSeed(pack),
        }, icon("route", 13), document.createTextNode("Loop seed")),
        el("button", {
          class: "btn btn-outline btn-sm",
          type: "button",
          disabled: !state.agents.length || pack.skillIds.length === 0,
          onclick: () => designLoop(pack),
        }, icon("sparkles", 13), document.createTextNode("Design a loop")),
      ),
      renderLoopSeed(pack),
      renderLoopPrompt(pack),
    ),
  ].filter(Boolean));
}

function buildLoopPrompt(pack, agent) {
  const skills = pack.skillIds.map((id) => {
    const meta = state.skills.find((s) => s.id === id);
    return meta?.name ? `${id} (${meta.name})` : id;
  });
  const box = pack.boxName?.trim() || defaultBoxName(pack);
  return [
    "Design a Stargate Loops workflow around this Midskills pack.",
    "",
    `Pack: ${pack.name}${pack.description ? ` — ${pack.description}` : ""}`,
    `Vault Box: ${box}`,
    `Skills: ${skills.length ? skills.join(", ") : "(none yet)"}`,
    `Companion: ${agent?.name || "the selected companion"}`,
    "",
    "Constraints:",
    "- Start with a vault-read node for the Box above.",
    "- Use agent-action nodes for the companion's reasoning.",
    "- Include a verifier node before the final output.",
    "- Keep it small: 4-7 nodes, no cycles.",
    "- Use only these node types: vault-read, vault-write, agent-action, mcp-call, checkpointer, verifier.",
    "",
    "Return a loop draft I can recreate in Stargate Loops: name, description, a table of nodes (id, type, label) and edges (from → to).",
  ].join("\n");
}

async function designLoop(pack) {
  const agent = state.agents.find((a) => String(a.id) === String(state.loopAgentId)) || state.agents[0];
  state.loopPrompt = {
    packId: pack.id,
    agentId: agent ? String(agent.id) : "",
    agentName: agent?.name || "companion",
    text: buildLoopPrompt(pack, agent) || "",
  };
  renderPackDetail();
  toast("Loop prompt ready to copy");
}

function buildSeed(pack) {
  const agent = state.agents.find((a) => String(a.id) === String(state.loopAgentId)) || state.agents[0];
  const seed = buildLoopSeed({
    pack,
    agent,
    boxName: pack.boxName?.trim() || defaultBoxName(pack),
  });
  const slug = pack.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "pack";
  state.loopSeed = {
    packId: pack.id,
    json: JSON.stringify(seed, null, 2) || "",
    filename: `midskills-${slug}-loop.json`,
  };
  renderPackDetail();
  toast("Loop seed ready");
}

function renderLoopSeed(pack) {
  const seed = state.loopSeed;
  if (!seed || seed.packId !== pack.id) return null;
  const json = typeof seed.json === "string" ? seed.json : "";
  return el("div", { class: "export-entry loop-entry" },
    el("div", { class: "export-head" },
      el("span", { class: "export-label export-label-loop" }, icon("route", 13), document.createTextNode("Loop seed · import into Loops")),
      el("span", { class: "export-head-actions" },
        el("button", {
          class: "btn btn-sm btn-outline",
          type: "button",
          onclick: () => copyText(json, "Loop seed"),
        }, icon("copy", 12), document.createTextNode("Copy JSON")),
        el("button", {
          class: "btn btn-sm btn-outline",
          type: "button",
          text: "Download",
          onclick: () => { downloadText(seed.filename || "midskills-loop.json", json); toast("Loop seed downloaded"); },
        }),
      ),
    ),
    el("pre", { class: "export-body", text: json }),
  );
}

function renderLoopPrompt(pack) {
  const prompt = state.loopPrompt;
  if (!prompt || prompt.packId !== pack.id) return null;
  const text = typeof prompt.text === "string" ? prompt.text : "";
  return el("div", { class: "export-entry loop-entry" },
    el("div", { class: "export-head" },
      el("span", { class: "export-label export-label-loop" }, icon("sparkles", 13), document.createTextNode(`Loop prompt · ${prompt.agentName || "companion"}`)),
      el("span", { class: "export-head-actions" },
        el("button", {
          class: "btn btn-sm btn-outline",
          type: "button",
          onclick: () => copyText(text, "Loop prompt"),
        }, icon("copy", 12), document.createTextNode("Copy")),
      ),
    ),
    el("pre", { class: "export-body", text }),
    el("p", { class: "hint", text: "Paste this into Loops (companion draft) or AI Chat. The companion should answer with a loop JSON you can import into Loops." }),
  );
}

function renderPacks() {
  renderPackList();
  renderPackDetail();
  updatePackCount();
  renderPackSelects();
  renderCommandDeck();
}

function updatePackCount() {
  const node = $("#pack-count");
  if (node) node.textContent = String(state.packs.length);
}

/* ── companions view ──────────────────────────────────────────────── */

function agentInitials(name) {
  const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((p) => p[0].toUpperCase()).join("");
  return letters || "?";
}

function agentTone(index) {
  return ["violet", "cyan", "amber", "green"][index % 4];
}

function renderCompanions() {
  const root = $("#companions");
  if (!root) return;
  root.classList.remove("empty");

  const callout = el("div", { class: "callout vault-callout" },
    icon("shield", 16),
    el("span", {}, el("b", { text: "Delegation happens on the Box in Mosaic Vault. " }),
      document.createTextNode("Open your Box in Vault, scroll to Agent Access, and enable the companion you want. The add-on can read this list of companions, but it cannot grant Box access itself.")),
  );

  const agentSection = el("section", { class: "surface companions-panel" },
    el("div", { class: "rail-head" },
      el("div", {},
        el("p", { class: "eyebrow", text: "YOUR COMPANIONS" }),
        el("h2", { class: "section-title", text: `Companions (${state.agents.length})` }),
      ),
      el("span", { class: "hint", text: "Read from Mosaic · manage Box access in Vault" }),
    ),
    state.agentsError
      ? el("p", { class: "muted", text: state.agentsError })
      : state.agents.length
        ? el("div", { class: "agent-list" }, ...state.agents.map((a, idx) => el("article", { class: `agent-card tone-${agentTone(idx)}${a.isActive ? " is-active" : ""}` },
            el("div", { class: "agent-card-top" },
              el("span", { class: "agent-avatar", "aria-hidden": "true", text: agentInitials(a.name || String(a.id)) }),
              el("div", { class: "agent-id" },
                el("div", { class: "agent-name" },
                  el("span", { class: `dot ${a.isActive ? "dot-ok" : "dot-off"}` }),
                  el("span", { text: a.name || String(a.id) }),
                ),
                el("div", { class: "agent-meta", text: [a.provider, a.model, a.isActive ? "on duty" : "off duty"].filter(Boolean).join(" · ") }),
              ),
              el("span", { class: `status-pill ${a.isActive ? "is-on" : "is-off"}`, text: a.isActive ? "On duty" : "Off duty" }),
            ),
          )))
        : el("div", { class: "companions-empty" },
            el("p", { class: "empty-title", text: "No companions yet." }),
            el("p", { class: "muted", text: "Create a companion in Mosaic, then grant it a Box in Vault → Agent Access." }),
          ),
  );

  root.replaceChildren(callout, agentSection);
  renderCommandDeck();
}

/* ── chrome / boot ────────────────────────────────────────────────── */

function switchView(view) {
  state.view = view;
  document.querySelectorAll(".nav-link").forEach((tab) => {
    const on = tab.dataset.view === view;
    tab.classList.toggle("active", on);
    tab.setAttribute("aria-selected", String(on));
  });
  document.querySelectorAll(".view").forEach((section) => {
    section.classList.toggle("active", section.id === `view-${view}`);
  });
  if (view === "packs") {
    renderPacks();
    const pack = selectedPack();
    if (pack) {
      ensurePackContent(pack).then(() => {
        if (state.view === "packs" && state.selectedPackId === pack.id) renderPackDetail();
      });
    }
  }
  if (view === "companions") renderCompanions();
  window.scrollTo(0, 0);
}

function openSourceModal() {
  const rows = [
    ["Source", state.source?.label || (state.sourceLoaded ? "Unavailable" : "Connecting…")],
    ["Registry version", state.source?.version || "—"],
    ["Skills", state.source ? String(state.skills.length) : "0"],
    ["Registry repo", "github.com/Kali-Decoder/Midnight-skills"],
    ["Website", "midskills.sevryn.xyz"],
  ];
  openModal(el("div", { class: "modal-content" },
    el("p", { class: "eyebrow", text: "MIDSKILLS COMMAND CENTER" }),
    el("h2", { id: "modal-title", class: "modal-title", text: "Data sources" }),
    el("p", { class: "modal-sub", text: "Skill content comes from the connected Midskills MCP server when available, otherwise the public GitHub registry. Difficulty, freshness, tools and tags are enriched from the Midskills site API or a bundled snapshot." }),
    el("dl", { class: "source-list" }, ...rows.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })])),
    el("p", { class: "hint", text: "Fonts: Montserrat and Orbitron (SIL Open Font License). The add-on can create new Vault Boxes from packs, but cannot read or edit existing Boxes or grant Agent Access." }),
    el("div", { class: "modal-actions" },
      el("button", { class: "btn btn-outline", type: "button", text: "Close", onclick: closeModal }),
    ),
  ));
}

async function refreshAll() {
  const btn = $("#btn-refresh");
  btn?.classList.add("is-spinning");
  state.contentCache.clear();
  state.contentErrors = {};
  state.loopPrompt = null;
  state.loopSeed = null;
  state.sourceLoaded = false;
  refreshChrome();
  await Promise.allSettled([loadSource(), loadAgents()]);
  renderPacks();
  renderLibrary();
  if (state.selectedSkillId && !$("#skill-detail")?.hidden) await selectSkill(state.selectedSkillId);
  btn?.classList.remove("is-spinning");
  toast(state.source ? "Midskills registry refreshed" : "Could not reach a Midskills source", !state.source);
}

function bindChrome() {
  document.querySelectorAll(".nav-link").forEach((tab) =>
    tab.addEventListener("click", () => {
      if (tab.dataset.view === "library" && !$("#skill-detail")?.hidden) closeDetail();
      switchView(tab.dataset.view);
    }),
  );

  $("#brand-home")?.addEventListener("click", () => {
    if (!$("#skill-detail")?.hidden) closeDetail();
    switchView("library");
    window.scrollTo(0, 0);
  });

  $("#version-badge")?.addEventListener("click", (e) => {
    e.preventDefault();
    openSourceModal();
  });

  $("#btn-refresh")?.addEventListener("click", refreshAll);
  $("#btn-theme")?.addEventListener("click", () => {
    setTheme(currentTheme() === "dark" ? "light" : "dark");
  });

  $("#btn-how")?.addEventListener("click", openHowModal);
  $("#mascot-btn")?.addEventListener("click", boopMascot);
  const openPaths = () => {
    if ((state.source?.learningPaths || []).length) openAllPathsModal();
    else toast("No learning paths available — connect a source first.", true);
  };
  $("#btn-journey")?.addEventListener("click", openPaths);
  $("#btn-all-paths")?.addEventListener("click", openPaths);

  $("#btn-new-pack")?.addEventListener("click", newPack);

  $("#search")?.addEventListener("input", (e) => {
    state.filters.q = e.target.value;
    const global = $("#global-search");
    if (global && global.value !== e.target.value) global.value = e.target.value;
    renderLibrary();
    scheduleSave();
  });

  $("#global-search")?.addEventListener("input", (e) => {
    const q = e.target.value;
    if (state.view !== "library") switchView("library");
    if (!$("#skill-detail")?.hidden) { state.selectedSkillId = ""; state.preview = null; showDetail(false); }
    state.filters.q = q;
    const search = $("#search");
    if (search && search.value !== q) search.value = q;
    renderLibrary();
    scheduleSave();
  });

  $("#filter-pack")?.addEventListener("change", (e) => selectAddPack(e.target.value));
  $("#filter-track")?.addEventListener("change", (e) => applyFilter({ track: e.target.value }));
  $("#filter-tool")?.addEventListener("change", (e) => applyFilter({ tool: e.target.value }));
  $("#filter-template")?.addEventListener("click", () => applyFilter({ template: !state.filters.template }));
  $("#filter-sort")?.addEventListener("change", (e) => applyFilter({ sort: e.target.value }));

  $("#modal-close")?.addEventListener("click", closeModal);
  $("#modal")?.addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeModal();
  });

  document.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && key === "k") {
      e.preventDefault();
      if (state.view !== "library") switchView("library");
      const target = $("#global-search") || $("#search");
      target?.focus();
      target?.select?.();
      return;
    }
    if (e.key === "Escape") {
      if (!$("#modal")?.hidden) closeModal();
      return;
    }
    if (e.key === "/" && state.view === "library" && $("#skill-detail")?.hidden) {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      $("#search")?.focus();
    }
  });
}

async function boot() {
  applySavedTheme();
  const refreshBtn = $("#btn-refresh");
  if (refreshBtn && !refreshBtn.firstElementChild) refreshBtn.append(icon("refresh", 16));
  bindChrome();
  try {
    await api.init();
  } catch (error) {
    setStatus(`Add-on bridge unavailable: ${readError(error)}`, "bad");
    return;
  }
  await loadSettings();
  normalizeFilters();
  syncChromeInputs();
  renderPacks();
  await Promise.allSettled([loadSource(), loadAgents()]);
  renderPacks();
  renderLibrary();
  if (state.source) setStatus("Mission control online. Pick skills into a Pack, then move it into a Vault Box.", "ok");
}

boot();
