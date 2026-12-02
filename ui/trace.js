"use strict";
// Run timeline: every agent run is recorded as spans on a time axis (each model turn, each tool call, with start, end,
// result and tokens), and a "timeline" button under the reply opens it. Drag the ruler or the rail and the run replays:
// bars fill, rows go from queued to running to done, token counts tick up, and scrubbing back un-runs it.

const TRK = { io: ["read_file", "list_files", "find_in_files", "folder_overview", "file_info", "write_file", "edit_file"] };
Object.assign(FXI, {
  model: '<rect x="6" y="6" width="12" height="12" rx="2.5"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
  tool: '<path d="M14.5 6.5a4 4 0 0 0 4.9 4.9l-8.9 8.9a2.1 2.1 0 0 1-3-3z"/><path d="M14.5 6.5 17 4l3 3-2.5 2.5"/>',
  io: '<path d="M14 3H7.5A1.5 1.5 0 0 0 6 4.5v15A1.5 1.5 0 0 0 7.5 21h9a1.5 1.5 0 0 0 1.5-1.5V7z"/><path d="M14 3v4h4"/>',
  agent: '<rect x="5" y="8" width="14" height="10" rx="3"/><path d="M12 4v4M9.5 13v.01M14.5 13v.01"/>',
  alert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4.5M12 16h.01"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
  pause: '<path d="M8 5.5v13M16 5.5v13" stroke-width="3"/>',
});

// ---------- recording ----------
const TR = { cur: null };
const trClip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const baseRunAgentTR = runAgent;
runAgent = async function (text) {
  TR.cur = { id: "run_" + Math.random().toString(36).slice(2, 8), t0: performance.now(), wall: Date.now(), spans: [], n: 0 };
  const T = TR.cur;
  try { return await baseRunAgentTR(text); }
  finally {
    T.duration = Math.round(performance.now() - T.t0); delete T.t0; TR.cur = null;
    T.model = (typeof lastStatus !== "undefined" && lastStatus.model) || "";
    save();
    document.querySelectorAll("#messages .line.ai").forEach((n) => { const i = [...$("messages").children].indexOf(n), m = cur() && cur().messages[i]; if (m && m.trace) updateAi(n, m); });
  }
};
const baseStreamOnceTR = streamOnce;
streamOnce = async function (convo, mode, reply, node) {
  const T = TR.cur; if (!T) return baseStreamOnceTR(convo, mode, reply, node);
  if (!reply.trace) reply.trace = T;
  const start = Math.round(performance.now() - T.t0), sp = { id: "m" + T.n++, label: "model.think", kind: "model", start, end: start };
  T.spans.push(sp);
  const tick = setInterval(() => { sp.end = Math.round(performance.now() - T.t0); }, 250);
  try { return await baseStreamOnceTR(convo, mode, reply, node); }
  finally {
    clearInterval(tick); sp.end = Math.max(sp.start + 1, Math.round(performance.now() - T.t0));
    const t = typeof lastTimings !== "undefined" ? lastTimings : null, chars = (reply.content || "").length + (reply.reasoning || "").length;
    sp.tokens = t && t.predicted_n ? t.predicted_n : Math.round(chars / 3.6);
    const call = typeof parseTool === "function" ? parseTool(reply.content || "") : null; sp.detail = call ? "calls " + call.name : "answer";
  }
};
const baseRunToolTR = runTool;
runTool = async function (node, reply, call, ws) {
  const T = TR.cur; if (!T) return baseRunToolTR(node, reply, call, ws);
  if (!reply.trace) reply.trace = T;
  const start = Math.round(performance.now() - T.t0), prior = T.spans.filter((s) => s.label === call.name && s.status === "error").length;
  const sp = { id: "t" + T.n++, label: call.name, kind: TRK.io.includes(call.name) ? "io" : "tool", start, end: start, step: reply.steps.length - 1 };
  if (prior) sp.attempt = prior + 1;
  T.spans.push(sp);
  const tick = setInterval(() => { sp.end = Math.round(performance.now() - T.t0); }, 250);
  try { const r = await baseRunToolTR(node, reply, call, ws); sp.status = /^Error|denied/i.test(r) ? "error" : "ok"; sp.detail = trClip(String(r).split("\n").find((l) => l.trim()) || "", 34); return r; }
  catch (e) { sp.status = "error"; sp.detail = trClip(e.message, 34); throw e; }
  finally { clearInterval(tick); sp.end = Math.max(sp.start + 1, Math.round(performance.now() - T.t0)); }
};

