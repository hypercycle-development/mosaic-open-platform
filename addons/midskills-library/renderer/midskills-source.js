// Data source for the Midskills Library.
//
// Preferred: the `midskills-mcp` server connected in Mosaic. It serves the same
// `skills.json` as the skills themselves, so the add-on and the content cannot
// drift.
//
// Fallback: the public registry over HTTPS. The add-on's CSP allows only
// raw.githubusercontent.com and midskills.sevryn.xyz (plus its own files);
// nothing else is fetched.
//
// Presentation metadata the raw registry does not carry (difficulty, freshness,
// the site's curated tag list) comes from the Midskills website API when it is
// reachable from the webview, and otherwise from the bundled snapshot
// `catalog-meta.json`. Live registry fields always win on name/description.

export const SOURCE_REPO = "https://github.com/Kali-Decoder/Midnight-skills";
export const SITE_ROOT = "https://midskills.sevryn.xyz";

const RAW_ROOT = "https://raw.githubusercontent.com/Kali-Decoder/Midnight-skills/main/";
const REGISTRY_URL = `${RAW_ROOT}skills.json`;
const PACKAGE_URL = `${RAW_ROOT}package.json`;
const SITE_API_SKILLS = `${SITE_ROOT}/api/skills`;
const CATALOG_META_URL = "./catalog-meta.json";

export const CATEGORY_LABELS = {
  foundation: "Foundation",
  wallet: "Wallet",
  sdk: "SDK",
  domain: "Domain",
  "full-template": "Full-Fledged Templates",
  meta: "Meta",
};

const CATEGORY_KEYS = {
  foundation: "foundation",
  wallet: "wallet",
  sdk: "sdk",
  domain: "domain",
  "full-template": "full-template",
  "full-fledged-templates": "full-template",
  "full-fledged templates": "full-template",
  "full-fledged template": "full-template",
  meta: "meta",
};

export const CATEGORY_ORDER = ["foundation", "wallet", "sdk", "domain", "full-template"];

export function categoryKey(raw) {
  const s = String(raw ?? "").trim().toLowerCase();
  return CATEGORY_KEYS[s] || s.replace(/\s+/g, "-");
}

export function categoryLabel(key) {
  const k = categoryKey(key);
  return CATEGORY_LABELS[k] || String(key || "").replace(/(^|\s|-)(\w)/g, (_, a, b) => `${a === "-" ? " " : a}${b.toUpperCase()}`).trim();
}

function asStrings(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim());
}

function normalizeFreshness(f) {
  if (!f || typeof f !== "object") return null;
  const date = typeof f.date === "string" ? f.date : "";
  const version = String(f.version || "");
  const source = String(f.source || "");
  if (!date && !version && !source) return null;
  const age = Number(f.ageDays);
  return {
    status: String(f.status || ""),
    date,
    version,
    source,
    ageDays: Number.isFinite(age) ? age : null,
  };
}

/** MCP tool results carry content blocks; this flattens them to text and
 * turns an `isError` result into a thrown Error. */
function toolText(result) {
  const parts = Array.isArray(result?.content) ? result.content : [];
  const text = parts
    .map((c) => (typeof c?.text === "string" ? c.text : JSON.stringify(c)))
    .join("\n")
    .trim();
  if (result?.isError) throw new Error(text || "MCP tool failed");
  return text;
}

/** A registry listing may be an array, `{ skills: [...] }`, or an object keyed
 * by id. Accept all three rather than depending on one host version. */
function rowsOf(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.skills)) return parsed.skills;
  if (parsed && typeof parsed === "object") return Object.values(parsed);
  return [];
}

function normalizeSkill(raw) {
  const id = String(raw?.id ?? raw?.skillId ?? raw?.slug ?? raw?.folder ?? "").trim();
  const meta = raw?.meta && typeof raw.meta === "object" ? raw.meta : {};
  return {
    id,
    name: String(raw?.name ?? raw?.title ?? meta.name ?? id ?? "Untitled"),
    description: String(raw?.description ?? raw?.summary ?? meta.description ?? ""),
    category: categoryKey(raw?.category ?? meta.category ?? ""),
    track: String(raw?.track ?? "build"),
    path: typeof raw?.path === "string" ? raw.path : (typeof raw?.rawPath === "string" ? raw.rawPath : ""),
    author: String(raw?.author ?? meta.author ?? ""),
    difficulty: String(raw?.difficulty ?? meta.difficulty ?? "").toLowerCase(),
    taskHint: String(raw?.taskHint ?? meta.taskHint ?? ""),
    routerBullets: asStrings(raw?.routerBullets ?? meta.routerBullets ?? raw?.bullets),
    tags: asStrings(raw?.tags ?? raw?.skills ?? meta.skills ?? meta.tags),
    tools: asStrings(raw?.tools ?? meta.tools),
    templatePath: String(raw?.templatePath ?? meta.templatePath ?? ""),
    featured: Boolean(raw?.featured ?? meta.featured),
    freshness: normalizeFreshness(raw?.freshness ?? meta.freshness),
    version: String(raw?.version ?? meta.version ?? ""),
  };
}

