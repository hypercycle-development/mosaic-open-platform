# NexiFuse Delegation

A MosAIc add-on that lets anyone delegate a companion **behind
[NexiFuse](https://github.com/nexifuse/nexifuse-sdk)** - the receipt layer for
provable, PHI-blind compliance.

The add-on is the front door, not the engine. Consent decisions and receipts
come from the `nexifuse` MCP server (`@nexifuse/mcp`), a thin adapter over
`@nexifuse/sdk`. This page never re-implements compliance logic and never sees
record bytes.

## What it does

1. **Delegate** - pick a companion, scope a record (subject NXID, draw ID, FHIR
   resource types, purpose), check consent, then open a gated access. The result
   is a record *handle* plus an Attestation proving the access was
   authenticated, consented, minimized and logged. A generated brief tells the
   companion to go through NexiFuse rather than around it.
2. **Attest the work** - bind a derived action to a commitment of its exact
   inputs without revealing them. SHA-256 is computed locally in the page, or a
   keyed commitment (`kc:`) from the operator can be pasted.
3. **Verify** - paste any attestation and get the structured verdict (shape,
   signature, log inclusion, consent, scope, freshness, policy) with a
   pass/fail and reason for every check.
4. **Receipts** - access and action receipts are stored in the add-on's own
   data directory and can be re-verified later.

## Permissions

| Permission    | Why                                                              |
| ------------- | ---------------------------------------------------------------- |
| `agents:read` | List companions to delegate to. Read-only; no credentials.       |
| `mcp:read`    | Discover the NexiFuse MCP server and its tools.                   |
| `mcp:call`    | Call `check_consent`, `request_access`, `attest_action`, `verify`. |

No wallet, no Vault, no main-process code, no network access of its own.

## Setup

Requires Node.js 22+, `@nexifuse/mcp`, and a NexiFuse workspace (`NEXIFUSE_HOME`,
seeded with `nxf demo` for the developer preview). Register the server under
Configuration -> MCP:

```json
{
  "mcpServers": {
    "nexifuse": {
      "command": "nexifuse-mcp",
      "env": { "NEXIFUSE_HOME": "/home/you/.nexifuse" }
    }
  }
}
```

The connection strip in the tab turns green when the four `nexifuse.*` tools are
visible.

## Testing

- The manifest was validated against the application's own validator.
- The renderer flow (consent -> gated access -> local commitment -> attestation
  -> verification -> receipts) was exercised in headless Chromium with a stubbed
  `window.addonAPI`; all four MCP tools were called and no page errors were
  raised.
- The local SHA-256 matches Node's `crypto` implementation on known vectors,
  including Unicode and multi-block inputs.

Not tested against a live production Hub - the NexiFuse preview is local with
synthetic data.

## License

Apache-2.0. See [LICENSE](LICENSE). The NexiFuse SDK, CLI, MCP server and agent
skill remain upstream projects; this add-on consumes them and does not fork
their logic.