// ---------- the button under a reply ----------
const baseUpdateAiTR = updateAi;
updateAi = function (node, m) {
  baseUpdateAiTR(node, m);
  const acts = node.querySelector(":scope .body > .msg-acts"); if (!acts || !m.trace || !m.trace.spans.length) return;
  let b = acts.querySelector('[data-a="trace"]');
  if (!b) { b = document.createElement("button"); b.dataset.a = "trace"; b.textContent = "timeline"; b.title = "See every step of this run on a timeline"; acts.appendChild(b); }
  b._m = m;
};
$("messages").addEventListener("click", (e) => { const b = e.target.closest('[data-a="trace"]'); if (b && b._m) { e.stopPropagation(); traceOpen(b._m); } }, true);

// ---------- the panel ----------
const TRP = { m: null, rows: [], total: 1, t: 0, playing: false, raf: 0, last: 0, speed: 1, sel: null, live: false, follow: false, h: [], lastLen: -1 };
(function buildTracePanel() {
  fxPanel("trace", "Run timeline", `
    <p class="sub fx-lead" id="tr-lead">Every step of the run, on one time axis. Drag the ruler or the bar below to replay it.</p>
    <div class="tr-card" id="tr-card" data-run="complete">
      <div class="tr-hd"><i class="tr-dot"></i><b id="tr-id"></b><span id="tr-meta"></span><em id="tr-st">Completed</em></div>
      <div class="tr-bd" id="tr-bd">
        <div class="tr-ruler" id="tr-ruler"><div class="tr-box" id="tr-ticks"></div></div>
        <div class="tr-rows"><div class="tr-box tr-grid" id="tr-grid"></div><ol id="tr-ol"></ol>
          <div class="tr-box tr-ph"><div id="tr-ph"><span></span><i></i></div></div><div class="tr-box tr-scrub" id="tr-scrub"></div></div>
      </div>
      <div class="tr-tp"><button id="tr-play" class="tr-playbtn" type="button" aria-label="Play replay"></button>
        <div id="tr-rail" role="slider" tabindex="0" aria-label="Playhead" aria-valuemin="0"><div class="tr-rl"><b id="tr-rlf"></b></div><div class="tr-rt"><i id="tr-rth"></i></div></div>
        <span id="tr-clock"></span></div>
    </div>
    <div class="tr-detail" id="tr-detail" hidden></div>`);
  $("tr-play").onclick = trTogglePlay;
  const scrub = (el, inset) => {
    const f = (e) => { const r = el.getBoundingClientRect(), w = r.width - inset * 2; if (w > 0) trSeek(((e.clientX - r.left - inset) / w) * TRP.total); };
    el.addEventListener("pointerdown", (e) => { el.setPointerCapture(e.pointerId); TRP.follow = false; f(e); });
    el.addEventListener("pointermove", (e) => { if (el.hasPointerCapture(e.pointerId)) f(e); });
    el.addEventListener("pointerup", (e) => { if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId); });
  };
  scrub($("tr-scrub"), 0); scrub($("tr-ruler").firstElementChild, 0); scrub($("tr-rail"), 6);
  $("tr-rail").addEventListener("keydown", (e) => {
    const s = TRP.total / 50, d = { ArrowRight: s, ArrowUp: s, ArrowLeft: -s, ArrowDown: -s, PageUp: s * 10, PageDown: -s * 10 }[e.key];
    if (e.key === "Home") trSeek(0); else if (e.key === "End") trSeek(TRP.total); else if (d !== undefined) trSeek(TRP.t + d); else return; e.preventDefault();
  });
  setInterval(trLive, 500);
})();

