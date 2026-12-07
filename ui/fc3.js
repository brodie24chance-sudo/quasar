"use strict";
// Knowing what is happening: speed under each reply, a context bar under the message box, graphics memory in the
// top bar, and one Downloads panel with pause and resume.

if (!api().gpu_status) { // preview mock
  let dl = [{ id: "hf", label: "Qwen3-Coder-30B-A3B-Instruct-Q4_K_M", done: 6.2e9, total: 18.6e9, speed: 24e6, active: true, finished: false, paused: false, error: "" },
    { id: "vision", label: "Image reading for BODDA-1", done: 9.2e8, total: 9.2e8, speed: 0, active: false, finished: true, paused: false, error: "" }];
  Object.assign(api(), {
    gpu_status: async () => ({ ok: true, used: 7.4e9 + Math.random() * 2e8, total: 12.7e9 }),
    downloads_list: async () => { dl.forEach((d) => { if (d.active) d.done = Math.min(d.total, d.done + d.speed); }); return dl; },
    download_pause: async (id) => { const d = dl.find((x) => x.id === id); if (d) { d.active = false; d.paused = true; } return true; },
    download_resume: async (id) => { const d = dl.find((x) => x.id === id); if (d) { d.active = true; d.paused = false; } return { ok: true }; },
    download_forget: async (id) => { dl = dl.filter((x) => x.id !== id); return true; },
  });
}
const GB = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : Math.max(0, Math.round(b / 1e6)) + " MB");

// ---------- speed under each finished reply ----------
const baseUpdateAiK = updateAi;
updateAi = function (node, m) {
  baseUpdateAiK(node, m);
  const acts = node.querySelector(":scope .body > .msg-acts"); if (!acts) return;
  let k = acts.querySelector(".k-speed");
  const secsTaken = m.t0 && m.tEnd ? (m.tEnd - m.t0) / 1000 : 0;
  const txt = m.stats && +m.stats.tps ? `${m.stats.tps} tokens/s · ${m.stats.n} tokens · ${secsTaken ? secsTaken.toFixed(1) + " s" : ""}` : secsTaken ? `${secsTaken.toFixed(1)} s` : "";
  if (!txt) { if (k) k.remove(); return; }
  if (!k) { k = document.createElement("span"); k.className = "k-speed"; acts.appendChild(k); }
  k.textContent = txt.replace(/ · $/, "");
  k.title = "How fast this reply was written";
};

// ---------- context bar under the message box ----------
(function () {
  const bar = document.createElement("div"); bar.id = "ctxbar"; bar.innerHTML = '<i></i>';
  const hint = document.createElement("button"); hint.id = "ctxhint"; hint.hidden = true; hint.textContent = "This chat is almost out of memory. Start a new chat";
  hint.onclick = () => { newChat(); $("input").focus(); };
  $("box").appendChild(bar); $("box").after(hint);
  const paint = () => {
    const p = parseFloat($("ctx").style.getPropertyValue("--p")) || 0;
    bar.firstChild.style.width = Math.min(100, p) + "%";
    bar.classList.toggle("warn", p >= 80); bar.classList.toggle("full", p >= 95);
    bar.title = `Context used: ${Math.round(p)}%`;
    const c = cur(); hint.hidden = !(p >= 85 && c && c.messages.length);
  };
  const baseRefresh = refreshUsage;
  refreshUsage = async function () { await baseRefresh.apply(this, arguments); paint(); };
  new MutationObserver(paint).observe($("ctx"), { attributes: true, attributeFilter: ["style"] });
  paint();
})();

// ---------- GPU, CPU, RAM and SSD in the top bar, one chip, one colour each ----------
(function () {
  const chip = document.createElement("button"); chip.id = "gpu-chip"; chip.className = "chip"; chip.hidden = true;
  chip.title = "Live performance (click to open)";
  chip.innerHTML = ["gpu", "cpu", "ram", "ssd"].map((k) => `<span class="g-m g-${k}" hidden><span class="g-t"></span><i class="g-bar"><b></b></i></span>`).join("");
  chip.onclick = () => openPanel("usage");
  $("chip").replaceWith(chip);
  const old = $("chip") || null;
  const gb = (n) => n / 1073741824;
  function set(k, text, f, full) {
    const m = chip.querySelector(".g-" + k); m.hidden = false; chip.hidden = false;
    m.querySelector(".g-t").innerHTML = `<em>${k.toUpperCase()}</em>${text}`; m.querySelector(".g-bar b").style.width = Math.round(Math.min(1, f) * 100) + "%";
    m.classList.toggle("warn", f >= 0.92); m.title = full;
  }
  async function tick() {
    if (document.hidden) return;
    try { const s = await api().gpu_status(); if (s && s.ok && s.total) set("gpu", gb(s.used).toFixed(1), s.used / s.total, `Graphics memory: ${gb(s.used).toFixed(1)} of ${gb(s.total).toFixed(0)} GB`); } catch (e) {}
    try {
      const p = await api().perf_status(); if (!p) return;
      if (p.cpu != null) set("cpu", p.cpu + "%", p.cpu / 100, `Processor: ${p.cpu}% busy`);
      if (p.ram_total) set("ram", gb(p.ram_used).toFixed(1), p.ram_used / p.ram_total, `Memory: ${gb(p.ram_used).toFixed(1)} of ${gb(p.ram_total).toFixed(0)} GB`);
      if (p.disk_total) set("ssd", Math.round((p.disk_used / p.disk_total) * 100) + "%", p.disk_used / p.disk_total, `Drive: ${gb(p.disk_total - p.disk_used).toFixed(0)} GB free of ${gb(p.disk_total).toFixed(0)} GB`);
    } catch (e) {}
  }
  setTimeout(tick, 600); setInterval(tick, 3000);
  // the old chip showed "GPU" / "CPU": keep that information in the tooltip
  const baseSetChipK = setChip;
  setChip = function (s) {
    const hold = document.createElement("span"); hold.id = "chip"; hold.hidden = true; if (!$("chip")) document.body.appendChild(hold);
    baseSetChipK(s); chip.title = `Running on ${s.mode || "?"} · click for live performance`;
  };
})();

