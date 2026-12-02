"use strict";
// Usage tracking, the richer Profile (stats, a token activity grid that fills in when you open it, insights) and the
// Storage page (how much space models, voice and chats take, with a bar that grows in).

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const tokFmt = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + "B" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : String(Math.round(n)));
const durFmt = (s) => (s >= 3600 ? Math.floor(s / 3600) + "h " + Math.floor((s % 3600) / 60) + "m" : s >= 60 ? Math.floor(s / 60) + "m " + Math.round(s % 60) + "s" : Math.round(s) + "s");

// ---------- preview mock ----------
const inPreview = () => !!window.__mockApi && window.pywebview.api === window.__mockApi; // never true in the real app
if (inPreview() && !api().storage_info) {
  const G = 1e9;
  api().storage_info = async () => ({ ok: true, free: 412 * G, other: 0.2 * G, total: 80.5 * G, folders: [
    { key: "models", label: "Chat models", path: "C:\\Users\\you\\AppData\\Local\\Moku\\models", bytes: 71.3 * G }, { key: "images", label: "Image models", path: "C:\\Users\\you\\AppData\\Local\\Moku\\image-models", bytes: 8.7 * G },
    { key: "voice", label: "Voice", path: "C:\\Users\\you\\AppData\\Local\\Moku\\voice", bytes: 0.27 * G }, { key: "data", label: "Chats and settings", path: "C:\\Users\\you\\AppData\\Roaming\\Moku", bytes: 0.05 * G }],
    models: [{ name: "Huihui-Qwen3.8-27B-abliterated-IQ3_XXS", size: 11.4 * G, path: "a", source: "downloaded" }, { name: "Qwen3.5-9B-abliterated-Q4_K_M", size: 5.6 * G, path: "b", source: "bundled" },
      { name: "qwen2.5-coder-7b-instruct-q4_k_m", size: 4.7 * G, path: "c", source: "downloaded" }, { name: "Qwen3.5-4B-Q4_K_M", size: 2.7 * G, path: "d", source: "downloaded" }, { name: "Phi-3.5-mini-instruct.IQ2_XS", size: 1.15 * G, path: "e", source: "downloaded" }] });
  api().open_storage_folder = async () => true;
}

// ---------- the usage log (kept in your settings, on this PC) ----------
function usage() {
  const s = state.settings;
  // 2.6.x and 2.7.0 could save pretend numbers made for the preview into a real profile: throw those away
  if (s.usage && !inPreview() && (s.usage.demo || (s.usage.longest === 1323 && s.usage.speed && s.usage.speed.n >= 80))) { delete s.usage; save(); }
  if (!s.usage) {
    const est = state.chats.reduce((n, c) => n + c.messages.reduce((k, m) => k + Math.ceil(String(m.content || "").length / 4), 0), 0);
    s.usage = { days: {}, total: est, est: true, longest: 0, modes: {}, agents: {}, speed: { n: 0, sum: 0 } };
    if (inPreview()) demoUsage(s.usage);
  }
  return s.usage;
}
function demoUsage(u) {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const now = new Date();
  for (let i = 0; i < 300; i++) { const d = new Date(now - i * 864e5); if (rnd() < (i < 12 ? 0.8 : 0.22)) { const t = Math.round(2000 + rnd() * rnd() * 900000); u.days[dayKey(d)] = { t, r: 1 + Math.floor(rnd() * 14) }; u.total += t; } }
  u.longest = 1323; u.modes = { high: 58, medium: 22, low: 6, ultramode: 7 }; u.agents = { code: 31, math: 9, researcher: 4 }; u.speed = { n: 80, sum: 80 * 41.5 }; u.est = false; u.demo = true;
}
let usWas = false;
setInterval(() => {
  const g = typeof generating !== "undefined" && generating;
  if (usWas && !g && typeof lastTimings !== "undefined" && lastTimings) {
    const t = (lastTimings.predicted_n || 0) + (lastTimings.prompt_n || 0);
    if (t > 0) {
      const u = usage(), k = dayKey(), d = (u.days[k] = u.days[k] || { t: 0, r: 0 });
      d.t += t; d.r += 1; u.total += t;
      const secs = ((lastTimings.predicted_ms || 0) + (lastTimings.prompt_ms || 0)) / 1000; if (secs > u.longest) u.longest = secs;
      const mk = typeof modeKey === "function" ? modeKey() : "high"; u.modes[mk] = (u.modes[mk] || 0) + 1;
      const c = typeof cur === "function" ? cur() : null; if (c && c.agent) u.agents[c.agent.id] = (u.agents[c.agent.id] || 0) + 1;
      if (lastTimings.predicted_per_second) { u.speed.n++; u.speed.sum += lastTimings.predicted_per_second; }
      u.est = false; save();
    }
  }
  usWas = g;
}, 700);

