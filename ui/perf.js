"use strict";
// A live performance card: tokens a second while the model writes (with a 60 second graph), graphics memory, system
// memory and how much of it the model engine holds, how full the context is, and numbers for the last reply.

const PF = { open: false, tps: [], peak: 0, lastChars: 0, lastT: 0, rate: 0, gen: false, timer: 0, gpu: null, mem: null, last: null, raf: 0, shown: 0 };
const PF_N = 60;

(function buildPerf() {
  const el = document.createElement("div"); el.id = "perf"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Performance");
  el.innerHTML = `<div class="pf-h"><span class="pf-st" id="pf-st"><i></i><b id="pf-stt">Idle</b></span><span class="pf-t">Performance</span><button class="pf-x" id="pf-x" aria-label="Close">${fxSvg("close", 13)}</button></div>
    <div class="pf-big"><b id="pf-v">0</b><span>tokens a second</span><em id="pf-peak"></em></div>
    <canvas id="pf-c" height="84"></canvas>
    <div class="pf-rows">
      <div class="pf-r"><span>Graphics memory</span><b id="pf-gpu">-</b><i class="pf-bar"><u id="pf-gpub"></u></i></div>
      <div class="pf-r"><span>Memory</span><b id="pf-ram">-</b><i class="pf-bar two"><u id="pf-ramb"></u><s id="pf-engb"></s></i><small id="pf-eng"></small></div>
      <div class="pf-r"><span>Context</span><b id="pf-ctx">-</b><i class="pf-bar"><u id="pf-ctxb"></u></i></div>
    </div>
    <div class="pf-last" id="pf-last">No replies yet this session</div>`;
  document.body.appendChild(el);
  $("pf-x").onclick = () => perfToggle(false);
  const chip = $("gpu-chip"); if (chip) { chip.onclick = (e) => { e.stopPropagation(); perfToggle(); }; chip.title = "Live performance (click to open)"; }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && PF.open) perfToggle(false); });
  try { if (localStorage.getItem("perf-open") === "1") setTimeout(() => perfToggle(true), 1200); } catch (e) {}
})();

function perfToggle(force) {
  const el = $("perf"), on = force === undefined ? !PF.open : force;
  if (on === PF.open) return;
  PF.open = on; try { localStorage.setItem("perf-open", on ? "1" : "0"); } catch (e) {}
  if (on) { el.hidden = false; el.classList.remove("out"); el.classList.add("in"); perfPoll(); PF.timer = setInterval(perfPoll, 1000); cancelAnimationFrame(PF.raf); PF.raf = requestAnimationFrame(perfDraw); }
  else { clearInterval(PF.timer); cancelAnimationFrame(PF.raf); el.classList.remove("in"); el.classList.add("out"); setTimeout(() => { if (!PF.open) el.hidden = true; }, fxReduced() ? 0 : 160); }
}

