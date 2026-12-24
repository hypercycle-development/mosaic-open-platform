# Midskills Library: concepts, setup and contributor guide

Date: 2026-12-24
Audience: the Midskills team, and anyone contributing to this add-on.

This guide explains the three Mosaic concepts this add-on sits on — **Vaults and Boxes**, **add-ons**, and **buckets** — then how to set up and test the Library, and what a contributor may and may not do.

---

## 1. The one-paragraph version

Mosaic Companion is an Electron app. It has a trusted core (the main process) and untrusted extension surfaces. **Add-ons** are web pages loaded into an isolated webview; they talk to the app only through `window.addonAPI`. The **Vault** is the user's own structured data, stored in named **Boxes**, and a companion (an AI agent) can read only the Boxes the user assigns to it. **Buckets** are one-writer feeds that let one add-on share data with another, after the user grants the connection. The Midskills Library is an add-on that browses Midskills, groups them into packs, and creates a Box inside Mosaic Vault in one click. It cannot read or edit existing Vault Boxes, and it cannot assign a Box to a companion — delegation stays in Vault → Agent Access.

---

## 2. Three extension kinds

| Kind | What it is | How it reaches people | Start from |
|---|---|---|---|
| **Add-on** | A new page inside Mosaic, in an isolated webview | `mosaic-open-platform` catalogue (review, signed release) or the local Dev corner | `examples/tab-plugin/` |
| **WASM tool** | Sandboxed computation an agent invokes (Extism) | Your own Mosaic, via Tool Sandbox | `examples/wasm-tool/` |
| **MCP server** | Tools for the assistant, its own OS process, any language | Your own Mosaic, registered in `mcp-plugins.json` | `examples/mcp/mcp-hello/` |

These are not interchangeable. This add-on is the first kind.

Nothing you build gets Node.js or `window.electronAPI`. Add-ons use `window.addonAPI`; WASM tools use Extism host functions; MCP servers speak MCP over stdio or HTTP.

---

## 3. Vault and Boxes

### What they are

The Vault is Mosaic's structured user data: named **Boxes**, each holding text **Entries**.

| Concept | Meaning |
|---|---|
| Box | A named container. Unique name, optional description, source type `manual` / `import` / `connector`. |
| Entry | One text item with an optional label, content and timestamps. |
| Agent access | `boxAccess[]` on each companion. Empty or missing means no access. |

Storage on Linux:

```
~/.config/mosaic-companion/vault.json                 box metadata
~/.config/mosaic-companion/vault-content/<boxId>.json entries per box
~/.config/mosaic-companion/ai-agents.json             companions + boxAccess
```

### Who can read them

A companion gets exactly two tools:

- `vault:list_boxes` → the Boxes assigned to it: `{id, name, description, sourceType}`.
- `vault:read_box(boxId)` → **all entries** in one Box: `{id, label, content, createdAt}`.

The access check runs in the main process with the agent id injected by the chat path. A companion cannot claim to be another one. The tools are read-only; no companion can write, update or delete a Box.

### What the UI does

The Vault page is Box-centric. A Box card shows source, date, agent count and entry count. Expanding it gives **Content** and **Agent Access** tabs. Agent Access is a flat list of every companion with a toggle.

Two consequences:

- Access is **Box-level**, not entry-level.
- Giving one companion five Boxes means opening five Boxes and toggling the same companion five times.

### Rules for designing Boxes

1. **One Box per job**, not per category. `read_box` returns everything, so Box size is context size. Prefer 1–3 skills per Box.
2. **Write the description for the companion.** `list_boxes` shows it; it is the agent's first hint.
3. **An index Box is a table of contents, not retrieval.** The companion can only read Boxes it already has.
4. **No secrets.** Box files are plaintext on disk, and the Vault page says so.
5. **Name the job**, not just the topic: `Midskills · Wallet` beats `Midskills 3`.

### What an add-on can and cannot do

| Capability | Add-on |
|---|---|
| Create a new Box with entries | **Yes, with `vault:write`** on a host exposing `addonAPI.vault.createBox`. It creates a new Box atomically and returns only `{ id, name, entryCount }`. |
| Read or change existing Box entries | **No.** `vault:read` stays reserved, and `vault:write` is create-only. |
| List Boxes | **No** (unless a metadata bucket is published, see §4). |
| Assign a Box to a companion | **No.** `boxAccess` is excluded from `addonAPI.agents.update`. |
| Read agent metadata | Yes, with `agents:read`. |
| Call MCP tools | Yes, with `mcp:read` / `mcp:call`. |