function usageStats() {
  const u = usage(), keys = Object.keys(u.days).sort();
  const peak = keys.reduce((m, k) => Math.max(m, u.days[k].t), 0);
  let longestRun = 0, run = 0, prev = null;
  keys.forEach((k) => { const t = new Date(k + "T00:00:00"); run = prev && Math.round((t - prev) / 864e5) === 1 ? run + 1 : 1; longestRun = Math.max(longestRun, run); prev = t; });
  let cur = 0; const d = new Date(); if (!u.days[dayKey(d)]) d.setDate(d.getDate() - 1);
  while (u.days[dayKey(d)]) { cur++; d.setDate(d.getDate() - 1); }
  return { total: u.total, peak, longest: u.longest, longestRun, cur };
}

// ---------- the Profile panel, rebuilt ----------
(function upgradeProfile() {
  const p = $("p-profile"); if (!p) return;
  p.classList.add("pf2");
  const grid = p.querySelector(".prof-grid"), head = p.querySelector(".prof-head");
  head.classList.add("pf2-head");
  const stats = document.createElement("div"); stats.className = "pf2-stats"; stats.id = "pf2-stats";
  stats.innerHTML = [["Lifetime tokens", "total"], ["Peak day", "peak"], ["Longest reply", "longest"], ["Longest streak", "longestRun"], ["Current streak", "cur"]]
    .map(([l, k]) => `<div class="pf2-stat"><b data-k="${k}">0</b><span>${l}</span></div>`).join("");
  grid.replaceWith(stats);
  const act = document.createElement("section"); act.className = "pf2-sec"; act.id = "pf2-act";
  act.innerHTML = `<div class="pf2-h"><h4>Token activity</h4><div class="pf2-tabs" id="pf2-tabs" role="tablist"><button data-v="daily" class="on" role="tab">Daily</button><button data-v="weekly" role="tab">Weekly</button><button data-v="cumulative" role="tab">Cumulative</button></div></div>
    <div class="pf2-chart" id="pf2-chart"></div><div class="pf2-months" id="pf2-months"></div><div class="pf2-tip" id="pf2-tip" hidden></div>`;
  const ins = document.createElement("section"); ins.className = "pf2-sec"; ins.id = "pf2-ins";
  ins.innerHTML = `<div class="pf2-h"><h4>Insights</h4></div><div class="pf2-rows" id="pf2-rows"></div>`;
  stats.after(act); act.after(ins);
  $("pf2-tabs").onclick = (e) => { const b = e.target.closest("button[data-v]"); if (!b) return; pfView = b.dataset.v; $("pf2-tabs").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); pfChart(true); };
})();
let pfView = "daily";

