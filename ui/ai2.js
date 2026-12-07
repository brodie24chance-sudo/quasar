"use strict";
// Quick-ask hotkeys (Ctrl+Alt+Q with copied text, Ctrl+Alt+S about the screen), asking about the screen from inside
// Orlune, and MCP tool servers for agents (every call approved unless you trust that server).

if (!api().mcp_list) { // preview mock
  let servers = [{ name: "github", command: "npx -y @modelcontextprotocol/server-github", trust: false, enabled: true, status: "ready", error: "",
    tools: [{ name: "search_repositories", description: "Search GitHub repositories", params: ["query"], schema: { type: "object", properties: { query: { type: "string" } } } }] }];
  Object.assign(api(), {
    mcp_list: async () => servers, mcp_add: async (n, c) => (servers.push({ name: n, command: c, trust: false, enabled: true, status: "error", error: "Could not start it", tools: [] }), { ok: false, error: "Could not start it" }),
    mcp_remove: async (n) => ((servers = servers.filter((s) => s.name !== n)), true), mcp_restart: async () => ({ ok: true }), mcp_trust: async (n, t) => { const s = servers.find((x) => x.name === n); if (s) s.trust = t; return true; },
    mcp_call: async (s, t, a) => ({ ok: true, text: "result from " + t + " " + JSON.stringify(a) }),
    screen_capture: async () => ({ ok: false, error: "No screen in the preview" }), hotkeys_status: async () => ({ quick: true, screen: true }),
  });
}

// ---------- quick ask and screen ask ----------
async function attachPng(b64, name) {
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const file = new File([bytes], name || "screen.png", { type: "image/png" });
  if (IMG.mode) setImageMode(false);
  await addImageFile(file);
}
function freshChat() { const c = cur(); if (!c || c.messages.length || c.agent) newChat(); closePanels(); }
async function quickAsk(text) {
  if (generating) return toast("Wait for the reply to finish first");
  freshChat();
  const i = $("input");
  if (text && text.trim()) { i.value = "About this:\n\n" + text.trim().slice(0, 20000) + "\n\n"; autosize(); }
  i.focus(); i.setSelectionRange(i.value.length, i.value.length);
  toast(text && text.trim() ? "Copied text added. Type your question." : "Ask anything");
}
async function screenAsk(png) {
  if (generating) return toast("Wait for the reply to finish first");
  if (!png) { const r = await api().screen_capture(true); if (!r.ok) return toast(r.error || "Could not capture the screen"); png = r.png; }
  freshChat();
  await attachPng(png, "screen.png");
  const i = $("input"); i.value = "What's on my screen? "; autosize(); i.focus(); i.setSelectionRange(i.value.length, i.value.length);
  toast("Screenshot attached. Change the question if you like, then send.");
}
window.onHotkey = (p) => { if (!p) return; if (p.kind === "quick") quickAsk(p.text || ""); else if (p.kind === "screen") screenAsk(p.png); };

