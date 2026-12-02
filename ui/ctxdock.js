"use strict";
// Code mode keeps a live context window on the right, always open: how full the model's memory is, split into the system
// prompt, the project (files and command output the agent read), the chat, and the answer. Hover a part to see it, click a
// part to look inside it, and use the second card to try "what if" sizes without touching the chat.

const CD_PARTS = [
  { k: "sys", name: "System prompt", color: "#8b5cf6" },
  { k: "ctx", name: "Project context", color: "#0ea5e9" },
  { k: "hist", name: "Chat history", color: "#10b981" },
  { k: "comp", name: "Completion", color: "#f59e0b" },
];
const CD_PRESETS = [
  ["live", "Live"], ["short", "Short chat"], ["heavy", "Project heavy"], ["long", "Long session"], ["limit", "Near the limit"],
];
const CD_SHAPES = { short: [0.06, 0.05, 0.08, 0.03], heavy: [0.06, 0.52, 0.12, 0.06], long: [0.06, 0.18, 0.55, 0.08], limit: [0.06, 0.4, 0.38, 0.12] };
const CD = { sim: null, preset: "live", sel: null, hover: null, n: 16384, vals: [0, 0, 0, 0], shown: [0, 0, 0, 0] };
const cdTok = (chars) => Math.round(chars / 3.6);
const cdFmt = (n) => Math.round(n).toLocaleString("en-US");

(function buildDock() {
  const main = $("main"); if (!main) return;
  const d = document.createElement("aside"); d.id = "ctx-dock"; d.setAttribute("aria-label", "Context window");
  d.innerHTML = `<section class="cd-card" id="cd-live">
      <div class="cd-top"><div><div class="cd-k">CONTEXT WINDOW</div><span class="cd-chip" id="cd-model"></span></div>
        <div class="cd-stats"><div><em>Utilization</em><b id="cd-util">0%</b></div><div><em>Cost</em><b id="cd-cost">Free</b></div></div></div>
      <div class="cd-count"><b id="cd-used">0</b> of <span id="cd-total">0</span> tokens<span class="cd-simtag" id="cd-simtag" hidden>what if</span></div>
      <div class="cd-bar" id="cd-bar"></div><div class="cd-tip" id="cd-tip" hidden></div>
      <div class="cd-legend" id="cd-legend"></div><div class="cd-detail" id="cd-detail" hidden></div>
    </section>
    <section class="cd-card" id="cd-try"><div class="cd-pills" id="cd-pills"></div><div class="cd-sliders" id="cd-sliders"></div></section>`;
  main.appendChild(d);
  $("cd-pills").innerHTML = CD_PRESETS.map(([k, l]) => `<button type="button" data-p="${k}" class="${k === "live" ? "on" : ""}">${l}</button>`).join("");
  $("cd-pills").onclick = (e) => { const b = e.target.closest("button[data-p]"); if (b) cdPreset(b.dataset.p); };
  $("cd-sliders").innerHTML = CD_PARTS.map((p, i) => `<label class="cd-sl" style="--c:${p.color}"><span class="cd-sh"><i></i>${p.name}<b id="cd-sv${i}">0</b></span><input type="range" min="0" max="16384" step="16" data-i="${i}" aria-label="${p.name} tokens"></label>`).join("");
  $("cd-sliders").addEventListener("input", (e) => {
    const r = e.target.closest("input[data-i]"); if (!r) return;
    if (!CD.sim) CD.sim = CD.vals.slice(); CD.sim[+r.dataset.i] = +r.value; CD.preset = "custom"; cdPills(); cdPaint(true);
  });
  const bar = $("cd-bar");
  bar.addEventListener("pointermove", (e) => { const s = e.target.closest("[data-k]"); cdHover(s ? s.dataset.k : null, e); });
  bar.addEventListener("pointerleave", () => cdHover(null));
  bar.addEventListener("click", (e) => { const s = e.target.closest("[data-k]"); if (s) cdSelect(s.dataset.k); });
  $("cd-legend").addEventListener("pointerover", (e) => { const r = e.target.closest("[data-k]"); cdHover(r ? r.dataset.k : null); });
  $("cd-legend").addEventListener("pointerleave", () => cdHover(null));
  $("cd-legend").addEventListener("click", (e) => { const r = e.target.closest("[data-k]"); if (r) cdSelect(r.dataset.k); });
  setInterval(() => { if (document.body.classList.contains("code-mode")) cdPaint(); }, 1200);
})();

