"use strict";
// Thinking modes (Low to ULTRAMODE), the context side rail, PC specs and recommended models.

// ---------- preview mock ----------
if (!api().pc_specs) {
  Object.assign(api(), {
    pc_specs: async () => ({ cpu: "AMD Ryzen 7 7700X 8-Core Processor", cores: 16, ram: 34359738368, gpu: "Intel(R) Arc(TM) B580 Graphics", vram: 12706643968, tier: "Strong: 7 to 14B models run fast on your graphics card" }),
    recommendations: async () => ({ profile: { coder: true }, models: [
      { id: "qwen25-coder-7b", name: "Qwen2.5 Coder 7B", use: "code", size: 4.68e9, about: "Trained mainly on code. Writes, explains and fixes code well; weaker at general chat.", fit: ["great", "Runs fully on your graphics card"], why: ["You use Orlune a lot for code"], for_you: true, installed: false, download: null },
      { id: "qwen35-4b", name: "Qwen3.5 4B", use: "fast", size: 2.74e9, about: "Half the size of BODDA-1 and about twice as fast.", fit: ["great", "Runs fully on your graphics card"], why: ["Quicker replies when you don't need the big model"], for_you: false, installed: false, download: null }] }),
    rec_get: async () => ({ ok: true }), rec_cancel: async () => true, set_turbo: async () => ({ reloading: false }),
  });
}

// ---------- thinking modes ----------
const MODES = {
  low:       { label: "Low",       think: false, max: 2048,  note: "", desc: "No thinking. Fastest replies." },
  medium:    { label: "Medium",    think: true,  max: 4096,  note: "Keep your reasoning short and focused.", desc: "Thinks briefly first." },
  high:      { label: "High",      think: true,  max: 8192,  note: "Reason carefully before you answer.", desc: "Thinks properly. Good default." },
  ultra:     { label: "Ultra",     think: true,  max: 12288, note: "Think step by step, thoroughly. Consider other approaches and check your answer for mistakes before you reply.", desc: "Thinks long and checks itself." },
  ultramode: { label: "ULTRAMODE", think: true,  max: 12288, note: "Think step by step, thoroughly. Consider other approaches and check your answer for mistakes before you reply.", desc: "Ultra thinking + speed boost. About 2.5x faster when rewriting code or text you pasted; slower for everything else.", turbo: true },
};
const curMode = () => MODES[state.settings.mode] || (state.settings.think === false ? MODES.low : MODES.high);
const modeKey = () => (MODES[state.settings.mode] ? state.settings.mode : state.settings.think === false ? "low" : "high");
function modeThink() { return curMode().think; }
function modeMax() { return Math.max(+state.settings.max_tokens || 0, curMode().max); }
function modeNote() { return curMode().note; }

(function buildModePicker() {
  const t = $("think-toggle"); t.hidden = true; t.classList.add("gone");
  const wrap = document.createElement("div"); wrap.className = "sel";
  wrap.innerHTML = `<button id="mode-btn" class="pill mode" title="How hard Orlune thinks (Ctrl+T cycles)"></button><div id="mode-menu" class="menu" hidden></div>`;
  t.after(wrap);
  $("mode-btn").onclick = (e) => { e.stopPropagation(); const m = $("mode-menu"); m.hidden = !m.hidden; if (!m.hidden) paintModeMenu(); };
  document.addEventListener("click", (e) => { if (!e.target.closest("#mode-menu") && !e.target.closest("#mode-btn")) $("mode-menu").hidden = true; });
})();
function paintModeMenu() {
  const k = modeKey();
  $("mode-menu").innerHTML = Object.entries(MODES).map(([id, m]) =>
    `<button class="mi mode-${id} ${id === k ? "on" : ""}" data-id="${id}"><span>${m.label}</span><span class="meta">${esc(m.desc)}</span></button>`).join("");
  $("mode-menu").querySelectorAll("button").forEach((b) => (b.onclick = () => { $("mode-menu").hidden = true; setMode(b.dataset.id); }));
}
async function setMode(id) {
  const was = modeKey(); state.settings.mode = id; state.settings.think = MODES[id].think; save(); paintMode();
  if (!!MODES[id].turbo !== !!MODES[was].turbo) {
    const r = await api().set_turbo(!!MODES[id].turbo);
    if (r.reloading) await waitReady(MODES[id].turbo ? "Engaging ULTRAMODE" : "Leaving ULTRAMODE");
  }
  if (id === "ultramode") { Mascot.emote("happy", 12); toast("ULTRAMODE engaged"); } else toast(MODES[id].label + " thinking");
}
function paintMode() {
  const k = modeKey(), b = $("mode-btn");
  b.textContent = k === "ultramode" ? "ULTRAMODE" : "Think: " + MODES[k].label;
  b.className = "pill mode m-" + k;
  document.body.classList.toggle("ultra", k === "ultramode");
}
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "t") {
    e.preventDefault(); e.stopImmediatePropagation();
    const ks = Object.keys(MODES); setMode(ks[(ks.indexOf(modeKey()) + 1) % ks.length]);
  }
}, true);
window.toggleThink = () => setMode(modeKey() === "low" ? "high" : "low");