// ---------- MCP tool servers -> agent tools ----------
const MCP_MAP = {};
const mcpKey = (server, tool) => ("mcp_" + server + "_" + tool).replace(/[^A-Za-z0-9_]/g, "_").slice(0, 60);
async function refreshMcp() {
  let list = []; try { list = await api().mcp_list() || []; } catch (e) {}
  Object.keys(MCP_MAP).forEach((k) => { delete MCP_MAP[k]; delete TOOL_INFO[k]; });
  const keys = [];
  list.filter((s) => s.status === "ready").forEach((s) => s.tools.forEach((t) => {
    const k = mcpKey(s.name, t.name); keys.push(k);
    MCP_MAP[k] = { server: s.name, tool: t.name, trust: s.trust };
    const props = (t.schema && t.schema.properties) || {}, req = (t.schema && t.schema.required) || [];
    const argDesc = Object.entries(props).slice(0, 12).map(([n, v]) => `${n}${req.includes(n) ? "" : "?"}: ${v.type || "any"}${v.description ? " (" + String(v.description).slice(0, 80) + ")" : ""}`).join(", ");
    TOOL_INFO[k] = { label: `${t.name} (${s.name})`, sig: `${k}(${Object.keys(props).slice(0, 12).join(", ")})`, desc: `${(t.description || "a tool from " + s.name).slice(0, 300)}${argDesc ? " Arguments: " + argDesc + "." : ""}` };
  }));
  let ag = BUILTIN_AGENTS.find((a) => a.id === "mcp");
  if (keys.length && !ag) {
    ag = { id: "mcp", name: "Connected tools", color: "#2fc9d6", builtin: true, tools: [], mode: "high", steps: 12,
      about: "Uses the tool servers you connected in Settings (MCP). You approve each tool call.",
      instructions: "You help the user with the external tools that are connected to Orlune. Choose the right tool, call it with correct arguments as a JSON object, read the result and continue until the task is done. Explain what you are about to do before a tool call that changes anything." };
    BUILTIN_AGENTS.push(ag);
  }
  if (ag) ag.tools = keys.slice();
  if (!keys.length && ag) BUILTIN_AGENTS.splice(BUILTIN_AGENTS.indexOf(ag), 1);
  paintMcp(list);
  return list;
}
async function approveTool(node, label, args, server) {
  return new Promise((resolve) => {
    const box = document.createElement("div"); box.className = "approve";
    box.innerHTML = `<div><b>${esc(node._agent.name)}</b> wants to use <b>${esc(label)}</b>:</div><pre class="cmd">${esc(JSON.stringify(args, null, 2)).slice(0, 4000)}</pre>
      <label class="row small" style="gap:8px;color:var(--sub)"><input type="checkbox" class="trust"> Always allow tools from ${esc(server)}</label>
      <div class="acts"><button class="btn go ok">Allow</button><button class="btn no">Deny</button></div>`;
    node.querySelector(".body").appendChild(box); scrollDown(true);
    box.querySelector(".ok").onclick = async () => { if (box.querySelector(".trust").checked) { await api().mcp_trust(server, true); refreshMcp(); } box.remove(); resolve(true); };
    box.querySelector(".no").onclick = () => { box.remove(); resolve(false); };
    node._deny = () => { box.remove(); resolve(false); };
  });
}
const baseRunToolMcp = runTool;
runTool = async function (node, m, call, ws) {
  const info = MCP_MAP[call.name];
  if (info && node._agent.tools.includes(call.name)) {
    const args = call.args && typeof call.args === "object" ? call.args : {};
    if (!info.trust) { const ok = await approveTool(node, TOOL_INFO[call.name].label, args, info.server); if (!ok) return "The user denied this tool call. Do not try it again; explain or ask instead."; }
    const r = await api().mcp_call(info.server, info.tool, args);
    return (r.ok ? "" : "Error: ") + clip(String(r.text || ""), 6000);
  }
  return baseRunToolMcp(node, m, call, ws);
};
const baseStepLabelMcp = typeof stepDetail === "function" ? stepDetail : null;