const trMs = (ms) => (ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)}s`);
const trGroup = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
function trMeta(sp, p) { return sp.tokens != null ? `${trGroup(Math.round(sp.tokens * p))} tk` : p >= 1 ? sp.detail || "" : ""; }
const trWord = (state) => ({ queued: "queued", running: "running", done: "succeeded", error: "failed" })[state];

function traceOpen(m) {
  TRP.m = m; TRP.sel = null; TRP.follow = false; openPanel("trace"); trBuild(true);
  const live = m.trace.t0 !== undefined || (typeof generating !== "undefined" && generating && m.trace === (TR.cur || {}));
  $("tr-detail").hidden = true;
  if (fxReduced()) { trSeek(TRP.total); trPlay(false); }
  else if (live) { TRP.follow = true; trSeek(TRP.total); trPlay(false); }
  else { TRP.speed = Math.max(1, TRP.total / 11000); trSeek(0); trPlay(true); }
}
function trBuild(reset) {
  const tr = TRP.m.trace, spans = tr.spans.map((s) => ({ ...s, dur: Math.max(0, s.end - s.start) })).sort((a, b) => a.start - b.start);
  TRP.rows = spans; TRP.total = Math.max(1, tr.duration || spans.reduce((n, s) => Math.max(n, s.end), 0)); TRP.lastLen = spans.length;
  $("tr-id").textContent = tr.id || "run"; $("tr-meta").textContent = `${tr.model ? trClip(tr.model, 26) + " · " : ""}${spans.length} spans`;
  const step = [50, 100, 250, 500, 1000, 2000, 2500, 5000, 10000, 15000, 30000, 60000, 120000, 300000].find((t) => TRP.total / t <= 8) || TRP.total / 4, ticks = [];
  for (let t = step; t < TRP.total; t += step) ticks.push(t);
  const lab = (t) => (t < 1000 ? t + "ms" : t % 60000 === 0 && t >= 60000 ? t / 60000 + "m" : t / 1000 + "s");
  $("tr-ticks").innerHTML = ticks.map((t) => `<span style="left:${(t / TRP.total) * 100}%">${lab(t)}</span>`).join("");
  $("tr-grid").innerHTML = ticks.map((t) => `<span style="left:${(t / TRP.total) * 100}%"></span>`).join("");
  $("tr-ol").innerHTML = spans.map((sp, i) => {
    const accent = sp.kind === "model" || sp.kind === "agent", cls = sp.status === "error" ? "err" : accent ? "acc" : "";
    return `<li><div class="tr-row" data-i="${i}" data-state="done" style="--p:1"><span class="sr" data-part="st">${trWord("done")}</span>
      <button type="button" class="tr-lab" data-i="${i}" aria-label="${esc(sp.label)}, ${sp.kind}, ${trMs(sp.dur)}"><span class="ic ${accent ? "acc" : ""}">${fxSvg(sp.kind || "tool", 14)}</span><span class="nm">${esc(sp.label)}</span>${sp.attempt > 1 ? `<span class="rt">×${sp.attempt}</span>` : ""}</button>
      <div class="tr-trk"><div class="tr-bar" style="left:${(sp.start / TRP.total) * 100}%;width:${(sp.dur / TRP.total) * 100}%"><i class="g"></i><i class="f ${cls}"></i></div></div>
      <div class="tr-res">${sp.status === "error" ? `<span class="ae">${fxSvg("alert", 13)}</span>` : ""}<span class="mt" data-part="mt"></span><span class="du${sp.status === "error" ? " e" : ""}" data-part="du"></span></div></div></li>`;
  }).join("");
  TRP.h = [...$("tr-ol").querySelectorAll(".tr-row")].map((el, i) => ({ el, i, mt: el.querySelector("[data-part='mt']"), du: el.querySelector("[data-part='du']"), st: el.querySelector("[data-part='st']"), lastP: -1, lastState: "", lastMt: null, lastDu: null }));
  $("tr-ol").querySelectorAll(".tr-lab").forEach((b) => (b.onclick = () => trSelect(+b.dataset.i)));
  $("tr-rail").setAttribute("aria-valuemax", String(Math.round(TRP.total)));
  if (!reset) trPaint();
}
function trPaint() {
  const t = TRP.t, T = TRP.total, card = $("tr-card");
  card.style.setProperty("--t", (t / T).toFixed(5));
  for (const h of TRP.h) {
    const sp = TRP.rows[h.i], p = sp.dur > 0 ? Math.min(1, Math.max(0, (t - sp.start) / sp.dur)) : t >= sp.start ? 1 : 0;
    if (p !== h.lastP) { h.el.style.setProperty("--p", p.toFixed(4)); h.lastP = p; }
    const state = t < sp.start ? "queued" : p < 1 ? "running" : sp.status === "error" ? "error" : "done";
    if (state !== h.lastState) { h.el.dataset.state = state; h.st.textContent = trWord(state); h.lastState = state; }
    const du = state === "queued" ? "" : trMs(sp.dur * p), mt = state === "queued" ? "" : trMeta(sp, p);
    if (du !== h.lastDu) { h.du.textContent = du; h.lastDu = du; } if (mt !== h.lastMt) { h.mt.textContent = mt; h.lastMt = mt; }
  }
  $("tr-clock").textContent = `${(t / 1000).toFixed(2)}s / ${(T / 1000).toFixed(2)}s`;
  const run = t >= T ? "complete" : "running"; if (card.dataset.run !== run) { card.dataset.run = run; $("tr-st").textContent = run === "complete" ? "Completed" : "Running"; }
  if (TRP.live) $("tr-st").textContent = "Live";
  $("tr-rlf").style.transform = `scaleX(${(t / T).toFixed(5)})`; $("tr-rth").style.left = `calc(6px + (100% - 12px) * ${(t / T).toFixed(5)})`;
  if (!TRP.playing) { $("tr-rail").setAttribute("aria-valuenow", String(Math.round(t))); $("tr-rail").setAttribute("aria-valuetext", `${trMs(t)} of ${trMs(T)}`); }
}
function trSeek(ms) { TRP.t = Math.min(TRP.total, Math.max(0, ms)); TRP.last = 0; trPaint(); }
function trFrame(now) {
  TRP.raf = 0; const dt = Math.min(now - (TRP.last || now), 100); TRP.last = now;
  TRP.t += dt * TRP.speed;
  if (TRP.t >= TRP.total) { TRP.t = TRP.total; TRP.playing = false; trPlayIcon(); }
  trPaint(); if (TRP.playing) TRP.raf = requestAnimationFrame(trFrame);
}
function trPlayIcon() { $("tr-play").innerHTML = fxSvg(TRP.playing ? "pause" : "play", 15); $("tr-play").setAttribute("aria-label", TRP.playing ? "Pause replay" : "Play replay"); }
function trPlay(on) { TRP.playing = on; cancelAnimationFrame(TRP.raf); TRP.raf = 0; TRP.last = 0; trPlayIcon(); if (on) TRP.raf = requestAnimationFrame(trFrame); }
function trTogglePlay() { if (!TRP.playing && TRP.t >= TRP.total) { TRP.speed = Math.max(1, TRP.total / 11000); TRP.t = 0; } TRP.follow = false; trPlay(!TRP.playing); }
function trSelect(i) {
  const sp = TRP.rows[i]; TRP.sel = i; TRP.follow = false; trSeek(sp.start); trPlay(false);
  document.querySelectorAll(".tr-row").forEach((r) => r.classList.toggle("sel", +r.dataset.i === i));
  const d = $("tr-detail"), step = sp.step != null && TRP.m.steps ? TRP.m.steps[sp.step] : null, tps = sp.tokens && sp.dur ? (sp.tokens / (sp.dur / 1000)).toFixed(1) : "";
  const args = step && step.args ? Object.entries(step.args).map(([k, v]) => `${k}: ${trClip(typeof v === "string" ? v : JSON.stringify(v), 160)}`).join("\n") : "";
  d.innerHTML = `<div class="td-h"><span class="ic">${fxSvg(sp.kind || "tool", 15)}</span><b>${esc(sp.label)}</b><em>${sp.status === "error" ? "failed" : sp.kind === "model" ? "model turn" : "ok"} · ${trMs(sp.dur)}${sp.tokens ? ` · ${trGroup(sp.tokens)} tokens${tps ? " · " + tps + " a second" : ""}` : ""}${sp.attempt > 1 ? ` · attempt ${sp.attempt}` : ""}</em></div>` +
    (args ? `<div class="td-k">Input</div><pre>${esc(args)}</pre>` : "") + (step && step.result ? `<div class="td-k">Result</div><pre>${esc(trClip(step.result, 1200))}</pre>` : sp.detail ? `<div class="td-k">Result</div><pre>${esc(sp.detail)}</pre>` : "");
  d.hidden = false;
}
// while a run is still going, the open timeline grows with it and follows the end
function trLive() {
  const p = $("p-trace"); if (!p || !p.classList.contains("on") || !TRP.m) return;
  const tr = TRP.m.trace, going = typeof generating !== "undefined" && generating && tr.duration === undefined && tr.t0 !== undefined;
  if (going) { TRP.live = true; trBuild(); if (TRP.follow) trSeek(TRP.total); else trPaint(); $("tr-st").textContent = "Live"; }
  else if (TRP.live) { TRP.live = false; trBuild(); trSeek(TRP.total); $("tr-st").textContent = "Completed"; }
}
const basePaletteActionsTR = paletteActions;
paletteActions = function () {
  const A = basePaletteActionsTR(), c = cur(), m = c && [...c.messages].reverse().find((x) => x.trace && x.trace.spans.length);
  if (m) A.push({ label: "Show the last run's timeline", hint: "", kind: "action", run: () => traceOpen(m) });
  return A;
};