function cdLive() {
  const c = cur(), msgs = c ? c.messages : [], agent = c && c.agent && typeof agentById === "function" ? agentById(c.agent.id) : null;
  let sys = (state.settings.system || "").length + (typeof trainStaticText === "function" ? String(trainStaticText()).length : 0);
  try { if (agent && typeof toolSpec === "function") sys += toolSpec(agent, c.agent.ws).length; } catch (e) {}
  if (typeof houseOn === "function" && houseOn()) sys += houseOn().system.length;
  let ctx = 0, hist = 0, comp = 0;
  msgs.forEach((m, i) => {
    (m.steps || []).forEach((s) => { ctx += String(s.result || "").length + JSON.stringify(s.args || {}).length + 40; });
    const text = String(m.content || ""); const last = i === msgs.length - 1 && m.role === "assistant";
    if (last) comp += text.length + String(m.reasoning || "").length; else hist += text.length + 12;
  });
  return [cdTok(sys), cdTok(ctx), cdTok(hist), cdTok(comp)];
}
function cdPreset(k) {
  CD.preset = k; CD.sim = null;
  if (k !== "live") CD.sim = CD_SHAPES[k].map((f) => Math.round((f * CD.n) / 16) * 16);
  cdPills(); cdPaint(true);
}
function cdPills() { $("cd-pills").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.p === CD.preset)); }
function cdHover(k, e) {
  CD.hover = k; const bar = $("cd-bar"), tip = $("cd-tip");
  bar.classList.toggle("hov", !!k); $("cd-legend").classList.toggle("hov", !!k);
  document.querySelectorAll("#ctx-dock [data-k]").forEach((x) => x.classList.toggle("hot", x.dataset.k === k));
  if (!k) { tip.hidden = true; return; }
  const i = CD_PARTS.findIndex((p) => p.k === k), v = k === "free" ? Math.max(0, CD.n - CD.vals.reduce((a, b) => a + b, 0)) : CD.vals[i], name = k === "free" ? "Free" : CD_PARTS[i].name;
  tip.textContent = `${name} · ${cdFmt(v)} tokens · ${((v / CD.n) * 100).toFixed(1)}% of the window`; tip.hidden = false;
  if (e) { const r = bar.getBoundingClientRect(); tip.style.left = Math.max(0, Math.min(r.width - tip.offsetWidth, e.clientX - r.left - tip.offsetWidth / 2)) + "px"; }
}
function cdSelect(k) { CD.sel = CD.sel === k ? null : k; cdDetail(); document.querySelectorAll("#cd-legend .cd-row").forEach((r) => r.classList.toggle("sel", r.dataset.k === CD.sel)); }
function cdDetail() {
  const d = $("cd-detail"), k = CD.sel; if (!k || k === "free") { d.hidden = true; return; }
  const c = cur(), msgs = c ? c.messages : [], i = CD_PARTS.findIndex((p) => p.k === k); let html = "";
  const clip = (t, n) => esc(String(t).replace(/\s+/g, " ").trim().slice(0, n));
  if (CD.sim) html = `<p>This is a made-up size from the sliders below. Pick Live to see your real chat.</p>`;
  else if (k === "sys") { const a = c && c.agent && agentById(c.agent.id); let t = ""; try { if (a) t = toolSpec(a, c.agent.ws); } catch (e) {} html = `<p>What the model is told before you say anything: its instructions and the tools it can use.</p><pre>${clip(t || state.settings.system, 320)}…</pre>`; }
  else if (k === "ctx") { const steps = msgs.flatMap((m) => m.steps || []); html = steps.length ? `<p>Files and command output the agent pulled in:</p>` + steps.slice(-8).map((s) => `<div class="cd-li"><span>${esc(s.name)}${s.args && (s.args.path || s.args.command) ? " · " + clip(s.args.path || s.args.command, 30) : ""}</span><b>${cdFmt(cdTok(String(s.result || "").length))}</b></div>`).join("") : `<p>Nothing yet. Files and command output the agent reads will show up here.</p>`; }
  else if (k === "hist") html = msgs.length > 1 ? `<p>The messages before the latest answer:</p>` + msgs.slice(0, -1).slice(-6).map((m) => `<div class="cd-li"><span>${m.role === "user" ? "You" : "Orlune"} · ${clip(m.content, 34)}</span><b>${cdFmt(cdTok(String(m.content || "").length))}</b></div>`).join("") : `<p>Nothing yet. Each message you send stays in the window.</p>`;
  else { const l = msgs[msgs.length - 1], r = l && l.role === "assistant" ? cdTok(String(l.reasoning || "").length) : 0, a = l && l.role === "assistant" ? cdTok(String(l.content || "").length) : 0; html = `<p>The latest answer.</p><div class="cd-li"><span>Thinking</span><b>${cdFmt(r)}</b></div><div class="cd-li"><span>Answer</span><b>${cdFmt(a)}</b></div>`; }
  d.innerHTML = `<div class="cd-dh"><i style="background:${CD_PARTS[i].color}"></i><b>${CD_PARTS[i].name}</b><button type="button" id="cd-dx" aria-label="Close">${fxSvg("close", 12)}</button></div>${html}`;
  d.hidden = false; $("cd-dx").onclick = () => cdSelect(k);
}
let cdLastSig = "";
function cdPaint(force) {
  if (!$("ctx-dock") || !document.body.classList.contains("code-mode")) return;
  const n = (typeof nCtx !== "undefined" && nCtx) || 16384; CD.n = n;
  const live = cdLive(); CD.vals = CD.sim ? CD.sim.slice() : live;
  const used = CD.vals.reduce((a, b) => a + b, 0), free = Math.max(0, n - used), pct = Math.min(100, (used / n) * 100);
  const sig = [n, ...CD.vals, CD.sim ? 1 : 0, CD.sel].join(",");
  if (!force && sig === cdLastSig) return; cdLastSig = sig;
  const m = (typeof lastStatus !== "undefined" && lastStatus && lastStatus.model) || "";
  $("cd-model").innerHTML = `${fxSvg("model", 13)}<span>${esc(m ? parseModel(m, 0).pretty : "No model")} · ${n >= 1000 ? Math.round(n / 1024) + "k" : n}</span>`;
  $("cd-util").textContent = Math.round(pct) + "%"; $("cd-util").className = pct > 90 ? "bad" : pct > 75 ? "warn" : "";
  $("cd-used").textContent = cdFmt(used); $("cd-total").textContent = cdFmt(n); $("cd-simtag").hidden = !CD.sim;
  const tot = Math.max(n, used);
  $("cd-bar").innerHTML = CD_PARTS.map((p, i) => `<i data-k="${p.k}" style="width:${(CD.vals[i] / tot) * 100}%;background:${p.color}" class="${CD.hover === p.k ? "hot" : ""}"></i>`).join("");
  $("cd-legend").innerHTML = CD_PARTS.map((p, i) => `<div class="cd-row${CD.sel === p.k ? " sel" : ""}" data-k="${p.k}" tabindex="0" role="button"><i style="background:${p.color}"></i><span>${p.name}</span><b>${cdFmt(CD.vals[i])}</b></div>`).join("") +
    `<div class="cd-row free" data-k="free"><i></i><span>Free</span><b>${cdFmt(free)}</b></div>`;
  CD_PARTS.forEach((p, i) => { const r = document.querySelector(`#cd-sliders input[data-i="${i}"]`); if (r) { r.max = String(n); if (document.activeElement !== r) r.value = CD.vals[i]; r.style.setProperty("--pct", (CD.vals[i] / n) * 100 + "%"); } $(`cd-sv${i}`).textContent = cdFmt(CD.vals[i]); });
  cdDetail();
}
const baseRenderAllCD = renderAll; renderAll = function () { baseRenderAllCD(); cdPaint(true); };
new MutationObserver(() => cdPaint(true)).observe(document.body, { attributes: true, attributeFilter: ["class"] });