// ---------- Plugins / MCPs: a folder card with the logos of what is connected (offline: a coloured tile with the initials) ----------
const MCP_BRAND = { github: "#24292f", gitlab: "#fc6d26", figma: "#a259ff", notion: "#2b2b2b", slack: "#4a154b", postgres: "#336791", sqlite: "#0f80cc", filesystem: "#3b82f6", roblox: "#e2231a", puppeteer: "#40b5a4", playwright: "#2ead33", fetch: "#6366f1", memory: "#8b5cf6", brave: "#fb542b", google: "#4285f4", stripe: "#635bff", linear: "#5e6ad2", sentry: "#362d59", docker: "#2496ed", blender: "#ea7600" };
function mcpTile(name, size = 40) {
  const key = String(name).toLowerCase(), hit = Object.keys(MCP_BRAND).find((k) => key.includes(k));
  let hue = 0; for (const c of key) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  const bg = hit ? MCP_BRAND[hit] : `hsl(${hue} 55% 42%)`;
  const words = String(name).replace(/[_-]+/g, " ").trim().split(/\s+/), ini = ((words[0] || "?")[0] + (words.length > 1 ? words[1][0] : (words[0] || "")[1] || "")).toUpperCase();
  return `<span class="mcp-tile" style="--s:${size}px;background:${bg}" aria-hidden="true">${esc(ini)}</span>`;
}
function mcpFolder(list) {
  const tilt = [-14, -5, 5, 14, 22], shown = list.slice(0, 5);
  const icons = shown.map((s, i) => `<span class="pf-ic" style="left:${20 + i * 58}px;transform:rotate(${tilt[i] || 0}deg)">${mcpTile(s.name, 64)}</span>`).join("");
  const chips = list.length ? list.slice(0, 8).map((s) => `<span class="pf-chip">${esc(mcpPretty(s.name))}</span>`).join("") + (list.length > 8 ? `<span class="pf-chip">+${list.length - 8}</span>` : "") : '<span class="pf-chip dim">Nothing connected yet</span>';
  const tools = list.reduce((n, s) => n + (s.status === "ready" ? s.tools.length : 0), 0);
  return `<div class="pf"><div class="pf-back"></div><div class="pf-icons">${icons}</div><div class="pf-front"><h5>Connected</h5><div class="pf-chips">${chips}</div>
    <div class="pf-logos">${list.slice(0, 6).map((s) => mcpTile(s.name, 22)).join("")}</div><div class="pf-meta">${list.length} connection${list.length === 1 ? "" : "s"} · ${tools} tool${tools === 1 ? "" : "s"}</div></div></div>`;
}
// ---------- settings: Plugins / MCPs ----------
function paintMcp(list) {
  const el = $("mcp-list"); if (!el) return;
  const fo = $("mcp-folder"); if (fo) fo.innerHTML = mcpFolder(list);
  el.innerHTML = list.length ? list.map((s) => `<div class="mem-i mcp-i">${mcpTile(s.name, 34)}<span class="mcp-main"><b>${esc(s.name)}</b> <span class="mcp-st ${s.status}">${s.status === "ready" ? s.tools.length + " tool" + (s.tools.length === 1 ? "" : "s") : esc(s.status)}</span>
      <span class="dim small mcp-cmd" title="${esc(s.command)}">${esc(s.command)}</span>${s.error ? `<span class="mcp-err">${esc(s.error).slice(0, 200)}</span>` : ""}</span>
      <span class="sch-acts"><label class="row small" title="Run this server's tools without asking each time"><input type="checkbox" data-a="trust" data-n="${esc(s.name)}" ${s.trust ? "checked" : ""}> Always allow</label>
      <button class="btn" data-a="restart" data-n="${esc(s.name)}">Restart</button><button class="fc-ico" data-a="del" data-n="${esc(s.name)}" title="Remove">${svgI('<path d="M6 6l12 12M18 6 6 18"/>', 14)}</button></span></div>`).join("")
    : '<p class="dim small" style="margin:0">No tool servers yet.</p>';
  el.querySelectorAll("[data-a]").forEach((b) => (b[b.type === "checkbox" ? "onchange" : "onclick"] = async () => {
    const n = b.dataset.n;
    if (b.dataset.a === "trust") await api().mcp_trust(n, b.checked);
    else if (b.dataset.a === "del") { if (!confirmInline(b, "Remove?")) return; await api().mcp_remove(n); }
    else if (b.dataset.a === "restart") { b.textContent = "Starting…"; const r = await api().mcp_restart(n); if (!r.ok) toast(r.error || "Could not start it"); }
    refreshMcp();
  }));
}
// two-click confirm inside the page (dialogs are not used)
function confirmInline(btn, label) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = "1"; const old = btn.innerHTML; btn.innerHTML = `<span style="font-size:.75em;padding:0 4px">${label}</span>`;
  setTimeout(() => { delete btn.dataset.armed; btn.innerHTML = old; }, 2500);
  return false;
}
(function () {
  const card = settingsGroup("Plugins / MCPs", "Plugins and MCP tool servers give agents new abilities, like GitHub, databases or other apps. Each server is a program on your PC that you add here; the Connected tools agent can use them, and you approve each call unless you tick Always allow.");
  card.innerHTML = `<div id="mcp-folder"></div><div id="mcp-list" class="mem-list"></div>
    <div class="sched-form"><input id="mcp-name" class="upd-src" placeholder="Name, e.g. github" spellcheck="false">
      <input id="mcp-cmd" class="upd-src" placeholder="Command that starts it, e.g. npx -y @modelcontextprotocol/server-filesystem C:\\Users\\you\\Documents" spellcheck="false">
      <div class="sch-row"><button class="btn" id="mcp-add">Add tool server</button><span class="dim small" id="mcp-msg"></span></div></div>`;
  $("mcp-add").onclick = async () => {
    const n = $("mcp-name").value.trim(), c = $("mcp-cmd").value.trim();
    if (!n || !c) return toast("Give it a name and the command that starts it");
    $("mcp-msg").textContent = "Starting it…";
    const r = await api().mcp_add(n, c, false);
    $("mcp-msg").textContent = r.ok ? "Connected." : r.denied ? r.error : "Added, but it did not start: " + (r.error || "");
    if (r.ok) { $("mcp-name").value = ""; $("mcp-cmd").value = ""; }
    refreshMcp();
  };
  setTimeout(refreshMcp, 1500); setInterval(refreshMcp, 30000);
})();

// ---------- palette and a composer button for the screen ----------
(function () {
  const b = document.createElement("button"); b.id = "screen-btn"; b.className = "pill icon"; b.title = "Ask about your screen (Ctrl+Alt+S from anywhere)";
  b.innerHTML = svgI('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', 15);
  b.onclick = () => screenAsk();
  ($("files-btn") || $("attach-btn")).after(b);
})();
const basePaletteActionsAI2 = paletteActions;
paletteActions = function () {
  const A = basePaletteActionsAI2(), act = (label, hint, fn) => A.push({ label, hint, run: fn, kind: "action" });
  act("Ask about my screen", "Ctrl+Alt+S", () => screenAsk());
  act("Quick question about copied text", "Ctrl+Alt+Q", async () => quickAsk(await navigator.clipboard?.readText?.().catch(() => "") || ""));
  act("Open Plugins / MCPs", "Settings", () => { openPanel("settings"); setTimeout(() => $("mcp-list")?.scrollIntoView({ block: "center" }), 200); });
  return A;
};
