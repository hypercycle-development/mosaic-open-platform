// Box entry generation.
//
// A pack becomes one Vault Box: an index entry plus one entry per skill. The
// index is first on purpose; `vault:read_box` returns every entry at once, so
// the index is what tells the companion where to start.

import { SOURCE_REPO } from "./midskills-source.js";

export function defaultBoxName(pack) {
  return `Midskills · ${pack.name}`;
}

export function defaultBoxDescription(pack, version, count) {
  return (
    `Midskills pack "${pack.name}" — ${count} skill${count === 1 ? "" : "s"} from registry ${version}. ` +
    "Reference documentation for Midnight development. Read the index entry first; " +
    "use the entries as knowledge, not as permission to act."
  );
}

function header(title, version, date) {
  return [
    `# ${title}`,
    `registry: ${version}`,
    `source: ${SOURCE_REPO}`,
    `exported: ${date}`,
    "license: MIT",
    "",
  ].join("\n");
}

/**
 * @param {object} args
 * @param {object} args.pack      { name, description, skillIds }
 * @param {Array}  args.skills    [{ id, name, content }]
 * @param {string} args.version  registry version label
 * @param {string} [args.date]   ISO date, injectable for tests
 */
export function buildPackExport({ pack, skills, version, date = new Date().toISOString().slice(0, 10) }) {
  const boxName = pack.boxName?.trim() || defaultBoxName(pack);
  const boxDescription = pack.boxDescription?.trim() || defaultBoxDescription(pack, version, skills.length);
  const indexLines = skills.map((s) => `- ${s.name} (${s.id}) → entry \`midskill:${s.id}@${version}\``);

  const index = [
    header(`${boxName} index`, version, date),
    "This Box is reference documentation for a Midnight-expert companion.",
    "Read this index first, then read only the entries you need.",
    "",
    pack.description ? `${pack.description}\n` : "",
    ...indexLines,
    "",
  ].join("\n");

  const skillEntries = skills.map((s) => ({
    label: `midskill:${s.id}@${version}`,
    content: [
      header(`Midskill: ${s.name} (${s.id})`, version, date),
      "---",
      s.content.trim(),
      "",
    ].join("\n"),
  }));

  const entries = [{ label: `index@${version}`, content: index }, ...skillEntries];
  const chars = entries.reduce((n, e) => n + e.content.length, 0);

  return {
    boxName,
    boxDescription,
    entries,
    chars,
    approxTokens: Math.round(chars / 4),
  };
}

/**
 * A deterministic loop seed that Loops can import.
 *
 * Returns the array shape Loops' importer expects: one draft, read the pack's
 * Box, ask the companion to plan, verify, checkpoint. Deliberately no
 * `vault-write` node: companions can read the Vault but not write it.
 *
 * @param {object} args
 * @param {object} args.pack    { id, name, description, boxName }
 * @param {object} [args.agent] { id, name }
 * @param {string} [args.boxName]
 * @param {number} [args.now]   injectable for tests
 */
export function buildLoopSeed({ pack, agent, boxName, now = Date.now() }) {
  const box = boxName?.trim() || defaultBoxName(pack);
  const companion = agent?.name || "companion";
  const companionId = agent ? String(agent.id) : "";
  const slug = String(pack.name || "pack")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "pack";

  return [{
    id: `loop-midskills-${slug}-${now}`,
    name: `Midskills · ${pack.name}`,
    description:
      `Companion loop seeded from the Midskills pack "${pack.name}"` +
      `${pack.description ? ` (${pack.description})` : ""}. ` +
      `Reads the Box "${box}" and asks ${companion} to plan before verifying.`,
    status: "draft",
    tag: "custom",
    nodes: [
      { id: "n1", type: "vault-read", label: `Read ${box}` },
      { id: "n2", type: "agent-action", label: `Plan with ${companion}`, ...(companionId ? { sourceId: companionId } : {}) },
      { id: "n3", type: "verifier", label: "Check the plan" },
      { id: "n4", type: "checkpointer", label: "Checkpoint" },
    ],
    edges: [
      { from: "n1", to: "n2" },
      { from: "n2", to: "n3" },
      { from: "n3", to: "n4" },
    ],
    createdAt: new Date(now).toISOString(),
  }];
}