function countUp(el, to, fmt, ms = 900) {
  if (reducedMotion() || to === 0) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const f = (now) => { const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 4); el.textContent = fmt(to * e); if (k < 1) requestAnimationFrame(f); else el.textContent = fmt(to); };
  requestAnimationFrame(f);
}
function pfDays() { // the last 53 weeks, oldest first, Sunday-first columns
  const u = usage(), end = new Date(); end.setHours(0, 0, 0, 0);
  const start = new Date(end); start.setDate(start.getDate() - 52 * 7 - end.getDay());
  const cells = []; for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) cells.push({ d: new Date(d), t: (u.days[dayKey(d)] || {}).t || 0 });
  return cells;
}
function level(t, max) { if (!t) return 0; const r = t / max; return r > 0.66 ? 4 : r > 0.33 ? 3 : r > 0.12 ? 2 : 1; }
function pfChart(animate) {
  const box = $("pf2-chart"), months = $("pf2-months"), cells = pfDays(), max = Math.max(1, ...cells.map((c) => c.t));
  box.className = "pf2-chart v-" + pfView; months.hidden = pfView !== "daily";
  if (pfView === "daily") {
    const cols = Math.ceil(cells.length / 7);
    box.style.setProperty("--cols", cols);
    box.innerHTML = cells.map((c, i) => `<i class="hm l${animate ? 0 : level(c.t, max)}" data-l="${level(c.t, max)}" data-i="${i}" style="--c:${Math.floor(i / 7)};--r:${i % 7}"></i>`).join("");
    const ml = []; let lastM = -1, lastCol = -9;
    for (let col = 0; col < cols; col++) { const c = cells[col * 7]; if (c.d.getMonth() !== lastM) { lastM = c.d.getMonth(); if (col - lastCol >= 3) { ml.push([col, c.d.toLocaleString("en", { month: "short" })]); lastCol = col; } } }
    months.style.setProperty("--cols", cols); months.innerHTML = ml.map(([col, m]) => `<span style="grid-column:${col + 1}">${m}</span>`).join("");
    if (animate) requestAnimationFrame(() => requestAnimationFrame(() => box.querySelectorAll(".hm").forEach((e) => { e.classList.remove("l0"); e.classList.add("l" + e.dataset.l); })));
  } else if (pfView === "weekly") {
    const weeks = []; for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7).reduce((n, c) => n + c.t, 0));
    const w = weeks.slice(-26), wm = Math.max(1, ...w);
    box.innerHTML = w.map((t, i) => `<b class="wk" data-t="${t}" data-i="${i}" style="--h:${Math.max(t ? 4 : 1, (t / wm) * 100)}%;--d:${i * 22}ms"></b>`).join("");
    if (animate) { box.classList.add("grow0"); requestAnimationFrame(() => requestAnimationFrame(() => box.classList.remove("grow0"))); }
  } else {
    let acc = 0; const pts = cells.map((c) => (acc += c.t)), top = Math.max(1, acc), W = 530, H = 100;
    const line = pts.map((v, i) => `${((i / (pts.length - 1)) * W).toFixed(1)},${(H - (v / top) * (H - 6) - 3).toFixed(1)}`).join(" ");
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="pfg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--hm)" stop-opacity=".4"/><stop offset="1" stop-color="var(--hm)" stop-opacity="0"/></linearGradient></defs>
      <polygon class="area" points="0,${H} ${line} ${W},${H}" fill="url(#pfg)"/><polyline class="ln" points="${line}" fill="none" stroke="var(--hm)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" pathLength="1"/></svg>`;
    if (animate) { box.classList.add("draw0"); requestAnimationFrame(() => requestAnimationFrame(() => box.classList.remove("draw0"))); }
  }
}
function pfInsights() {
  const u = usage(), st = usageStats();
  const modeTotal = Object.values(u.modes).reduce((a, b) => a + b, 0), top = Object.entries(u.modes).sort((a, b) => b[1] - a[1])[0];
  const nm = (k) => (typeof MODES !== "undefined" && MODES[k] ? MODES[k].label : k);
  const ag = Object.entries(u.agents).sort((a, b) => b[1] - a[1])[0];
  const agName = ag && typeof agentById === "function" ? ((agentById(ag[0]) || {}).name || ag[0]) : "";
  const sp = u.speed.n ? Math.round(u.speed.sum / u.speed.n) : 0;
  const msgs = state.chats.reduce((n, c) => n + c.messages.length, 0);
  const pics = state.chats.reduce((n, c) => n + c.messages.reduce((k, m) => k + (m.kind === "image" ? (m.items || []).length : 0), 0), 0);
  const rows = [
    ["Most used thinking", top && modeTotal ? `${nm(top[0])} · ${Math.round((top[1] / modeTotal) * 100)}%` : "Not enough yet"],
    ["Overdrive", modeTotal ? `${Math.round(((u.modes.ultramode || 0) / modeTotal) * 100)}% of replies` : "Not used yet"],
    ["Favourite agent", agName ? `${agName} · ${ag[1]} replies` : "None yet"],
    ["Average speed", sp ? `${sp} tokens a second` : "Not measured yet"],
    ["Chats", String(state.chats.length)], ["Messages", String(msgs)], ["Pictures made", String(pics)],
  ];
  $("pf2-rows").innerHTML = rows.map(([a, b], i) => `<div class="pf2-row" style="--d:${i * 45}ms"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join("");
}
function pfStatsAnimate() {
  const st = usageStats(), note = usage().est ? "~" : "";
  document.querySelectorAll("#pf2-stats b").forEach((b) => {
    const k = b.dataset.k, v = st[k];
    const fmt = k === "total" || k === "peak" ? (n) => (k === "total" ? note : "") + tokFmt(n) : k === "longest" ? (n) => durFmt(n) : (n) => Math.round(n) + (Math.round(n) === 1 ? " day" : " days");
    countUp(b, v, fmt);
  });
}
const baseOpenPanelPF2 = openPanel;
openPanel = async function (name) {
  const r = baseOpenPanelPF2(name);
  if (name === "profile") {
    const wide = document.getElementById("p-profile"); wide.classList.remove("seen"); void wide.offsetWidth;
    pfStatsAnimate(); pfInsights();
    $("pf2-chart").className = "pf2-chart"; pfChart(true);
    wide.classList.add("seen");
  }
  return r;
};
// a hover read-out for the grid, bars and line
(function () {
  const tip = () => $("pf2-tip");
  document.addEventListener("pointermove", (e) => {
    const t = e.target.closest && e.target.closest(".hm, .wk"); const el = tip(); if (!el) return;
    if (!t) { el.hidden = true; return; }
    let text;
    if (t.classList.contains("hm")) { const c = pfDays()[+t.dataset.i]; text = `${c.d.toLocaleDateString("en", { month: "short", day: "numeric" })} · ${c.t ? tokFmt(c.t) + " tokens" : "no activity"}`; }
    else text = `${tokFmt(+t.dataset.t)} tokens that week`;
    el.textContent = text; el.hidden = false;
    const host = $("pf2-act").getBoundingClientRect(), r = t.getBoundingClientRect();
    el.style.left = Math.max(8, Math.min(host.width - el.offsetWidth - 8, r.left - host.left + r.width / 2 - el.offsetWidth / 2)) + "px"; el.style.top = (r.top - host.top - 34) + "px";
  });
})();

