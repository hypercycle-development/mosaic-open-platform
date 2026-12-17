/* NexiFuse Delegation - add-on renderer.
 *
 * The only bridge to MosAIc is window.addonAPI. The NexiFuse engine is never
 * re-implemented here: every compliance decision and every receipt comes from
 * the `nexifuse` MCP server (@nexifuse/mcp), which is a thin adapter over
 * @nexifuse/sdk. This page is the front door, not the engine.
 */
(() => {
  "use strict";

  const api = window.addonAPI;
  const $ = (id) => document.getElementById(id);

  const state = {
    ctx: null,
    agents: [],
    servers: [],
    nxfServer: null,
    nxfTools: [],
    receipts: [],
    lastCompanion: null,
  };

  // ---------------------------------------------------------------------------
  // DOM helper - every value goes through textContent, never innerHTML.
  // ---------------------------------------------------------------------------

  function h(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key === "dataset") Object.assign(node.dataset, value);
      else if (key.startsWith("on") && typeof value === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key === "hidden") node.hidden = Boolean(value);
      else node.setAttribute(key, value === true ? "" : String(value));
    }
    for (const child of children.flat(Infinity)) {
      if (child == null || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  const text = (value) => (value == null ? "" : String(value));

  function shortDid(did) {
    if (!did) return "unknown";
    return did.length > 24 ? `${did.slice(0, 14)}…${did.slice(-6)}` : did;
  }

  function fmtTime(iso) {
    const date = iso ? new Date(iso) : new Date();
    if (Number.isNaN(date.getTime())) return text(iso);
    return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  }

  function errMessage(err) {
    if (err && api && typeof api.parseError === "function") {
      const parsed = api.parseError(err);
      if (parsed && parsed.message) return parsed.message;
    }
    return (err && err.message) || String(err);
  }

  // ---------------------------------------------------------------------------
  // Toast + busy button
  // ---------------------------------------------------------------------------

  let toastTimer = null;

  function toast(message, kind = "info") {
    const node = $("toast");
    node.textContent = message;
    node.className = `toast show ${kind}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      node.className = "toast";
    }, 4500);
  }

  async function busy(button, task) {
    const label = button.textContent;
    button.disabled = true;
    button.classList.add("busy");
    try {
      return await task();
    } finally {
      button.disabled = false;
      button.classList.remove("busy");
      button.textContent = label;
    }
  }

  // ---------------------------------------------------------------------------
  // MCP bridge
  // ---------------------------------------------------------------------------

  function unwrapToolResult(result) {
    const content = Array.isArray(result && result.content) ? result.content : [];
    const first = content.find((item) => item && item.type === "text" && typeof item.text === "string");
    const raw = first ? first.text : "";
    if (result && result.isError) throw new Error(raw || "The NexiFuse tool returned an error.");
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }

  async function callNxf(tool, args) {
    if (!state.nxfServer) {
      throw new Error("NexiFuse MCP server is not connected. See Setup below.");
    }
    const result = await api.mcp.callTool(state.nxfServer, `nexifuse.${tool}`, args || {});
    return unwrapToolResult(result);
  }

  async function discover() {
    state.servers = await api.mcp.listServers();
    state.nxfServer = null;
    state.nxfTools = [];
    for (const server of state.servers) {
      if (server.connected === false) continue;
      try {
        const tools = await api.mcp.listTools(server.id);
        if ((tools || []).some((tool) => tool && tool.name === "nexifuse.verify")) {
          state.nxfServer = server.id;
          state.nxfTools = tools;
          return;
        }
      } catch {
        // A server that cannot list tools is simply not the NexiFuse one.
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Persistence (add-on-scoped files, no permission needed)
  // ---------------------------------------------------------------------------

  async function loadReceipts() {
    try {
      const raw = await api.files.read("receipts.json");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async function saveReceipts() {
    try {
      await api.files.write("receipts.json", JSON.stringify(state.receipts, null, 2));
    } catch (err) {
      toast(`Could not save receipts: ${errMessage(err)}`, "error");
    }
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  function renderConnection() {
    const box = $("connection");
    box.replaceChildren();
    if (state.nxfServer) {
      box.append(
        h("span", { class: "dot ok" }),
        h("span", {}, h("strong", {}, "NexiFuse connected"), ` · ${state.nxfServer} · ${state.nxfTools.length} tools`),
      );
    } else {
      box.append(
        h("span", { class: "dot warn" }),
        h("span", {}, h("strong", {}, "NexiFuse MCP not connected"), " · the engine runs as an MCP server"),
        h(
          "button",
          {
            class: "ghost small",
            type: "button",
            onclick: () => $("setup").scrollIntoView({ behavior: "smooth", block: "start" }),
          },
          "Setup",
        ),
      );
    }
  }

  function renderAgents() {
    const select = $("companion");
    select.replaceChildren();
    if (!state.agents.length) {
      select.append(h("option", { value: "" }, "No companions configured"));
      return;
    }
    for (const agent of state.agents) {
      const label = agent.model ? `${agent.name} · ${agent.model}` : agent.name;
      select.append(h("option", { value: String(agent.id) }, label));
    }
  }

  function renderConsent(result) {
    const out = $("consentOut");
    out.replaceChildren();
    if (!result || typeof result !== "object") return;
    const allowed = Boolean(result.allowed);
    const reasons = Array.isArray(result.reasons) ? result.reasons : [];
    out.append(
      h(
        "div",
        { class: `verdict ${allowed ? "ok" : "deny"}` },
        h(
          "div",
          { class: "verdict-head" },
          h("span", { class: `pill ${allowed ? "ok" : "deny"}` }, allowed ? "consent allowed" : "consent denied"),
          h(
            "span",
            { class: "muted small" },
            allowed ? "The companion may proceed under this scope." : "Fail closed: do not read, infer, or work around it.",
          ),
        ),
        reasons.length ? h("ul", {}, ...reasons.map((reason) => h("li", {}, text(reason)))) : null,
      ),
    );
  }

  function renderHandle(handle) {
    const out = $("handleOut");
    out.replaceChildren();
    if (!handle) return;
    out.append(
      h(
        "div",
        { class: "handle" },
        h("span", { class: "handle-label" }, "record handle"),
        h("code", {}, `draw ${text(handle.drawId)}${handle.recordType ? ` · ${handle.recordType}` : ""}`),
        h("span", { class: "muted small" }, handle.note || "content stays on the Hub"),
      ),
    );
  }

  function renderVerdict(container, verdict) {
    container.replaceChildren();
    const ok = Boolean(verdict && verdict.ok);
    const checks = Array.isArray(verdict && verdict.checks) ? verdict.checks : [];
    const reasons = Array.isArray(verdict && verdict.reasons) ? verdict.reasons : [];
    container.append(
      h(
        "div",
        { class: `verdict ${ok ? "ok" : "deny"}` },
        h(
          "div",
          { class: "verdict-head" },
          h("span", { class: `pill ${ok ? "ok" : "deny"}` }, ok ? "verified" : "not verified"),
          h("span", { class: "muted small" }, verdict && verdict.decision ? `decision: ${verdict.decision}` : ""),
        ),
        checks.length
          ? h(
              "ul",
              { class: "checks" },
              ...checks.map((check) => {
                const cls = check.ok ? "ok" : check.severity === "optional" ? "warn" : "deny";
                return h(
                  "li",
                  { class: cls },
                  h("span", { class: "check-name" }, text(check.name)),
                  h("span", { class: "check-mark" }, check.ok ? "pass" : "fail"),
                  h("span", { class: "check-reason" }, text(check.reason)),
                );
              }),
            )
          : null,
        reasons.length
          ? h("div", { class: "reasons" }, h("strong", {}, "Reasons"), h("ul", {}, ...reasons.map((reason) => h("li", {}, text(reason)))))
          : null,
      ),
    );
  }

  function addReceipt(entry) {
    const attestation = entry.attestation || {};
    const id = attestation.id || `local-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    state.receipts.unshift({ ...entry, id, at: new Date().toISOString() });
    state.receipts = state.receipts.slice(0, 100);
    saveReceipts();
    renderReceipts();
  }

  function receiptCard(receipt) {
    const attestation = receipt.attestation || {};
    const verdictBox = h("div", { class: "stack" });
    const jsonBox = h("pre", { class: "json", hidden: true }, JSON.stringify(attestation, null, 2));

    const verifyBtn = h(
      "button",
      {
        class: "secondary small",
        type: "button",
        onclick: () =>
          busy(verifyBtn, async () => {
            try {
              const verdict = await callNxf("verify", { attestation });
              renderVerdict(verdictBox, verdict);
            } catch (err) {
              toast(errMessage(err), "error");
            }
          }),
      },
      "Verify",
    );

    const jsonBtn = h(
      "button",
      {
        class: "ghost small",
        type: "button",
        onclick: () => {
          jsonBox.hidden = !jsonBox.hidden;
          jsonBtn.textContent = jsonBox.hidden ? "JSON" : "Hide JSON";
        },
      },
      "JSON",
    );

    const removeBtn = h(
      "button",
      {
        class: "ghost small danger",
        type: "button",
        onclick: () => {
          state.receipts = state.receipts.filter((item) => item.id !== receipt.id);
          saveReceipts();
          renderReceipts();
        },
      },
      "Remove",
    );

    const drawId = receipt.drawId != null ? receipt.drawId : attestation.resource && attestation.resource.drawId;
    const purpose = receipt.purpose || attestation.purpose;

    return h(
      "article",
      { class: "receipt" },
      h(
        "div",
        { class: "receipt-top" },
        h("span", { class: `pill kind ${receipt.kind || ""}` }, receipt.kind === "access" ? "gated access" : "attested action"),
        h("strong", {}, `draw ${text(drawId)} · ${text(purpose)}`),
        h("span", { class: "muted small push" }, fmtTime(receipt.at)),
      ),
      h(
        "div",
        { class: "receipt-meta" },
        h("span", {}, "companion: ", h("strong", {}, (receipt.companion && receipt.companion.name) || "unassigned")),
        h("span", {}, "actor: ", h("code", {}, shortDid(attestation.actor && attestation.actor.did))),
        h("span", {}, "receipt: ", h("code", {}, attestation.id || receipt.id)),
      ),
      receipt.task ? h("p", { class: "task" }, receipt.task) : null,
      h("div", { class: "actions tight" }, verifyBtn, jsonBtn, removeBtn),
      verdictBox,
      jsonBox,
    );
  }

  function renderReceipts() {
    const box = $("receipts");
    box.replaceChildren();
    if (!state.receipts.length) {
      box.append(h("p", { class: "empty" }, "No receipts yet. Delegate a companion or attest an action and it lands here."));
      return;
    }
    for (const receipt of state.receipts) box.append(receiptCard(receipt));
  }

  // ---------------------------------------------------------------------------
  // Delegation form
  // ---------------------------------------------------------------------------

  function readDelegation() {
    const subject = $("subject").value.trim();
    const drawId = Number($("drawId").value);
    const purpose = $("purpose").value;
    const recordType = $("recordType").value.trim();
    const scope = $("scope")
      .value.split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const task = $("task").value.trim();
    const companionId = $("companion").value;
    const companion = state.agents.find((agent) => String(agent.id) === companionId) || null;

    if (!/^did:[a-z0-9]+:.+/i.test(subject)) throw new Error("Subject must be a DID, e.g. did:nxid:…");
    if (!Number.isInteger(drawId) || drawId <= 0) throw new Error("Draw ID must be a positive integer.");
    if (!scope.length) throw new Error("Scope needs at least one FHIR resource type (e.g. Observation).");

    return { subject, drawId, purpose, recordType, scope, task, companion };
  }

  function buildBrief(delegation) {
    const companion = (delegation.companion && delegation.companion.name) || "companion";
    return [
      "Delegation brief · NexiFuse",
      `Companion: ${companion}`,
      `Task: ${delegation.task || "(no task text)"}`,
      "",
      `Record: drawId ${delegation.drawId}${delegation.recordType ? ` (${delegation.recordType})` : ""}`,
      `Subject: ${delegation.subject}`,
      `Purpose: ${delegation.purpose} · Scope: ${delegation.scope.join(", ")}`,
      "",
      "Operating contract:",
      "1. Call nexifuse.check_consent before reasoning over the record. If allowed is false, stop and report why.",
      "2. Obtain record content only through nexifuse.request_access. Never paste record contents into chat or any external destination.",
      "3. Attest anything you derive with nexifuse.attest_action and an inputs commitment (kc: preferred; sha256: only when the inputs cannot be guessed).",
      "4. Stop for write, grant, revoke or break-glass: they need a signed approval from a human reviewer.",
      "5. If in doubt, fail closed. A denied access is a successful safety outcome.",
      "6. Do not claim compliance unless nexifuse.verify(attestation).ok is true.",
    ].join("\n");
  }

  async function copyText(value) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      const area = document.createElement("textarea");
      area.value = value;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      try {
        return document.execCommand("copy");
      } finally {
        area.remove();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Local SHA-256 (the webview is not guaranteed a secure context for SubtleCrypto)
  // ---------------------------------------------------------------------------

  const SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  function sha256Hex(input) {
    const bytes = new TextEncoder().encode(input);
    const length = bytes.length;
    const padded = new Uint8Array(Math.ceil((length + 9) / 64) * 64);
    padded.set(bytes);
    padded[length] = 0x80;
    const view = new DataView(padded.buffer);
    const bitLength = length * 8;
    view.setUint32(padded.length - 8, Math.floor(bitLength / 4294967296));
    view.setUint32(padded.length - 4, bitLength >>> 0);

    let h0 = 0x6a09e667;
    let h1 = 0xbb67ae85;
    let h2 = 0x3c6ef372;
    let h3 = 0xa54ff53a;
    let h4 = 0x510e527f;
    let h5 = 0x9b05688c;
    let h6 = 0x1f83d9ab;
    let h7 = 0x5be0cd19;
    const rotr = (value, bits) => (value >>> bits) | (value << (32 - bits));
    const w = new Uint32Array(64);

    for (let offset = 0; offset < padded.length; offset += 64) {
      for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4);
      for (let i = 16; i < 64; i += 1) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0;
      let b = h1;
      let c = h2;
      let d = h3;
      let e = h4;
      let f = h5;
      let g = h6;
      let hh = h7;
      for (let i = 0; i < 64; i += 1) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        hh = g;
        g = f;
        f = e;
        e = (d + t1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0;
      h1 = (h1 + b) >>> 0;
      h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0;
      h5 = (h5 + f) >>> 0;
      h6 = (h6 + g) >>> 0;
      h7 = (h7 + hh) >>> 0;
    }

    return [h0, h1, h2, h3, h4, h5, h6, h7].map((word) => word.toString(16).padStart(8, "0")).join("");
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  async function onConsent() {
    const delegation = readDelegation();
    const result = await callNxf("check_consent", {
      subject: delegation.subject,
      drawId: delegation.drawId,
      purpose: delegation.purpose,
      scope: delegation.scope,
    });
    renderConsent(result);
    if (result && result.allowed) toast("Consent allows this scope.", "ok");
    else toast("Consent denied - the companion must stop.", "error");
    return result;
  }

  async function onRequest() {
    const delegation = readDelegation();
    const result = await callNxf("request_access", {
      subject: delegation.subject,
      drawId: delegation.drawId,
      purpose: delegation.purpose,
      scope: delegation.scope,
      ...(delegation.recordType ? { recordType: delegation.recordType } : {}),
    });
    if (!result || !result.attestation) throw new Error("The NexiFuse server returned no attestation.");

    state.lastCompanion = delegation.companion;
    renderHandle(result.recordHandle);
    addReceipt({
      kind: "access",
      attestation: result.attestation,
      companion: delegation.companion,
      task: delegation.task,
      purpose: delegation.purpose,
      drawId: delegation.drawId,
      subject: delegation.subject,
    });

    $("attestDrawId").value = String(delegation.drawId);
    $("attestPurpose").value = delegation.purpose;
    toast("Gated access opened. The companion acts under this receipt.", "ok");
  }

  async function onCopyBrief() {
    const delegation = readDelegation();
    const brief = buildBrief(delegation);
    const copied = await copyText(brief);
    const out = $("briefOut");
    out.textContent = brief;
    out.hidden = false;
    toast(copied ? "Brief copied - hand it to the companion." : "Clipboard blocked; select the brief below and copy it.", copied ? "ok" : "error");
  }

  async function onHash() {
    const input = $("attestInput").value;
    if (!input.trim()) throw new Error("Paste the inputs first.");
    const digest = sha256Hex(input);
    $("inputsHash").value = `sha256:${digest}`;
    toast("sha256 commitment computed locally. Prefer kc: when your operator holds a commitment key.", "ok");
  }

  async function onAttest() {
    const action = $("attestAction").value;
    const drawId = Number($("attestDrawId").value);
    const purpose = $("attestPurpose").value;
    const inputsHash = $("inputsHash").value.trim();
    const subject = $("subject").value.trim();
    const scope = $("scope")
      .value.split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    if (!Number.isInteger(drawId) || drawId <= 0) throw new Error("Draw ID must be a positive integer.");
    if (!/^(kc|sha256):[0-9a-f]{64}$/.test(inputsHash)) {
      throw new Error("Inputs commitment must look like kc:<64 hex> or sha256:<64 hex>.");
    }

    const attestation = await callNxf("attest_action", {
      action,
      drawId,
      purpose,
      inputsHash,
      ...(subject ? { subject } : {}),
      ...(scope.length ? { scope } : {}),
    });

    addReceipt({
      kind: "action",
      attestation,
      companion: state.lastCompanion,
      task: $("task").value.trim(),
      purpose,
      drawId,
      subject,
    });
    toast("Action attested.", "ok");
  }

  async function onVerifyPaste() {
    const raw = $("verifyInput").value.trim();
    if (!raw) throw new Error("Paste an attestation first.");
    let attestation;
    try {
      attestation = JSON.parse(raw);
    } catch {
      throw new Error("That is not valid JSON.");
    }
    const verdict = await callNxf("verify", { attestation });
    renderVerdict($("verifyOut"), verdict);
    toast(verdict && verdict.ok ? "Attestation verified." : "Attestation did not verify.", verdict && verdict.ok ? "ok" : "error");
  }

  // ---------------------------------------------------------------------------
  // Wire-up + boot
  // ---------------------------------------------------------------------------

  function wire() {
    $("btnConsent").addEventListener("click", (event) =>
      busy(event.currentTarget, async () => {
        try {
          await onConsent();
        } catch (err) {
          toast(errMessage(err), "error");
        }
      }),
    );
    $("btnRequest").addEventListener("click", (event) =>
      busy(event.currentTarget, async () => {
        try {
          await onRequest();
        } catch (err) {
          toast(errMessage(err), "error");
        }
      }),
    );
    $("btnCopyBrief").addEventListener("click", (event) =>
      busy(event.currentTarget, async () => {
        try {
          await onCopyBrief();
        } catch (err) {
          toast(errMessage(err), "error");
        }
      }),
    );
    $("btnHash").addEventListener("click", (event) =>
      busy(event.currentTarget, async () => {
        try {
          await onHash();
        } catch (err) {
          toast(errMessage(err), "error");
        }
      }),
    );
    $("btnAttest").addEventListener("click", (event) =>
      busy(event.currentTarget, async () => {
        try {
          await onAttest();
        } catch (err) {
          toast(errMessage(err), "error");
        }
      }),
    );
    $("btnVerifyPaste").addEventListener("click", (event) =>
      busy(event.currentTarget, async () => {
        try {
          await onVerifyPaste();
        } catch (err) {
          toast(errMessage(err), "error");
        }
      }),
    );
    $("btnClearReceipts").addEventListener("click", () => {
      if (!state.receipts.length) return;
      if (!window.confirm("Remove every stored receipt? This cannot be undone.")) return;
      state.receipts = [];
      saveReceipts();
      renderReceipts();
    });
  }

  async function boot() {
    state.ctx = await api.init();

    const [agents, receipts] = await Promise.all([
      api.agents.list().catch(() => []),
      loadReceipts(),
    ]);
    state.agents = Array.isArray(agents) ? agents : [];
    state.receipts = receipts;

    await discover().catch(() => {
      state.servers = [];
      state.nxfServer = null;
      state.nxfTools = [];
    });

    renderAgents();
    renderConnection();
    renderReceipts();
    wire();
  }

  boot().catch((err) => toast(errMessage(err), "error"));
})();