// ULTRAMODE status words
const ULTRA_WORDS = ["Overclocking neurons", "Going plaid", "Redlining", "Full send", "Maximum overdrive", "Engaging warp", "Unlimited power", "Hyperthreading thoughts", "Turbo engaged", "Breaking the sound barrier"];
if (typeof THINK_WORDS !== "undefined") {
  const baseActHead = actHead;
  actHead = function (node, m, live) {
    baseActHead(node, m, live);
    if (live && m.ultra) node.querySelector(".act-w").textContent = ULTRA_WORDS[Math.floor(Date.now() / 1800) % ULTRA_WORDS.length];
    node.querySelector(".act").classList.toggle("ultra", !!m.ultra);
  };
  const baseUpdateAi = updateAi;
  updateAi = function (node, m) { if (generating && node.classList.contains("streaming") && !m.t0 && modeKey() === "ultramode") m.ultra = true; baseUpdateAi(node, m); };
}

// ---------- context rail (docked on the right) ----------
(function buildRail() {
  const rail = $("p-usage"); rail.className = "rail"; rail.querySelector("[data-close]").onclick = () => toggleRail(false);
  $("app").appendChild(rail);
  const pc = document.createElement("div"); pc.className = "sec";
  pc.innerHTML = `<div class="sec-h">Your PC</div><div class="kv"><span>Graphics</span><b id="pc-gpu">scanning…</b></div><div class="kv"><span>Video memory</span><b id="pc-vram">-</b></div><div class="kv"><span>Memory</span><b id="pc-ram">-</b></div><div class="kv"><span>Processor</span><b id="pc-cpu">-</b></div><p class="sub small" id="pc-tier" style="margin:8px 0 0"></p>`;
  rail.appendChild(pc);
  const btn = document.createElement("button"); btn.className = "x"; btn.id = "rail-btn"; btn.title = "Context window (Ctrl+U)"; btn.textContent = "Context";
  $("top").appendChild(btn); btn.onclick = () => toggleRail();
  const want = (() => { try { return localStorage.getItem("rail"); } catch (e) { return null; } })();
  toggleRail(want ? want === "1" : innerWidth >= 1250, true);
})();
function toggleRail(on, quiet) {
  on = on === undefined ? !document.body.classList.contains("railon") : on;
  document.body.classList.toggle("railon", on);
  if (!quiet) try { localStorage.setItem("rail", on ? "1" : "0"); } catch (e) {}
  if (on) refreshUsage();
}
const baseOpenPanel = openPanel;
openPanel = function (name) { if (name === "usage") return toggleRail(); baseOpenPanel(name); };
let usageTimer = null;
const baseRefreshUsage = refreshUsage;
refreshUsage = function () { clearTimeout(usageTimer); usageTimer = setTimeout(() => { if (lastStatus.state !== "paused") baseRefreshUsage(); }, 350); };
(function () { const s = $("p-usage").querySelector(".sec"); const m = document.createElement("div"); m.className = "kv"; m.innerHTML = `<span>Thinking</span><b id="u-mode"></b>`; s.appendChild(m); })();
setInterval(() => { const e = $("u-mode"); if (e) e.textContent = MODES[modeKey()].label; }, 1000);

// ---------- PC specs ----------
const GiB = 1024 ** 3;
async function loadSpecs(rescan) {
  const s = await api().pc_specs(rescan); if (!s) return;
  $("pc-gpu").textContent = s.gpu || "none found"; $("pc-vram").textContent = s.vram ? (s.vram / GiB).toFixed(0) + " GB" : "-";
  $("pc-ram").textContent = (s.ram / GiB).toFixed(0) + " GB"; $("pc-cpu").textContent = (s.cpu || "").replace(/\(R\)|\(TM\)|CPU|Processor/g, "").replace(/\s+/g, " ").trim();
  $("pc-tier").textContent = s.tier || "";
  const h = $("pc-head"); if (h) h.innerHTML = `<b>Your PC</b> · ${esc(s.gpu || "no graphics card found")}${s.vram ? " · " + (s.vram / GiB).toFixed(0) + " GB video" : ""} · ${(s.ram / GiB).toFixed(0)} GB memory<br><span>${esc(s.tier || "")}</span>`;
}