// live speed: the page sees text arrive, so tokens are estimated from the characters that came in (about 3.6 per token)
const baseUpdateAiPF = updateAi;
updateAi = function (node, m) {
  baseUpdateAiPF(node, m);
  if (!generating || !node.classList.contains("streaming")) return;
  const chars = (m.content || "").length + (m.reasoning || "").length, now = performance.now();
  if (!PF.gen) { PF.gen = true; PF.lastChars = chars; PF.lastT = now; PF.rate = 0; PF.tps = PF.tps.slice(-10); }
  const dt = (now - PF.lastT) / 1000;
  if (dt >= 0.5) { const inst = (chars - PF.lastChars) / 3.6 / dt; PF.rate = PF.rate ? PF.rate * 0.6 + inst * 0.4 : inst; PF.lastChars = chars; PF.lastT = now; }
};
setInterval(() => {
  const g = typeof generating !== "undefined" && generating;
  if (!g && PF.gen) { // the reply finished: swap the estimate for the engine's real numbers
    PF.gen = false;
    const t = typeof lastTimings !== "undefined" ? lastTimings : null;
    if (t && t.predicted_per_second) {
      PF.last = { n: t.predicted_n || 0, tps: t.predicted_per_second, first: t.prompt_ms || 0, total: ((t.predicted_ms || 0) + (t.prompt_ms || 0)) / 1000 };
      PF.rate = t.predicted_per_second; perfLast();
    }
  }
}, 400);
function perfLast() {
  const l = PF.last; if (!l) return;
  $("pf-last").innerHTML = `Last reply <b>${l.n}</b> tokens · <b>${l.tps.toFixed(1)}</b> a second · first token <b>${Math.round(l.first)} ms</b> · <b>${l.total.toFixed(1)} s</b> in all`;
}
async function perfPoll() {
  if (!PF.open) return;
  // one sample a second for the graph; it settles back to 0 when nothing is being written
  const live = PF.gen ? PF.rate : 0; PF.tps.push(live); if (PF.tps.length > PF_N) PF.tps.shift(); PF.peak = Math.max(PF.peak * 0.995, live);
  $("pf-st").classList.toggle("live", PF.gen); $("pf-stt").textContent = PF.gen ? "Writing" : "Idle";
  try { const g = await api().gpu_status(); if (g && g.ok && g.total) PF.gpu = g; } catch (e) {}
  try { const r = await api().perf_status(); if (r && r.ok) PF.mem = r; } catch (e) {}
  const gb1 = (n) => (n / 1073741824).toFixed(1);
  if (PF.gpu) { $("pf-gpu").textContent = `${gb1(PF.gpu.used)} of ${(PF.gpu.total / 1073741824).toFixed(0)} GB`; $("pf-gpub").style.width = Math.min(100, (PF.gpu.used / PF.gpu.total) * 100) + "%"; $("pf-gpub").parentNode.classList.toggle("warn", PF.gpu.used / PF.gpu.total > 0.92); }
  if (PF.mem) {
    $("pf-ram").textContent = `${gb1(PF.mem.ram_used)} of ${(PF.mem.ram_total / 1073741824).toFixed(0)} GB`;
    $("pf-ramb").style.width = Math.min(100, (PF.mem.ram_used / PF.mem.ram_total) * 100) + "%";
    $("pf-engb").style.width = Math.min(100, (PF.mem.engine_ram / PF.mem.ram_total) * 100) + "%";
    $("pf-eng").textContent = PF.mem.engine_ram ? `The model engine holds ${gb1(PF.mem.engine_ram)} GB of it` : "";
    $("pf-ramb").parentNode.classList.toggle("warn", PF.mem.ram_used / PF.mem.ram_total > 0.9);
  }
  const ctxTxt = ($("ctx-txt") || {}).textContent || "0%", pct = parseFloat(ctxTxt) || 0;
  $("pf-ctx").textContent = ctxTxt; $("pf-ctxb").style.width = Math.min(100, pct) + "%"; $("pf-ctxb").parentNode.classList.toggle("warn", pct > 85);
}
function perfDraw() {
  if (!PF.open) return;
  const cv = $("pf-c"), dpr = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = 84;
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  const pts = PF.tps.length ? PF.tps : [0], max = Math.max(10, ...pts) * 1.15;
  // the big number glides to the latest value
  const target = PF.gen ? PF.rate : (PF.last ? PF.last.tps : 0); PF.shown += (target - PF.shown) * 0.12; $("pf-v").textContent = PF.shown < 10 ? PF.shown.toFixed(1) : String(Math.round(PF.shown));
  $("pf-peak").textContent = PF.peak > 1 ? "peak " + Math.round(PF.peak) : "";
  const code = document.body.classList.contains("code-mode"), od = typeof modeKey === "function" && modeKey() === "ultramode";
  const c1 = od ? "74,222,128" : code ? "59,130,246" : "79,140,255";
  ctx.strokeStyle = "rgba(255,255,255,.06)"; ctx.lineWidth = 1;
  [0.25, 0.5, 0.75].forEach((f) => { ctx.beginPath(); ctx.moveTo(0, H * f); ctx.lineTo(W, H * f); ctx.stroke(); });
  const xs = (i) => (i / (PF_N - 1)) * W + (PF_N - pts.length) * (W / (PF_N - 1)) * 0, ys = (v) => H - 6 - (v / max) * (H - 14);
  const off = PF_N - pts.length, X = (i) => ((i + off) / (PF_N - 1)) * W;
  ctx.beginPath(); pts.forEach((v, i) => (i ? ctx.lineTo(X(i), ys(v)) : ctx.moveTo(X(i), ys(v))));
  ctx.strokeStyle = `rgb(${c1})`; ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.stroke();
  ctx.lineTo(X(pts.length - 1), H); ctx.lineTo(X(0), H); ctx.closePath();
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, `rgba(${c1},.35)`); g.addColorStop(1, `rgba(${c1},0)`); ctx.fillStyle = g; ctx.fill();
  const lx = X(pts.length - 1), ly = ys(pts[pts.length - 1]);
  ctx.beginPath(); ctx.arc(lx, ly, 3.5, 0, 7); ctx.fillStyle = `rgb(${c1})`; ctx.fill();
  if (PF.gen) { ctx.beginPath(); ctx.arc(lx, ly, 7 + Math.sin(performance.now() / 160) * 2, 0, 7); ctx.strokeStyle = `rgba(${c1},.35)`; ctx.lineWidth = 1.5; ctx.stroke(); }
  PF.raf = requestAnimationFrame(perfDraw);
}
const basePaletteActionsPF = paletteActions;
paletteActions = function () { const A = basePaletteActionsPF(); A.push({ label: "Show live performance", hint: "", kind: "action", run: () => perfToggle(true) }); return A; };