/** A profile from the site API (`{slug, meta}`) as an overlay patch. */
function profilePatch(profile) {
  const m = profile?.meta && typeof profile.meta === "object" ? profile.meta : {};
  const patch = {};
  if (m.name) patch.name = String(m.name);
  if (m.description) patch.description = String(m.description);
  if (m.category) patch.category = categoryKey(m.category);
  if (m.difficulty) patch.difficulty = String(m.difficulty).toLowerCase();
  if (m.taskHint) patch.taskHint = String(m.taskHint);
  if (Array.isArray(m.routerBullets) && m.routerBullets.length) patch.routerBullets = asStrings(m.routerBullets);
  const tags = asStrings(m.skills ?? m.tags);
  if (tags.length) patch.tags = tags;
  if (Array.isArray(m.tools) && m.tools.length) patch.tools = asStrings(m.tools);
  if (m.templatePath) patch.templatePath = String(m.templatePath);
  if (m.featured !== undefined) patch.featured = Boolean(m.featured);
  const freshness = normalizeFreshness(m.freshness);
  if (freshness) patch.freshness = freshness;
  if (m.author) patch.author = String(m.author);
  if (m.version) patch.version = String(m.version);
  return patch;
}

function mergeSkill(skill, patch) {
  if (!patch) return skill;
  const pick = (key) => (patch[key] !== undefined && patch[key] !== null && patch[key] !== "" ? patch[key] : skill[key]);
  return {
    ...skill,
    name: pick("name"),
    description: pick("description"),
    category: pick("category") || skill.category,
    difficulty: pick("difficulty"),
    taskHint: pick("taskHint"),
    routerBullets: Array.isArray(patch.routerBullets) && patch.routerBullets.length ? asStrings(patch.routerBullets) : skill.routerBullets,
    tags: Array.isArray(patch.tags) && patch.tags.length ? asStrings(patch.tags) : skill.tags,
    tools: Array.isArray(patch.tools) && patch.tools.length ? asStrings(patch.tools) : skill.tools,
    templatePath: pick("templatePath"),
    featured: patch.featured !== undefined ? Boolean(patch.featured) : skill.featured,
    freshness: patch.freshness || skill.freshness,
    author: pick("author"),
    version: pick("version"),
  };
}

function normalizeLearningPaths(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((p, i) => ({
      id: String(p?.id || `path-${i + 1}`),
      title: String(p?.title || p?.name || "Learning path"),
      steps: (Array.isArray(p?.steps) ? p.steps : [])
        .map((s) => (typeof s === "string"
          ? { skillId: s, summary: "" }
          : { skillId: String(s?.skillId || s?.id || ""), summary: String(s?.summary || "") }))
        .filter((s) => s.skillId),
    }))
    .filter((p) => p.steps.length);
}