// ---------- Downloads: one place for every download, with pause and resume ----------
(function () {
  const btn = document.createElement("button"); btn.id = "dl-btn"; btn.className = "chip"; btn.hidden = true;
  btn.innerHTML = svgI('<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>', 13) + '<span>Downloads</span>';
  $("gpu-chip").before(btn);
  const pop = document.createElement("div"); pop.id = "dl-pop"; pop.hidden = true;
  pop.innerHTML = '<div class="dp-h">Downloads</div><div id="dl-items"></div>';
  document.body.appendChild(pop);
  let items = [], open = false;
  const place = () => { const r = btn.getBoundingClientRect(); pop.style.top = r.bottom + 8 + "px"; pop.style.right = Math.max(12, innerWidth - r.right) + "px"; };
  btn.onclick = (e) => { e.stopPropagation(); open = !open; pop.hidden = !open; if (open) { place(); paint(); } };
  document.addEventListener("click", (e) => { if (open && !pop.contains(e.target)) { open = false; pop.hidden = true; } });
  function paint() {
    const list = $("dl-items");
    if (!items.length) { list.innerHTML = '<p class="dp-empty">No downloads.</p>'; return; }
    list.innerHTML = items.map((d) => {
      const pct = d.total ? Math.floor((d.done / d.total) * 100) : 0;
      const state = d.finished ? "Done" : d.active ? `${GB(d.done)} of ${GB(d.total)}${d.speed ? " · " + (d.speed / 1e6).toFixed(1) + " MB/s" : ""}` : d.paused ? `Paused at ${pct}%` : d.error ? d.error : `${pct}%`;
      const acts = d.finished ? `<button data-a="forget" title="Remove from the list">Clear</button>`
        : d.active ? `<button data-a="pause">Pause</button>`
        : `<button data-a="resume">${d.paused ? "Resume" : "Retry"}</button><button data-a="forget">Clear</button>`;
      return `<div class="dp-i${d.finished ? " done" : ""}${d.error && !d.paused ? " bad" : ""}" data-id="${esc(d.id)}"><div class="dp-row"><b title="${esc(d.label)}">${esc(d.label)}</b><span class="dp-acts">${acts}</span></div>
        <div class="dp-bar"><i style="width:${d.finished ? 100 : pct}%"></i></div><div class="dp-s">${esc(state)}</div></div>`;
    }).join("");
    list.querySelectorAll("button[data-a]").forEach((b) => (b.onclick = async (e) => {
      e.stopPropagation(); const id = b.closest(".dp-i").dataset.id, a = b.dataset.a;
      const r = a === "pause" ? await api().download_pause(id) : a === "resume" ? await api().download_resume(id) : await api().download_forget(id);
      if (r && r.ok === false && r.error) toast(r.error);
      poll();
    }));
  }
  async function poll() {
    try { items = await api().downloads_list() || []; } catch (e) { return; }
    const live = items.filter((d) => d.active), paused = items.filter((d) => d.paused);
    btn.hidden = !items.length;
    const lab = btn.querySelector("span");
    if (live.length) { const done = live.reduce((x, d) => x + d.done, 0), tot = live.reduce((x, d) => x + (d.total || 0), 0); lab.textContent = tot ? Math.floor((done / tot) * 100) + "%" : "Downloading"; }
    else lab.textContent = paused.length ? "Paused" : "Downloads";
    btn.classList.toggle("busy", !!live.length);
    if (open) paint();
  }
  poll(); setInterval(poll, 1000);
})();

// ---------- the old floating Context drawer is retired: "context %" opens the Context page like Ctrl+U ----------
toggleRail = function () { document.body.classList.remove("railon"); };
(function () {
  document.body.classList.remove("railon");
  const b = $("rail-btn"); if (b) { b.onclick = () => openPanel("usage"); b.title = "Context window (Ctrl+U)"; }
})();

// ---------- scrolling while a reply streams: follow the bottom only until you scroll up ----------
(function () {
  const s = $("screen"); if (!s) return;
  let stick = true, ours = false, lastTop = s.scrollTop;
  const atBottom = () => s.scrollHeight - s.scrollTop - s.clientHeight < 40;
  s.addEventListener("wheel", (e) => { if (e.deltaY < 0) stick = false; else if (atBottom()) stick = true; }, { passive: true });
  s.addEventListener("touchmove", () => { stick = atBottom(); }, { passive: true });
  s.addEventListener("keydown", (e) => { if (["PageUp", "ArrowUp", "Home"].includes(e.key)) stick = false; });
  s.addEventListener("scroll", () => {
    if (ours) { lastTop = s.scrollTop; return; }
    if (s.scrollTop < lastTop - 2) stick = false;      // dragged the scrollbar up
    else if (atBottom()) stick = true;                 // back at the bottom: follow again
    lastTop = s.scrollTop;
  }, { passive: true });
  scrollDown = function (force) {
    if (force) stick = true;
    if (!stick) return;
    ours = true; s.scrollTop = s.scrollHeight; lastTop = s.scrollTop;
    requestAnimationFrame(() => (ours = false));
  };
})();