// ---------- recommended models (Browse tab) ----------
(function () {
  const head = document.createElement("div"); head.id = "pc-head"; head.className = "pchead";
  $("p-models").insertBefore(head, $("p-models").querySelector(".tabs"));
  const rec = document.createElement("div"); rec.id = "rec"; rec.className = "rec";
  $("tab-web").insertBefore(rec, $("tab-web").firstChild);
})();
let recPoll = null;
async function refreshRec() {
  const { models } = await api().recommendations(), el = $("rec"); let busy = false;
  el.innerHTML = `<div class="sec-h">Picked for you and this PC</div>`;
  models.forEach((m) => {
    const d = document.createElement("div"); d.className = "card src" + (m.for_you ? " foryou" : "");
    const dl = m.download, pct = dl && dl.total ? Math.floor((dl.done / dl.total) * 100) : 0;
    if (dl && dl.active) busy = true;
    d.innerHTML = `<div class="row1"><span class="nm">${esc(m.name)}${m.for_you ? ' <span class="tagv">for you</span>' : ""}</span><span class="badge">${gb(m.size)}</span></div>
      <div class="sub small">${esc(m.about)}</div>${m.why.length ? `<div class="small why">${esc(m.why.join(" · "))}</div>` : ""}<div>${fitTag(m.fit)}</div>` +
      (dl && dl.active ? `<div class="dl-bar"><i style="width:${pct}%"></i></div><div class="row1"><span class="sub small">${gb(dl.done)} / ${gb(dl.total)}${dl.note ? " · " + esc(dl.note) : ""}</span><button class="btn stop cx">Cancel</button></div>`
       : `<div class="acts">${m.installed ? '<span class="sub small">installed, find it in My models</span>' : '<button class="btn go get">Download</button>'}${dl && dl.error ? `<span class="msg-err small">${esc(dl.error)}</span>` : ""}</div>`);
    d.querySelector(".get")?.addEventListener("click", async () => { await api().rec_get(m.id); Mascot.set("work"); refreshRec(); });
    d.querySelector(".cx")?.addEventListener("click", () => api().rec_cancel(m.id));
    el.appendChild(d);
  });
  clearTimeout(recPoll);
  if (busy) recPoll = setTimeout(() => { if ($("p-models").classList.contains("on")) refreshRec(); }, 1000);
  else if (!generating) Mascot.set("idle");
}
const baseSetTab2 = setTab;
setTab = function (name) { baseSetTab2(name); if (name === "web") refreshRec(); };
const baseOpenPanel2 = openPanel;
openPanel = function (name) { baseOpenPanel2(name); if (name === "models") loadSpecs(false); };

// ---------- startup ----------
paintMode();
// the speed boost is an engine option: make sure it matches the saved mode (no reload if it already does)
(async () => { if (modeKey() === "ultramode") { const r = await api().set_turbo(true); if (r.reloading) await waitReady("Engaging ULTRAMODE"); } })();
loadSpecs(false);
setTimeout(() => loadSpecs(false), 8000); // the first scan runs in the background
(async () => { const s = await api().get_status(); if (s.notice) { toast(s.notice); setTimeout(() => toast(s.notice), 2300); } })();
setInterval(async () => { if (generating) return; const s = await api().get_status(); if (s.notice) { toast(s.notice); Mascot.emote("confused", 16); } }, 4000);

// line icons for the sidebar
(function () {
  const I = {
    new: '<path d="M12 5v14M5 12h14"/>',
    models: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9h6v6H9z"/>',
    train: '<path d="M4 19V5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2zM4 17h16"/>',
    usage: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 8 8h-8z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${I[k]}</svg>`;
  const nc = $("new-chat"); nc.innerHTML = svg("new") + "<span>New chat</span><kbd>^N</kbd>";
  document.querySelectorAll(".nav[data-open]").forEach((b) => { const k = b.dataset.open; if (I[k]) b.insertAdjacentHTML("afterbegin", svg(k)); });
})();