async function fetchJson(url, timeoutMs = 4500) {
  const ctrl = typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(timeoutMs) : undefined;
  const res = await fetch(url, { cache: "no-store", signal: ctrl });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

let catalogPromise = null;

/** Site metadata overlays keyed by skill id. Bundled snapshot first so the
 * page has instant metadata; a reachable live API then fills/overrides it. */
function loadCatalogPatches() {
  if (catalogPromise) return catalogPromise;
  catalogPromise = (async () => {
    const patches = new Map();
    try {
      const snap = await fetchJson(CATALOG_META_URL, 2500);
      for (const [id, entry] of Object.entries(snap?.skills || {})) {
        if (entry && typeof entry === "object") patches.set(String(id), entry);
      }
    } catch {
      /* no snapshot available — live API or raw registry fields still work */
    }
    try {
      const live = await fetchJson(SITE_API_SKILLS, 2200);
      if (Array.isArray(live)) {
        for (const profile of live) {
          const id = profile?.slug || profile?.skillName;
          if (!id) continue;
          const prev = patches.get(String(id)) || {};
          patches.set(String(id), { ...prev, ...profilePatch(profile) });
        }
      }
    } catch {
      /* CORS-blocked or offline: the bundled snapshot remains in use */
    }
    return patches;
  })();
  return catalogPromise;
}

let registryPromise = null;

/** Raw registry + package.json, best effort. Used both for the GitHub source
 * and to enrich MCP listings with task hints, bullets, tags and learning paths. */
function loadRegistryInfo() {
  if (registryPromise) return registryPromise;
  registryPromise = (async () => {
    try {
      const [registryRes, packageRes] = await Promise.all([
        fetch(REGISTRY_URL, { cache: "no-store" }),
        fetch(PACKAGE_URL, { cache: "no-store" }).catch(() => null),
      ]);
      if (!registryRes.ok) return null;
      const registry = await registryRes.json();
      let version = "";
      if (packageRes?.ok) {
        try {
          version = String((await packageRes.json())?.version ?? "");
        } catch {
          version = "";
        }
      }
      const rawSkills = (Array.isArray(registry.skills) ? registry.skills : []).filter((s) => s && s.enabled !== false);
      return {
        rawSkills,
        learningPaths: normalizeLearningPaths(registry.learningPaths),
        version: version ? (version.startsWith("v") ? version : `v${version}`) : "",
      };
    } catch {
      return null;
    }
  })();
  return registryPromise;
}

function toolNamed(tools, name) {
  const list = Array.isArray(tools) ? tools : tools?.tools ?? [];
  return list.find((t) => t?.name === name || String(t?.name || "").endsWith(name)) || null;
}

async function createMcpSource(api) {
  if (!api?.mcp?.listServers) return null;

  let servers = [];
  try {
    servers = await api.mcp.listServers();
  } catch {
    return null;
  }
  const server = (servers || []).find(
    (s) => s && s.connected !== false && /midskill/i.test(`${s.id ?? ""} ${s.name ?? ""}`),
  );
  if (!server) return null;

  let tools = [];
  try {
    tools = await api.mcp.listTools(server.id);
  } catch {
    return null;
  }
  const listTool = toolNamed(tools, "list_skills");
  if (!listTool) return null;
  const getTool = toolNamed(tools, "get_skill");

  const source = {
    kind: "mcp",
    label: `MCP · ${server.name || server.id}`,
    version: "mcp",
    learningPaths: [],
    async listSkills() {
      const text = toolText(await api.mcp.callTool(server.id, listTool.name, {}));
      const rows = rowsOf(JSON.parse(text)).map(normalizeSkill).filter((s) => s.id);
      const [registry, patches] = await Promise.all([loadRegistryInfo(), loadCatalogPatches()]);
      const rawById = new Map((registry?.rawSkills || []).map((s) => [String(s.id), normalizeSkill(s)]));
      const skills = rows
        .filter((s) => s.category !== "meta" && s.id !== "midnightskill")
        .map((s) => {
          const withRegistry = rawById.has(s.id) ? mergeSkill(s, rawById.get(s.id)) : s;
          return mergeSkill(withRegistry, patches.get(s.id));
        });
      if (registry?.learningPaths?.length) source.learningPaths = registry.learningPaths;
      if (registry?.version) source.version = registry.version;
      return skills;
    },
    async getSkill(id) {
      if (!getTool) throw new Error("The Midskills MCP server has no get_skill tool");
      const props = getTool.inputSchema?.properties || {};
      const key = (getTool.inputSchema?.required || [])[0] || Object.keys(props)[0] || "id";
      const text = toolText(await api.mcp.callTool(server.id, getTool.name, { [key]: id }));
      return { id, content: text, references: [] };
    },
  };
  return source;
}

async function createGitHubSource() {
  const source = {
    kind: "github",
    label: "GitHub · live",
    version: "live",
    learningPaths: [],
    async listSkills() {
      const [registryRes, packageRes, patches] = await Promise.all([
        fetch(REGISTRY_URL, { cache: "no-store" }),
        fetch(PACKAGE_URL, { cache: "no-store" }).catch(() => null),
        loadCatalogPatches(),
      ]);
      if (!registryRes.ok) throw new Error(`the public registry is unavailable (HTTP ${registryRes.status})`);

      const registry = await registryRes.json();
      const version = packageRes?.ok ? String((await packageRes.json())?.version ?? "") : "";
      const rawSkills = (registry.skills || []).filter((s) => s && s.enabled !== false);
      const skills = rawSkills
        .map(normalizeSkill)
        .filter((s) => s.id && s.category !== "meta" && s.id !== "midnightskill")
        .map((s) => mergeSkill(s, patches.get(s.id)));
      source._rawById = new Map(rawSkills.map((s) => [String(s.id), s]));
      source.learningPaths = normalizeLearningPaths(registry.learningPaths);
      source.version = version ? (version.startsWith("v") ? version : `v${version}`) : "live";
      return skills;
    },
    async getSkill(id) {
      let byId = source._rawById;
      if (!byId) {
        await source.listSkills();
        byId = source._rawById;
      }
      const raw = byId?.get(id);
      if (!raw?.path) throw new Error(`No source path for ${id}`);
      const res = await fetch(RAW_ROOT + raw.path, { cache: "no-store" });
      if (!res.ok) throw new Error(`could not read ${raw.path} (HTTP ${res.status})`);
      return { id, content: await res.text(), references: [] };
    },
  };
  return source;
}

/** Connect to the best available source. Throws only when neither works. */
export async function createSource(api) {
  const mcp = await createMcpSource(api);
  if (mcp) return mcp;
  return createGitHubSource();
}