---

## 4. Buckets

### The contract

A bucket is a **one-writer feed** exposed by one add-on and read by another, with the user as the only party who can connect them.

| Part | Rule |
|---|---|
| Writer | Declares `buckets.publishes` (`id`, `kind`, `history`, `label`) and holds `buckets:publish`. Owner comes from identity, never an argument. |
| Reader | Declares the **kind** in `buckets.reads`. It never names the writer. |
| Connection | The app offers matching kinds; the **user** grants or declines in Settings → Addons → Data sharing. There is no request API. |
| Read | `buckets.read(ownerId, bucketId)` returns contents, or `null` for every no-access case, indistinguishably. |
| Write | `buckets.write(bucketId, items)` upserts by item id. `clear` retracts. |
| Event | `bucket:changed` on write, clear, grant, revoke. Recipients are computed per emit against live grants. |
| Limits | 2000 items / 10 MB per bucket; 8 published buckets and 8 read kinds. |

### Anatomy of a good bucket contract

Copy these from the shipped examples:

1. **Versioned, narrow payload.** `v: 1`, bounded strings and arrays, no credentials, no file paths, no Vault content.
2. **Validate on both sides.** The writer validates before writing with the same rules the reader uses, so "a payload that writes is a payload that reads."
3. **Stable item ids.** `draft-<loopId>` makes re-publishing an update, not a duplicate.
4. **Treat items as untrusted.** Shape-check, length-bound, never evaluate, never interpolate into HTML, never fetch a `sourceId`.
5. **Report the real state.** `bridge-missing`, `validation-failed`, `write-rejected`, `write-failed`; never a success for a write that did not happen.
6. **Separate local save from share.** They touch different storage and must not share a success message.
7. **Test the boundary.** A fake host that mirrors `read`/`write`/`clear`/`list`, a round-trip test between writer and reader, and the real manifest validator.

### Case study: Loops → Graph

- **Loops** publishes `loop-drafts` (`kind: loop-draft`), holds `buckets:publish`, and writes only loop topology: id, name, description, status, tag, nodes, edges, timestamps.
- **Graph** declares `reads: ["loop-draft"]`, holds no publish permission, validates every item, skips malformed ones with a visible report, and subscribes to `bucket:changed`.
- The schema is duplicated in both add-ons because they are separate packages. `roundtrip.test.ts` is where both sides meet.

### Case study: Vault catalog

The Vault is not readable by add-ons, but a **local command** can publish metadata:

```
mosaic-vault-catalog-publish
  reads vault.json + entry counts
  writes bucket ally-vault-catalog/vault-catalog (kind vault-catalog)
  grants graph-addon access
```

It publishes names, descriptions, source types and entry **counts** only. The add-on `ally-vault-catalog` is just the UI card; the publisher is the user's own script at `~/.local/share/ally-vault-catalog/publish.mjs`. This is the honest pattern for metadata: the user runs a local tool, not an add-on reaching into the Vault.

---

## 5. The Midskills Library

### What it does today

- **Skills** — browse, search, filter and preview Midskills; Starter Missions (learning paths) show progress for the active pack and can add a whole path at once.
- **Packs** — **Create Pack**, add skills with **Add to pack**, rename the pack, and watch the size meter. Packs are stored as `packs` in the add-on's settings for compatibility.
- **Move pack into Box** — first verifies every skill's content loaded (refuses to write a partial Box if any failed), then calls `window.addonAPI.vault.createBox` with `{ name, description, entries }` (index + one entry per skill, plus loop seed if built). Mosaic writes a real Box and all its entries atomically and notifies the Vault view to refresh live. Nothing is copied to the clipboard. On success, the pack gets **In Vault** status (persisted via `boxId`, `boxedName`, `boxEntryCount`, `boxedAt`) and a **Delegate in Vault** button.
- **Delegate in Vault button** — calls `window.addonAPI.vault.openBox(boxId)` (`vault:write`, UI navigation only). Mosaic opens Vault, expands that Box and selects its **Agent Access** tab; the user simply enables the companion.
- **Companions** — read-only list of Mosaic companions with on-duty status. Delegation happens on the Box in Mosaic → Vault → Agent Access.
- **Loops (advanced)** — inside a collapsible section in each pack: **Loop seed** builds a deterministic Loops draft (vault-read → agent-action → verifier → checkpointer) for copy/download; **Design a loop** builds a copyable prompt you can paste into AI Chat for a companion.

