/** Shared loop shapes for the Loops add-on. */

export interface LoopNode {
  id: string;
  type: 'vault-read' | 'vault-write' | 'agent-action' | 'mcp-call' | 'checkpointer' | 'verifier';
  label: string;
  sourceId?: string;
}

export interface LoopEdge {
  from: string;
  to: string;
}

export interface Loop {
  id: string;
  name: string;
  description: string;
  status: 'draft' | 'running' | 'paused' | 'error';
  tag: 'graph-created' | 'custom';
  nodes: LoopNode[];
  edges: LoopEdge[];
  createdAt: string;
}
