# Midskills Command Center

A Mosaic Companion add-on that turns [Midskills](https://midskills.sevryn.xyz) into per-companion Vault context — with a playful mission-control layer on top.

Pick skills, create a **Pack**, then hit **Move pack into Box**. One click creates a **real Box inside Mosaic Vault** with the pack's skills inside — no copy and no paste. Then click **Delegate in Vault** on the confirmation card (or open the Box in Vault yourself), and enable the companion you want under **Agent Access**.

## What it does

- **Skills** — browse and search skills, filter by category, level, learning track, tool, template or tag, sort, preview a `SKILL.md`, and follow curated **Starter Missions** (learning paths) or add a whole mission to your pack in one click.
- **Skill briefing** — read `SKILL.md` with rendered Markdown, switch example agent prompts, jump to the next skill in a path, download `SKILL.md` or a ZIP, or **Add to pack**.
- **Packs** — **Create Pack**, add skills, watch the size meter, and name the pack. Packs live in the add-on's settings (stored as `packs` for compatibility).
- **Move pack into Box** — the main deal. Calls `addonAPI.vault.createBox` to atomically create a Vault Box named for the pack and write all its entries into it: an index entry plus one entry per skill, with registry version, source, date and licence (plus the loop seed if one was built).
  - The inline confirmation shows the created Box's name, entry count and a **Delegate in Vault** button that opens Vault, expands that exact Box and switches it straight to **Agent Access** so you just enable a companion.
  - Mosaic's Vault view refreshes live even if it is already open in the background (host sends `vault:changed`).
  - Creation never writes a partial Box: if any skill's content can't be fetched, the button fails before calling Vault and names the missing skills.
  - Pack badges switch to **In Vault** and the **Boxes in Vault** stat counts packs created in Vault. This record survives reloads.
  - Editing a pack (name, skills or Box fields) clears its local **In Vault** status so you can create another Box from it. Vault names must be unique — change the Box name in **Pack settings** (or delete the old Box in Vault) before creating a same-named Box again.
- **Companions** — lists agents from Mosaic with on-duty status and points you to Vault → Agent Access for the actual delegation. The add-on does not fake grants.
- **Loops (advanced)** — inside a collapsible section in each pack: build a deterministic Loops draft (vault-read → agent-action → verifier → checkpointer) to copy or download as JSON, or **Design a loop** to build a copyable prompt you can paste into AI Chat for a companion.

Different packs become different Boxes, so each Box can be delegated separately to a different companion. A skill can be reused in as many packs as you like.

The visual language replicates the [Midskills Skills Marketplace](https://midskills.sevryn.xyz/browse): Montserrat body, Orbitron headings, grid-paper backdrop, translucent surfaces, outlined pill filters and three-up skill cards. Command Center additions reuse that system: mission stats, **BIT** the mission-buddy robot (boop it for tips), starter-mission progress bars, pack status badges, the Box-created card and a light confetti burst (suppressed under `prefers-reduced-motion`). Light is the default; the header moon/sun button switches to the site's dark palette and remembers the choice in `localStorage`.

## What it cannot do

- It cannot read, list, edit or delete existing Vault Boxes or their entries. The `vault:write` API used here is **create-only**: it creates a new Box and returns only `{ id, name, entryCount }`. `vault:read` remains reserved.
- It cannot assign a Box to a companion (`boxAccess` is excluded from the add-on agents API). Delegation stays in **Vault → Agent Access**.
- It cannot set a companion's prompt or credentials.

**Host requirement:** stock Mosaic 0.1.13 does not expose `vault:write` to add-ons. This add-on expects the companion Mosaic host change that adds `addonAPI.vault.createBox` and `addonAPI.vault.openBox` (`vault:write` moved from reserved to grantable permissions, preloaded under `addonAPI.vault`, with Vault live-refresh/open notifications). The host must be rebuilt/restarted, and the add-on installed/reloaded with `vault:write` granted. If the host lacks the API or the permission is missing, the button fails with an explicit message and creates nothing.

## Permissions

- `agents:read` — list companions.
- `mcp:read` / `mcp:call` — discover and call the Midskills MCP tools.
- `vault:write` — create new Vault Boxes with their initial entries (`addonAPI.vault.createBox`) and open a Box on its Agent Access tab in Vault (`addonAPI.vault.openBox`). Cannot read or change existing Boxes.

No wallet, node or shell permission. Nothing is sent anywhere except the public registry, the optional Midskills metadata API and the connected Midskills MCP server. The renderer's CSP restricts `connect-src` to those origins plus its own files; fonts and logos are served locally.

## Data source

In order of preference:

1. The `midskills-mcp` MCP server, if it is connected in Mosaic (`list_skills`, `get_skill`).
2. The public registry over HTTPS: `raw.githubusercontent.com/Kali-Decoder/Midnight-skills`.

Skill ids, names, descriptions and `SKILL.md` content always come from the connected source. Presentation metadata the raw registry does not carry (difficulty, freshness, task hints, router bullets, curated tags, tools, featured flags) comes from the website API when it is reachable, with a bundled snapshot (`renderer/catalog-meta.json`, generated from `/api/skills`) as the offline fallback. Learning paths come from the registry.

The interface uses fonts and tool logos bundled under `renderer/fonts/` (Montserrat, Orbitron — SIL Open Font License) and `renderer/logos/`, so it works offline and under the add-on CSP.

If neither source is available the add-on says so rather than showing invented content.

## Development

No build step. The renderer is plain HTML, CSS and ES modules.

Read [`docs/GUIDE.md`](docs/GUIDE.md) for the concepts (Vaults, Boxes, buckets), setup, and the contributor rules.

1. Copy this directory somewhere stable.
2. In a development build of Mosaic Companion: **Configuration → Addons → Dev corner → Load unpacked addon…**
3. The **Midskills** tab appears.

Keeps `minAppVersion` 0.1.13 because the companion host patch is also version 0.1.13 — but it must be a host exposing `addonAPI.vault.createBox` and `addonAPI.vault.openBox`. Restart Mosaic after rebuilding the host.

## Roadmap

- `midskill-index` bucket: publish pack metadata for other add-ons to read.
- `loop-draft` reader: suggest packs for a loop draft.
- Reference-file export: fetch and include `references/*.md`.
- Upstream proposal: opt-in Agent Access assignment so delegation to a chosen companion can also happen in one click.

## Licence

MIT. See `LICENSE`.