// ---------- the Storage page in Settings ----------
SX_ICONS["Storage"] = '<ellipse cx="12" cy="6" rx="7.5" ry="2.8"/><path d="M4.5 6v6c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6"/><path d="M4.5 12v6c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-6"/>';
SX_ORDER[2][1].splice(SX_ORDER[2][1].indexOf("Updates"), 0, "Storage");
(function buildStorage() {
  const g = document.createElement("div"); g.className = "grp"; g.id = "g-storage";
  g.innerHTML = `<h4>Storage</h4><p class="grp-note">See what takes up space on this PC and manage the model files.</p>
    <div class="grp-card st-card"><div class="st-in"><div class="st-top"><div><b id="st-total">0 GB</b><span id="st-sub"> used by Orlune</span></div><button class="btn" id="st-refresh" type="button">Refresh</button></div>
      <div class="st-bar" id="st-bar" aria-hidden="true"></div><div class="st-legend" id="st-legend"></div></div></div>
    <div class="st-h">Models</div><div class="grp-card st-card"><div class="st-in"><div id="st-models" class="st-models"></div></div></div>
    <div class="st-h">Storage by folder</div><div class="grp-card st-card"><div class="st-in"><div id="st-folders"></div></div></div>`;
  $("p-settings").appendChild(g);
  $("st-refresh").onclick = () => paintStorage(true);
})();
const ST_COLORS = { models: "#4f8cff", images: "#a78bfa", voice: "#2fc9d6", data: "#ffb547", other: "#8b8b95" };
let stSeq = 0;
async function paintStorage(again) {
  const seq = ++stSeq, bar = $("st-bar"); if (!bar) return;
  let r; try { r = await api().storage_info(); } catch (e) { return; }
  if (seq !== stSeq || !r || !r.ok) return;
  const parts = [...r.folders.map((f) => ({ k: f.key, label: f.label, bytes: f.bytes })), { k: "other", label: "Other", bytes: r.other }].filter((p) => p.bytes > 0);
  const total = Math.max(1, parts.reduce((n, p) => n + p.bytes, 0));
  bar.innerHTML = parts.map((p, i) => `<i style="--w:${((p.bytes / total) * 100).toFixed(2)}%;--c:${ST_COLORS[p.k]};--d:${i * 90}ms" title="${esc(p.label)} · ${gb(p.bytes)}"></i>`).join("");
  bar.classList.remove("in"); void bar.offsetWidth; requestAnimationFrame(() => requestAnimationFrame(() => bar.classList.add("in")));
  countUp($("st-total"), r.total, (n) => gb(n));
  $("st-sub").textContent = r.free ? ` used by Orlune · ${gb(r.free)} free on this drive` : " used by Orlune";
  $("st-legend").innerHTML = parts.map((p) => `<span class="lg"><i style="background:${ST_COLORS[p.k]}"></i><span>${esc(p.label)}</span><b>${gb(p.bytes)}</b></span>`).join("");
  const models = [...r.models].filter((m) => m.size > 0).sort((a, b) => b.size - a.size), top = Math.max(1, ...models.map((m) => m.size));
  $("st-models").innerHTML = models.length ? models.map((m, i) => `<div class="st-m" style="--d:${i * 40}ms"><div class="st-mn"><span class="nm" title="${esc(m.name)}">${esc(typeof parseModel === "function" ? parseModel(m.name, m.size).pretty : m.name)}</span><span class="sz">${gb(m.size)}</span><span class="st-slot" data-p="${esc(m.path)}"></span></div><i class="st-mb"><b style="--w:${((m.size / top) * 100).toFixed(1)}%"></b></i></div>`).join("") : `<div class="st-empty">No models yet.</div>`;
  $("st-models").classList.remove("in"); void $("st-models").offsetWidth; requestAnimationFrame(() => requestAnimationFrame(() => $("st-models").classList.add("in")));
  let active = ""; try { active = (await api().list_models()).active || ""; } catch (e) {}
  $("st-models").querySelectorAll(".st-slot").forEach((slot) => {
    const m = models.find((x) => x.path === slot.dataset.p), row = slot.closest(".st-m"), btn = document.createElement("button");
    slot.replaceWith(btn);
    const bundled = m.source === "bundled", inUse = m.path === active;
    holdDelete(btn, { disabled: bundled || inUse, why: bundled ? "This model came with Orlune" : "In use. Switch to another model first.",
      onConfirm: async () => { const ok = await uninstallModel(m, row); if (ok) paintStorage(true); return ok; } });
  });
  $("st-folders").innerHTML = r.folders.map((f) => `<div class="st-f"><div class="fi"><b>${esc(f.label)}</b><span title="${esc(f.path)}">${esc(f.path)}</span></div><span class="fs">${gb(f.bytes)}</span><button class="btn st-open" data-k="${f.key}" type="button">Browse</button></div>`).join("");
  $("st-folders").onclick = (e) => { const b = e.target.closest(".st-open"); if (b) api().open_storage_folder(b.dataset.k); };
}
const baseSxShowST = sxShow;
sxShow = function (name) { baseSxShowST(name); if (name === "Storage" || (name && name.dataset && name.dataset.sx === "Storage")) paintStorage(); };
