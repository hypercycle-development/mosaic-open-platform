/**
 * Validate untrusted loop JSON (pasted or read from a file) into the Loop
 * shape before it reaches the canvas.
 *
 * A loop draft can come from another add-on, a companion, or a hand-edited
 * file. Treat it as data: check types, bounds and graph references, never
 * evaluate it. Duplicate ids are skipped rather than merged, so an import can
 * never overwrite an existing loop.
 */

import type { Loop, LoopEdge, LoopNode } from '../types/loop';

export const LOOP_NODE_TYPES = [
  'vault-read',
  'vault-write',
  'agent-action',
  'mcp-call',
  'checkpointer',
  'verifier',
] as const;

const LOOP_STATUSES = ['draft', 'running', 'paused', 'error'] as const;
const LOOP_TAGS = ['graph-created', 'custom'] as const;
const MAX_IMPORT_LOOPS = 50;
const MAX_IMPORT_NODES = 200;
const MAX_IMPORT_EDGES = 400;

/** The id becomes `draft-<id>` in the loop-drafts bucket, so it has to survive
 * ITEM_ID_PATTERN there. */
const LOOP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,120}$/;

export type ImportResult =
  | { ok: true; loops: Loop[]; skipped: string[] }
  | { ok: false; error: string };

export function validateLoopDrafts(value: unknown, existingIds: Set<string>): ImportResult {
  const rows = Array.isArray(value) ? value : [value];
  if (rows.length === 0) return { ok: false, error: 'Nothing to import.' };
  if (rows.length > MAX_IMPORT_LOOPS) {
    return { ok: false, error: `Too many loops (${rows.length}); the limit is ${MAX_IMPORT_LOOPS}.` };
  }

  const out: Loop[] = [];
  const skipped: string[] = [];
  const seen = new Set(existingIds);

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: `Loop ${i + 1} is not an object.` };
    }
    const r = raw as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id.trim() : '';
    if (!id) return { ok: false, error: `Loop ${i + 1} has no id.` };
    if (!LOOP_ID_PATTERN.test(id)) {
      return { ok: false, error: `Loop id "${id}" has characters the loop-drafts bucket refuses.` };
    }
    if (seen.has(id)) {
      skipped.push(id);
      continue;
    }

    const name = typeof r.name === 'string' ? r.name.trim() : '';
    if (!name) return { ok: false, error: `Loop ${id} has no name.` };

    const nodesRaw = Array.isArray(r.nodes) ? r.nodes : null;
    if (!nodesRaw || nodesRaw.length === 0) return { ok: false, error: `Loop ${id} has no nodes.` };
    if (nodesRaw.length > MAX_IMPORT_NODES) {
      return { ok: false, error: `Loop ${id} has more than ${MAX_IMPORT_NODES} nodes.` };
    }

    const nodeIds = new Set<string>();
    const nodes: LoopNode[] = [];
    for (const n of nodesRaw) {
      if (!n || typeof n !== 'object' || Array.isArray(n)) {
        return { ok: false, error: `Loop ${id}: a node is not an object.` };
      }
      const nr = n as Record<string, unknown>;
      const nodeId = typeof nr.id === 'string' ? nr.id.trim() : '';
      const type = String(nr.type ?? '');
      const label = typeof nr.label === 'string' ? nr.label.trim() : '';
      if (!nodeId) return { ok: false, error: `Loop ${id}: a node has no id.` };
      if (nodeIds.has(nodeId)) return { ok: false, error: `Loop ${id}: duplicate node id "${nodeId}".` };
      if (!LOOP_NODE_TYPES.includes(type as (typeof LOOP_NODE_TYPES)[number])) {
        return { ok: false, error: `Loop ${id}: unknown node type "${type}".` };
      }
      if (!label) return { ok: false, error: `Loop ${id}: node "${nodeId}" has no label.` };
      nodeIds.add(nodeId);
      nodes.push({
        id: nodeId,
        type: type as LoopNode['type'],
        label,
        ...(typeof nr.sourceId === 'string' ? { sourceId: nr.sourceId } : {}),
      });
    }

    const edgesRaw = Array.isArray(r.edges) ? r.edges : [];
    if (edgesRaw.length > MAX_IMPORT_EDGES) {
      return { ok: false, error: `Loop ${id} has more than ${MAX_IMPORT_EDGES} edges.` };
    }
    const edges: LoopEdge[] = [];
    for (const e of edgesRaw) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) {
        return { ok: false, error: `Loop ${id}: an edge is not an object.` };
      }
      const er = e as Record<string, unknown>;
      const from = typeof er.from === 'string' ? er.from : '';
      const to = typeof er.to === 'string' ? er.to : '';
      if (!nodeIds.has(from) || !nodeIds.has(to)) {
        return { ok: false, error: `Loop ${id}: edge ${from || '?'} → ${to || '?'} references a missing node.` };
      }
      edges.push({ from, to });
    }

    const status = LOOP_STATUSES.includes(String(r.status) as (typeof LOOP_STATUSES)[number])
      ? (r.status as Loop['status'])
      : 'draft';
    const tag = LOOP_TAGS.includes(String(r.tag) as (typeof LOOP_TAGS)[number])
      ? (r.tag as Loop['tag'])
      : 'custom';
    const createdAt = typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : new Date().toISOString();

    out.push({
      id,
      name,
      description: typeof r.description === 'string' ? r.description : '',
      status,
      tag,
      nodes,
      edges,
      createdAt,
    });
    seen.add(id);
  }

  return { ok: true, loops: out, skipped };
}