The **Command Center layer** keeps the Midskills design system and adds four mission stat tiles (Skills, Packs, Boxes in Vault, Companions), BIT the mission-buddy robot (boop for tips), mission progress on Starter Missions, pack status badges, the Box-created card and a confetti burst on creation. All tokens use `--mk-*` on `body` with light/dark parity, and animations respect `prefers-reduced-motion`.

### What it deliberately does not do

- It does not read, list, update or delete existing Vault Boxes or entries (`vault:read` remains reserved; `vault:write` here only creates new Boxes).
- It does not assign Boxes to companions or set a companion's prompt or credentials. **Agent Access** is a manual, user-owned step in Vault.
- It keeps the legacy `checklist` setting untouched if present, but no longer exposes a delegation checklist or board.

### Planned bucket use

| Bucket | Direction | Purpose |
|---|---|---|
| `midskill-index` | Library writes | Pack metadata for other add-ons: skill ids, hashes, registry version, Box name. No content. |
| `vault-catalog` | Library reads | Map packs to real Box names/IDs without Vault access. |
| `loop-draft` | Library reads | Suggest packs for a loop draft. |

### Where Midskills fits

- **Vault Boxes** give per-companion selection today.
- **`midskills-mcp`** gives on-demand retrieval (`list_skills`, `search_skills`, `get_skill`, `get_reference`, `get_versions`, `lookup_error`).
- The split to prefer: **MCP for the library, Boxes for per-companion curation.**

---

## 6. Setup

### Install for development

No build step. The add-on is a directory with `manifest.json`, `LICENSE` and `renderer/`.

1. In a development build of Mosaic: **Configuration → Addons → Dev corner → Load unpacked addon…**
2. Point at the directory containing `manifest.json`.
3. The **Midskills** tab appears in the sidebar.

A packaged build refuses Dev install unless started with `MOSAIC_ADDON_DEV=1`. A Dev install grants every permission the manifest declares and skips the consent dialog; that is a developer convenience, not what a user sees.

On this machine it is already installed as a dev add-on:

```
id:      midskills-library
source:  /home/donbenito/Projects/mosaic-midskills-library/addons/midskills-library
state:   ~/.config/mosaic-companion/addon-state.json
```

Start Mosaic and open the **Midskills** tab. The Dev corner creates a `data/` folder inside the add-on directory; it is git-ignored.

### First run

The source pill (and the status bar) shows where the skills came from:

- **MCP connected** if the `midskills-mcp` server is connected.
- **GitHub live** if it falls back to `raw.githubusercontent.com`.
- **Source offline** if neither works; the status bar shows the error and a Retry button appears in Skills.

**Vault host check:** `vault:write` is exposed by this add-on's companion host patch (preloaded as `addonAPI.vault.createBox` and `addonAPI.vault.openBox`). Stock 0.1.13 without that host change rejects `vault:write` as reserved. After rebuilding the host, the add-on must also be installed with `vault:write` in its granted permissions — for a dev add-on, uninstall with **Keep settings** checked and Load unpacked again, or grant the permission in `addon-state.json` while Mosaic is closed.

### Create a pack and add skills

1. Skills → hit **Add to pack** on any skill card, or open a skill and use **Add to pack** in the side card. The first skill creates `Pack 1` automatically; the dropdown near the filters chooses the target pack.
2. Or open Packs → **+ Create Pack** first, then add skills.
3. Optional: pick a **Starter Mission** card in Skills and **Add all N skills to Pack 1** in one click.
4. Open Packs to rename the pack, review its skills, and watch the size meter. **Pack settings** holds the optional description, Box name and Box description.

### Move pack into Box and delegate in Vault

1. In Packs, select the pack and hit **Move pack into Box** (enabled once the pack has at least one skill and is not already in Vault). If any skill fails to load, nothing is written and an error lists the missing skills — retry or hit Refresh.
2. Mosaic creates a Box named `Midskills · <pack name>` (or your custom Box name) with the index entry and one entry per skill already inside it. A green **Created in Mosaic Vault** card confirms the Box name and entry count.
3. Click **Delegate in Vault** on that card. Mosaic switches to Vault and opens that Box directly on **Agent Access**. Enable the companion you want — done. (Opening Vault manually and clicking the Box works too.)

Each pack maps to one Box, so different packs become different Boxes and can be delegated to different companions. The `boxId` record persists across reloads. Editing pack name, skills, or Box settings clears that local status so you can create a new Box from the edited pack; because Vault refuses duplicate Box names, give it a new Box name in **Pack settings** (or delete the old Box in Vault) first.

### Companions

The Companions tab is read-only: it lists Mosaic's agents and their on-duty status and reminds you where delegation happens. Grant a Box in **Mosaic → Vault → Agent Access**; the add-on cannot grant Box access itself.

### Hand a pack to Loops

1. Packs → select a pack → open **Loops (advanced)** → **Loop seed**.
2. **Copy JSON** (or Download).
3. Loops → **Paste draft** → paste → **Add draft**.
4. Select the loop → **Share with Graph**.

If you build a loop seed before hitting **Move pack into Box**, the seed is written into the new Box as its own entry, so the companion can read the intended workflow from the same Box. Loop seeds and prompts are session state; regenerate after a reload.

Loops validates the JSON first: node types, edge references, id shape, caps. Duplicate ids are skipped, never merged over an existing loop. The file **Import** goes through the same validator.

For a richer draft, use **Design a loop** instead: copy the prompt into AI Chat with a companion, then paste the companion's JSON reply into Loops.

---

## 7. Contributor guide

### Repo layout

```
addons/midskills-library/
├── manifest.json
├── LICENSE
├── README.md
├── docs/GUIDE.md          this file
└── renderer/
    ├── index.html
    ├── style.css          Midskills design + Command Center layer, scoped --mk-* tokens + light/dark sets
    ├── app.js             state, views, events, pack → Vault Box creation, BIT mascot, celebrations
    ├── midskills-source.js MCP first, GitHub fallback, metadata overlay
    ├── catalog-meta.json  bundled presentation metadata snapshot
    ├── export.js          Box entry generation
    ├── fonts/             Montserrat + Orbitron woff2 and OFL licences
    └── logos/             bundled compatible-tool logos
```

### Permissions

- `agents:read` — companion list.
- `mcp:read` / `mcp:call` — discover and call Midskills MCP tools.
- `vault:write` — create new Vault Boxes with their initial entries (`addonAPI.vault.createBox`) and open a Box on its Agent Access tab (`addonAPI.vault.openBox`). Cannot read or modify existing Boxes.

Ask for the minimum. Every permission is something a reviewer must justify to users. The code must only call the Midskills server, even though `mcp:call` is broad by design.

### Do

- Use the host theme tokens (`--background`, `--surface`, `--text`, `--primary`, …). Exception: this add-on deliberately replicates the Midskills site design, so all of its CSS tokens are prefixed `--mk-*` and declared on `<body>`, with its own light/dark toggle. That keeps host-injected `:root` tokens from bleeding in and keeps host themes from breaking the replica.
- Treat skill text and bucket items as untrusted input (the Markdown renderer escapes HTML before formatting).
- Keep the add-on's own failures distinct and visible.
- Keep the Vault Agent Access step manual and say so.
- Test the source fallback, an empty pack, moving a pack into a Box via a mocked `addonAPI.vault.createBox`, the returned Box id and persisted **In Vault** status, a malformed MCP response, and the reduced-motion path (no confetti). Keep `prefers-reduced-motion` rules intact for the mascot and celebration animations.
- Keep the persisted settings shape backward compatible: `packs`, `selectedPackId`, `checklist`, `filters`, `loopAgentId`. Old `Pack N` / `Loadout N` names and any existing `checklist` data must keep loading; `checklist` is preserved but no longer edited by the UI.

### Don't

- Don't try to reach the Vault through `files`, `mcp`, a main entry, or a bucket — use the host's narrow `addonAPI.vault.createBox` API.
- Don't put tokens, Box contents or private paths in a bucket.
- Don't add `main.entry`; it is restricted to the HyperInsight allowlist.
- Only mark a pack **In Vault** after `vault.createBox` returns a Box `id`. Never claim Agent Access was granted — the add-on has no way to grant it.
- Don't hard-code a user, a token or a machine path.

### Testing

Run the catalogue gates from a clean base worktree:

```sh
git format-patch main..HEAD --stdout > mine.patch
git worktree add --detach ../addons-base main
node scripts/adjudicate/adjudicate.mjs --patch mine.patch --repo ../addons-base
node scripts/adjudicate/checks.mjs --addon midskills-library --patch mine.patch
```

`adjudicate` checks scope, manifest conformance, path traversal, executable bits and reproducibility. `checks` reads the add-on against the app's published surface: API methods, permissions, tab icon, `minAppVersion`, licence holder. A clean result means nothing matched the checked patterns; a human still decides.

Commit with `git commit -s` (Developer Certificate of Origin). One logical commit per submission.

### Submitting

Open a PR against `mosaic-open-platform` adding `addons/midskills-library/`. State the licence in the PR. `renderer/` is git-ignored in that repo, so for a no-build add-on use `git add -f addons/midskills-library/renderer/` and say so.

---

## 8. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Tab is missing after launch | Add-on not activated, or manifest invalid | Check `lastError` on the add-on card; `addon-state.json` entry must be `activated: true` and grant every manifest permission |
| `source · unavailable` | No Midskills MCP server, and no network | Connect `midskills-mcp` in MCP Servers, or check `raw.githubusercontent.com` |
| `PERMISSION_DENIED` | Manifest permission not granted at install | Reinstall the add-on (adding a permission needs a full reinstall) |
| Skill list empty | MCP server connected but returned no rows | Check the server is `midskills-mcp`; try the Refresh button |
| Move pack into Box says "Couldn't load N skill(s)" | One or more skills failed to fetch; nothing was written to Vault | Hit Refresh or click Move pack into Box again |
| Move pack into Box says `addonAPI.vault.createBox` is unavailable | Mosaic host predates the `vault:write` patch or wasn't restarted after rebuilding | Rebuild/restart the patched Mosaic host |
| `Manifest requests permissions beyond what was granted: vault:write` | Dev add-on was installed before `vault:write` was added to its manifest | Uninstall in Settings with **Keep settings** checked, then Load unpacked again; or grant `vault:write` in `addon-state.json` while Mosaic is closed |
| Box says “already exists” | Vault Box names must be unique; a previous move or user Box has that name | Rename the Box under **Pack settings**, or delete/rename the old Box in Vault |
| Dev install refused | Packaged build | Start with `MOSAIC_ADDON_DEV=1` |

---

## 9. Glossary

| Term | Meaning |
|---|---|
| Add-on | A page inside Mosaic, in an isolated webview, using `window.addonAPI`. |
| Companion | An AI agent configured in Mosaic, with a model, provider and Box access. |
| Vault | The user's structured data store of Boxes. |
| Box | A named text container in the Vault. |
| Entry | One text item in a Box. |
| `boxAccess` | The per-companion list of Box IDs it may read. |
| Bucket | A one-writer feed shared between add-ons after a user grant. |
| Kind | The type label a reader declares; it never names a writer. |
| Grant | The user's consent to one reader for one named bucket. |
| AIM | A containerised AI workload a HyperCycle node can install and serve. |
| ProcessingUnits | The cost unit an AIM reports; the node sets the price. |

---

## 10. Where things live

| Thing | Path |
|---|---|
| This add-on | `/home/donbenito/Projects/mosaic-midskills-library/addons/midskills-library` |
| Mosaic app | `/home/donbenito/mosaic-companion` |
| Catalogue | `/home/donbenito/mosaic-open-platform` |
| Midskills | `/home/donbenito/Midnight-skills` |
| Vault data | `~/.config/mosaic-companion/vault.json`, `vault-content/` |
| Buckets | `~/.config/mosaic-companion/addon-buckets/` |
| Add-on state | `~/.config/mosaic-companion/addon-state.json` |
| HPEC notes | `/home/donbenito/HPEC/HPEC` |
