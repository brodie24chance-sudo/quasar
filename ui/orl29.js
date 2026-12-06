"use strict";
// 2.9: folder cards for picking a project, a failure report (incident timeline), alerts and Review changes next to the
// context window, a progress strip on the chat box, the Agent builder canvas and the glyph mound for voice input.

const ORL = { fails: [], alerts: [], chip: null, prog: { on: false, t0: 0, p: 0, steps: 0 } };
const o9 = (s) => (typeof esc === "function" ? esc(s) : String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])));
const o9time = (d) => new Date(d).toLocaleTimeString("en", { hour: "numeric", minute: "2-digit", second: "2-digit" });
const o9ico = (p, s = 16) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const O9 = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>', check: '<path d="M20 6 9 17l-5-5"/>', warn: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  flag: '<path d="M4 22V4M4 4h13l-2 4 2 4H4"/>', plus: '<path d="M12 5v14M5 12h14"/>', undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>', bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
};

// =============== 1. project folder cards ===============
function o9recent(path) {
  const s = state.settings; s.recentWs = [path, ...(s.recentWs || []).filter((p) => p !== path)].slice(0, 8); if (typeof save === "function") save();
}
function wsPick() {
  return new Promise((resolve) => {
    document.getElementById("wp")?.remove();
    const rec = (state.settings.recentWs || []).slice(0, 8), name = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p;
    const el = document.createElement("div"); el.id = "wp";
    el.innerHTML = `<div class="wp-card" role="dialog" aria-label="Choose a project folder"><div class="wp-h"><div><h3>Choose a project folder</h3><p>Orlune only works inside the folder you pick</p></div><button class="wp-x" aria-label="Close" type="button">${o9ico(O9.x, 16)}</button></div>
      <div class="wp-grid">${rec.map((p, i) => `<button class="wp-f" data-p="${o9(p)}" style="--i:${i}" type="button"><span class="wp-back"></span><span class="wp-front"><b>${o9(name(p))}</b><small>${o9(p)}</small></span><span class="wp-tab"></span></button>`).join("")}
        <button class="wp-f wp-new" style="--i:${rec.length}" type="button"><span class="wp-back"></span><span class="wp-front">${o9ico(O9.plus, 22)}<b>Open a folder</b><small>Browse this PC</small></span><span class="wp-tab"></span></button></div></div>`;
    document.body.appendChild(el); requestAnimationFrame(() => el.classList.add("on"));
    const done = (v) => { el.classList.remove("on"); setTimeout(() => el.remove(), 180); document.removeEventListener("keydown", key, true); resolve(v || ""); };
    const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(""); } };
    document.addEventListener("keydown", key, true);
    el.onclick = async (e) => {
      if (e.target === el || e.target.closest(".wp-x")) return done("");
      const f = e.target.closest(".wp-f"); if (!f) return;
      if (f.classList.contains("wp-new")) { el.classList.remove("on"); const p = await api().ws_pick(); if (p) { o9recent(p); done(p); } else el.classList.add("on"); return; }
      o9recent(f.dataset.p); done(f.dataset.p);
    };
  });
}

// =============== 2. failures: banner, report, alerts ===============
function o9cause(d) {
  d = String(d || "");
  if (/fetch|ECONNREFUSED|NetworkError|socket|connection/i.test(d)) return ["The engine stopped answering", "The local model engine is not running or crashed while it was working. Restarting it usually fixes this."];
  if (/memory|alloc|CUDA|VRAM|OOM/i.test(d)) return ["The model ran out of memory", "The model or its context did not fit in memory. Try a smaller model, a shorter context or close other programs."];
  if (/context|too long|exceed|n_ctx/i.test(d)) return ["The conversation was too long", "The chat is bigger than the model's context window. Start a new chat or let Orlune compact this one."];
  if (/denied|permission|not allowed/i.test(d)) return ["A step was refused", "A file or tool step was denied, so the agent could not continue."];
  if (/^Error|tool|workspace|folder/i.test(d)) return ["A tool step failed", "One of the agent's tools returned an error. The details are in the step list of the reply."];
  return ["Something unexpected went wrong", "Orlune did not get a clear reason from the engine."];
}
function orlFail(title, detail) {
  const c = typeof cur === "function" ? cur() : null, last = c ? [...c.messages].reverse().find((m) => m.role === "user") : null;
  const f = { t: Date.now(), title: title || "Action failed", detail: String(detail || ""), ask: last ? String(last.content || "").slice(0, 120) : "", chat: c ? c.title : "", agent: c && c.agent ? c.agent.id : "", mode: typeof modeKey === "function" ? modeKey() : "", ws: c && c.agent ? c.agent.ws : "" };
  ORL.fails.unshift(f); ORL.fails.length = Math.min(ORL.fails.length, 12);
  o9alert("fail", f.title, o9cause(f.detail)[0], f); o9banner(f); o9chip(false, f.title);
}
function o9banner(f) {
  document.getElementById("orl-fail")?.remove();
  const b = document.createElement("div"); b.id = "orl-fail"; b.setAttribute("role", "alert");
  b.innerHTML = `<span class="of-i">${o9ico(O9.x, 14)}</span><div><b>Action failed</b><span>Something went wrong. You can try again or send a report</span></div><button class="of-r" type="button">${o9ico(O9.flag, 14)}Report</button><button class="of-x" aria-label="Dismiss" type="button">${o9ico(O9.x, 14)}</button>`;
  ($("composer") || document.body).prepend(b);
  b.querySelector(".of-r").onclick = () => o9report(f); b.querySelector(".of-x").onclick = () => b.remove();
  clearTimeout(o9banner.t); o9banner.t = setTimeout(() => b.remove(), 30000);
}
async function o9diag() {
  const d = [];
  d.push(["App", "Orlune " + (typeof APP_VERSION !== "undefined" ? APP_VERSION : (document.querySelector("[data-ver]")?.dataset.ver || "desktop"))]);
  try { const m = state.settings.textModel || state.settings.model || ""; if (m) d.push(["Model", String(m).split(/[\\/]/).pop()]); } catch (e) {}
  if (typeof modeKey === "function") d.push(["Thinking", (typeof MODES !== "undefined" && MODES[modeKey()] ? MODES[modeKey()].label : modeKey())]);
  try { const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) }); d.push(["Engine", r.ok ? "answering" : "HTTP " + r.status]); } catch (e) { d.push(["Engine", "not answering"]); }
  d.push(["Mode", document.body.classList.contains("code-mode") ? "Code" : "Chat"]);
  return d;
}
async function o9report(f) {
  document.getElementById("orl-rep")?.remove();
  const [cause, fix] = o9cause(f.detail), t = f.t, diag = await o9diag();
  const steps = [["Investigating", t, f.ask ? `You asked: “${f.ask}”${f.ask.length >= 120 ? "…" : ""}. The step failed before it finished.` : "A step failed before it finished."], ["Identified", t + 1000, `${cause}. ${fix}`], ["Monitoring", t + 4000, "Nothing was changed on your PC by the failed step. Try again, and send this report if it keeps happening."]];
  const text = `Orlune report · ${new Date(t).toLocaleString()}\n\n` + steps.map(([a, b, c]) => `${a} (${o9time(b)})\n${c}`).join("\n\n") + `\n\nDetails\n` + diag.map(([a, b]) => `${a}: ${b}`).join("\n") + (f.detail ? `\n\nTechnical note (shortened)\n${f.detail.slice(0, 400)}` : "");
  const m = document.createElement("div"); m.id = "orl-rep";
  m.innerHTML = `<div class="or-card" role="dialog" aria-label="Failure report"><div class="or-h"><span class="or-b">${o9ico(O9.warn, 14)}Incident</span><button class="or-x" aria-label="Close" type="button">${o9ico(O9.x, 16)}</button></div>
    <h3>${o9(f.title)}</h3><p class="or-sub">${o9(cause)}</p>
    <ol class="or-tl">${steps.map(([a, b, c], i) => `<li style="--i:${i}"><i></i><div><b>${a}</b><time>${o9time(b)}</time><p>${o9(c)}</p></div></li>`).join("")}</ol>
    <div class="or-diag">${diag.map(([a, b]) => `<span>${o9(a)}<b>${o9(b)}</b></span>`).join("")}</div>
    <div class="or-foot"><span>Reports stay on this PC</span><button class="or-cp" type="button">${o9ico(O9.copy, 14)}Copy report</button></div></div>`;
  document.body.appendChild(m); requestAnimationFrame(() => m.classList.add("on"));
  const close = () => { m.classList.remove("on"); setTimeout(() => m.remove(), 180); };
  m.onclick = (e) => { if (e.target === m || e.target.closest(".or-x")) close(); };
  m.querySelector(".or-cp").onclick = async () => { try { await navigator.clipboard.writeText(text); } catch (e) {} toast("Report copied"); };
}

// alerts card, next to the context window
function o9alert(kind, title, text, f) {
  ORL.alerts.unshift({ kind, title, text, t: Date.now(), f }); ORL.alerts.length = Math.min(ORL.alerts.length, 6); o9paintAlerts();
}
function o9paintAlerts() {
  const el = $("cd-alerts"); if (!el) return; const list = ORL.alerts;
  el.hidden = !list.length;
  el.querySelector(".al-list").innerHTML = list.map((a, i) => `<div class="al al-${a.kind}" style="--i:${i}"><i>${o9ico(a.kind === "ok" ? O9.check : a.kind === "warn" ? O9.warn : O9.x, 14)}</i><div><b>${o9(a.title)}</b><span>${o9(a.text)} · ${o9time(a.t)}</span></div>${a.f ? `<button data-i="${i}" type="button">Report</button>` : `<button data-x="${i}" type="button" aria-label="Dismiss">${o9ico(O9.x, 12)}</button>`}</div>`).join("");
  el.querySelectorAll("button[data-i]").forEach((b) => (b.onclick = () => o9report(ORL.alerts[+b.dataset.i].f)));
  el.querySelectorAll("button[data-x]").forEach((b) => (b.onclick = () => { ORL.alerts.splice(+b.dataset.x, 1); o9paintAlerts(); }));
}

// Review changes card
function o9review() {
  const el = $("cd-review"); if (!el) return; const g = typeof CT !== "undefined" ? CT.git : null, files = g && g.ok ? g.files || [] : [];
  el.hidden = !files.length;
  const A = files.reduce((n, f) => n + (f.a || 0), 0), D = files.reduce((n, f) => n + (f.d || 0), 0);
  const badge = (s) => { const c = s === "??" ? "A" : s[0]; return { M: "M", A: "A", D: "D", R: "R", "?": "A" }[c] || "M"; };
  el.querySelector(".rv-h").innerHTML = `<b>Review changes</b><span>${files.length} file${files.length === 1 ? "" : "s"}</span><em class="rv-a">+${A}</em><em class="rv-d">−${D}</em>`;
  el.querySelector(".rv-list").innerHTML = files.slice(0, 30).map((f) => {
    const a = f.a || 0, d = f.d || 0, tot = a + d, sq = tot ? Math.max(a ? 1 : 0, Math.round((a / tot) * 5)) : 0, nm = f.path.split("/").pop(), dir = f.path.slice(0, f.path.length - nm.length);
    return `<button class="rv-f" data-p="${o9(f.path)}" type="button"><i class="b-${badge(f.s)}">${badge(f.s)}</i><span class="rv-n" title="${o9(f.path)}"><b>${o9(nm)}</b><small>${o9(dir)}</small></span><span class="rv-c"><em class="rv-a">+${a}</em><em class="rv-d">−${d}</em></span><span class="rv-sq">${[0, 1, 2, 3, 4].map((k) => `<u class="${!tot ? "" : k < sq ? "a" : "d"}"></u>`).join("")}</span></button>`;
  }).join("");
  el.querySelectorAll(".rv-f").forEach((b) => (b.onclick = async () => {
    const r = await api().git_diff(ctWs(), b.dataset.p).catch(() => null); if (!r || !r.ok) return toast("Could not read that diff");
    let box = b.nextElementSibling; if (box && box.classList.contains("rv-diff")) return box.remove();
    box = document.createElement("pre"); box.className = "rv-diff"; box.innerHTML = o9(r.text || "(new file)").split("\n").slice(0, 80).map((l) => `<span class="${l[0] === "+" ? "p" : l[0] === "-" ? "m" : ""}">${l || " "}</span>`).join(""); b.after(box);
  }));
}

(function buildDockExtras() {
  const dock = $("ctx-dock"); if (!dock) return;
  const al = document.createElement("section"); al.className = "cd-card"; al.id = "cd-alerts"; al.hidden = true; al.innerHTML = `<div class="cd-top"><span class="cd-k">ALERTS</span></div><div class="al-list"></div>`;
  const rv = document.createElement("section"); rv.className = "cd-card"; rv.id = "cd-review"; rv.hidden = true; rv.innerHTML = `<div class="rv-h"></div><div class="rv-list"></div>`;
  const anchor = $("ct-git") || $("cd-try"); dock.insertBefore(al, anchor); dock.insertBefore(rv, anchor);
  if (typeof ctRefresh === "function") {
    const base = ctRefresh; ctRefresh = async function (q) { await base(q); o9review(); }; const rb = $("ct-ref"); if (rb) rb.onclick = () => ctRefresh();
  }
})();

// =============== 3. progress strip ===============
(function buildProgress() {
  const composer = $("composer"), box = $("box"); if (!composer || !box) return;
  const el = document.createElement("div"); el.id = "orl-prog"; el.hidden = true;
  el.innerHTML = `<span class="pg-k">Progress</span><span class="pg-chip" hidden></span><span class="pg-bar" aria-hidden="true"></span><span class="pg-pct">0%</span><span class="pg-eta"></span>`;
  box.before(el);
})();
function o9chip(ok, text) {
  const c = document.querySelector("#orl-prog .pg-chip"); if (!c) return;
  c.hidden = false; c.className = "pg-chip " + (ok ? "ok" : "bad"); c.innerHTML = `<i></i>${o9(String(text).slice(0, 38))}`;
  clearTimeout(o9chip.t); o9chip.t = setTimeout(() => { if (!ORL.prog.on) document.getElementById("orl-prog").hidden = true; }, 9000);
  const p = $("orl-prog"); if (p) p.hidden = false;
}
// the bar is made of the same glyphs as the thinking line: it fills slowly and eases off as it nears the end
const PG_G = ".:+%#@", PG_N = 44;
setInterval(() => {
  const bar = document.querySelector("#orl-prog .pg-bar"), el = $("orl-prog"); if (!bar || el.hidden) return; const P = ORL.prog, t = performance.now() / 160;
  const gap = P.p - (P.shown || 0); P.shown = (P.shown || 0) + gap * (P.p >= 1 ? 0.25 : 0.035) + (gap > 0.0005 ? 0.0004 : 0);
  const f = P.shown * PG_N; let s = "";
  for (let i = 0; i < PG_N; i++) { const d = f - i; s += d >= 1 ? PG_G[(Math.floor(t + i * 1.7) % 3) + 3] : d > 0 ? PG_G[Math.floor(d * 3)] : "·"; }
  bar.textContent = s; bar.style.setProperty("--e", Math.min(1, Math.max(0, P.shown)).toFixed(2));
}, 120);
function orlStep(ok, text) { o9chip(ok, text); ORL.prog.steps++; }
setInterval(() => {
  const g = typeof generating !== "undefined" && generating, P = ORL.prog, el = $("orl-prog"); if (!el) return; el.classList.toggle("live", g);
  if (g && !P.on) { P.on = true; P.t0 = Date.now(); P.p = 0; P.shown = 0; P.steps = 0; el.hidden = false; el.classList.remove("done"); el.querySelector(".pg-chip").hidden = true; }
  if (!g && P.on) { P.on = false; el.classList.add("done"); P.p = 1; el.querySelector(".pg-pct").textContent = "100%"; el.querySelector(".pg-eta").textContent = Math.max(1, Math.round((Date.now() - P.t0) / 1000)) + "s"; if (!el.querySelector(".pg-chip.bad") || el.querySelector(".pg-chip").hidden) o9chip(true, "Reply finished"); setTimeout(() => { if (!ORL.prog.on) el.hidden = true; }, 4500); return; }
  if (!g) return;
  const c = cur(), m = c && c.messages[c.messages.length - 1], len = m && m.role !== "user" ? String(m.content || "").length + String(m.reasoning || "").length : 0;
  const prev = c ? c.messages.filter((x) => x.role !== "user" && x.content).map((x) => String(x.content).length + String(x.reasoning || "").length) : [];
  const exp = Math.max(900, prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length : 1400), ag = c && c.agent && typeof agentById === "function" ? agentById(c.agent.id) : null;
  let p = len / exp; if (ag && m && m.steps) p = Math.max(p * 0.6, m.steps.length / ((ag.steps || 10) * 0.6));
  p = Math.min(0.97, 1 - Math.exp(-p * 1.1)); P.p = Math.max(P.p, p);
  const el_ = (Date.now() - P.t0) / 1000, left = P.p > 0.08 ? Math.max(1, Math.round(el_ * (1 - P.p) / P.p)) : 0;
  el.querySelector(".pg-pct").textContent = Math.round(P.shown * 100) + "%";
  el.querySelector(".pg-eta").textContent = left ? `about ${left < 60 ? left + "s" : Math.round(left / 60) + " min"} left` : "estimating…";
}, 300);

// =============== 4. voice: a glyph mound that rises out of the bar, then streams into the text box as letters ===============
const VM = { cv: null, rise: 0, t0: 0, raf: 0, mode: "live", parts: null };
const VM_G = ".:-=+*#%@/<>{}[]";
function vmGeom() { const b = $("box").getBoundingClientRect(); return { l: b.left, w: b.width, top: b.top }; }
function vmMake() {
  if (VM.cv) return; const cv = document.createElement("canvas"); cv.id = "vm"; document.body.appendChild(cv); VM.cv = cv; VM.rise = 0; VM.t0 = performance.now(); VM.mode = "live"; VM.parts = null;
  const loop = (now) => { if (!VM.cv) return; vmDraw(now); VM.raf = requestAnimationFrame(loop); }; VM.raf = requestAnimationFrame(loop);
}
function vmKill() { cancelAnimationFrame(VM.raf); VM.cv?.remove(); VM.cv = null; VM.parts = null; }
function vmDraw(now) {
  const cv = VM.cv; if (!cv) return; const g = vmGeom(), H = 170, dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.style.cssText = `left:${g.l}px;top:${g.top - H + 8}px;width:${g.w}px;height:${H}px`;
  if (cv.width !== Math.round(g.w * dpr)) { cv.width = Math.round(g.w * dpr); cv.height = H * dpr; }
  const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, g.w, H);
  VM.rise += (1 - VM.rise) * 0.09; const hist = (typeof VOICE !== "undefined" && VOICE.hist) || [], CW = 10, COLS = Math.floor(g.w / CW), RH = 11, ROWS = Math.floor((H - 8) / RH);
  ctx.font = `600 ${RH - 1}px Consolas, "Cascadia Mono", monospace`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const t = now / 1000;
  for (let c = 0; c < COLS; c++) {
    const u = c / (COLS - 1), edge = Math.pow(Math.sin(u * Math.PI), 1.6), hv = hist.length ? hist[Math.max(0, hist.length - 1 - Math.floor(Math.abs(u - 0.5) * 2 * Math.min(hist.length - 1, 30)))] || 0 : 0;
    const lvl = VM.mode === "think" ? 0.3 + 0.18 * Math.sin(t * 4 - c * 0.4) : 0.12 + hv * 0.88;
    const top = Math.round(lvl * edge * ROWS * VM.rise);
    for (let r = 0; r < top; r++) {
      const k = (r + 1) / Math.max(1, top), x = (c + 0.5) * CW, y = H - 4 - (r + 0.5) * RH;
      const ch = VM_G[(Math.floor(c * 7 + r * 3 + t * (VM.mode === "think" ? 6 : 3))) % VM_G.length];
      ctx.fillStyle = `rgba(${150 + 90 * (1 - k) | 0},${200 + 40 * (1 - k) | 0},255,${0.2 + 0.8 * k * (0.5 + 0.5 * edge)})`; ctx.fillText(ch, x, y);
    }
  }
  if (VM.parts) {
    const T = now; ctx.fillStyle = "#e8f1ff";
    for (const p of VM.parts) { const k = Math.max(0, Math.min(1, (T - p.t0) / p.dur)); if (k <= 0 || k >= 1) continue; const e = 1 - Math.pow(1 - k, 3), x = p.x0 + (p.x1 - p.x0) * e, y = p.y0 + (p.y1 - p.y0) * e - Math.sin(k * Math.PI) * p.arc; ctx.globalAlpha = k > 0.8 ? 1 : 0.85; ctx.font = `600 ${13}px Consolas, monospace`; ctx.fillText(k > 0.55 ? p.ch : VM_G[(Math.floor(T / 60) + p.n) % VM_G.length], x, y); }
    ctx.globalAlpha = 1;
  }
}
// the transcript flows out of the mound and lands in the text box, one letter at a time
function orlStream(input, pre, text) {
  return new Promise((done) => {
    if (!VM.cv || matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
    const g = vmGeom(), cs = getComputedStyle(input), r = input.getBoundingClientRect(), H = 170, m = document.createElement("canvas").getContext("2d");
    m.font = `${cs.fontSize} ${cs.fontFamily}`; const padL = parseFloat(cs.paddingLeft) || 0, padT = parseFloat(cs.paddingTop) || 0, lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5, maxW = r.width - padL - (parseFloat(cs.paddingRight) || 0);
    let x = m.measureText(pre).width % Math.max(40, maxW), line = 0; const chars = [...text].slice(0, 260), step = Math.min(26, 1500 / chars.length), now = performance.now(); VM.mode = "think"; const parts = [];
    chars.forEach((ch, n) => { const w = m.measureText(ch).width; if (x + w > maxW) { x = 0; line++; } const tx = r.left - g.l + padL + x + w / 2, ty = r.top - (g.top - H + 8) + padT + line * lh + lh / 2; x += w;
      parts.push({ ch, n, x0: g.w * (0.25 + 0.5 * Math.random()), y0: H - 14, x1: tx, y1: ty, arc: 25 + Math.random() * 35, t0: now + n * step, dur: 650 }); });
    VM.parts = parts; let k = 0; const total = parts.length ? parts[parts.length - 1].t0 + 650 - now : 0;
    const tick = () => { const T = performance.now(); while (k < parts.length && T >= parts[k].t0 + parts[k].dur) { k++; input.value = pre + chars.slice(0, k).join(""); } if (T - now < total + 40) requestAnimationFrame(tick); else { VM.rise = 1; setTimeout(done, 120); } };
    requestAnimationFrame(tick);
  });
}
(function mound() {
  if (typeof drawWave !== "function") return;
  drawWave = function () {};
  const baseLive = showLive;
  showLive = function (on, label) {
    baseLive(on, label);
    if (on && !label) vmMake(); else if (on && label) { if (VM.cv) VM.mode = "think"; else vmMake(); VM.mode = "think"; } else if (!VM.parts) vmKill(); else setTimeout(vmKill, 200);
  };
})();

// =============== 5. Agent builder ===============
const AB = { steps: [], sel: null, undo: [], paused: false, name: "", zoom: 1, mascot: "cobalt" };
const AB_DEF = () => [{ id: "t", type: "trigger", label: "You send a message", text: "Starts when you message this agent" }, { id: "a", type: "agent", label: "Orlune thinks", text: "You help with the task. Work step by step and explain what you did." }, { id: "o", type: "output", label: "Reply in chat", text: "Shows the answer in the chat" }];
function abPush() { AB.undo.push(JSON.stringify(AB.steps)); if (AB.undo.length > 30) AB.undo.shift(); }
function abOpen() {
  if (document.getElementById("ab")) return;
  if (!AB.steps.length) { AB.steps = AB_DEF(); AB.name = ""; } AB.sel = null;
  const m = document.createElement("div"); m.id = "ab";
  m.innerHTML = `<div class="ab-top"><div class="ab-id"><img id="ab-face" alt=""><div><span class="ab-k">Agent builder</span><input id="ab-name" placeholder="Name your agent" maxlength="30" spellcheck="false"></div></div>
    <div class="ab-btns"><button id="ab-add" type="button">${o9ico(O9.plus, 14)}Add step</button><button id="ab-undo" type="button">${o9ico(O9.undo, 14)}Undo edit</button><button id="ab-json" type="button">${o9ico(O9.copy, 14)}Export JSON</button><button id="ab-save" class="go" type="button">Save agent</button><button id="ab-x" aria-label="Close" type="button">${o9ico(O9.x, 16)}</button></div></div>
    <div class="ab-body"><div class="ab-cv"><div class="ab-tools"><button id="ab-fit" type="button">Fit all</button><button id="ab-pause" type="button">Pause motion</button></div><div class="ab-stage" id="ab-stage"><svg class="ab-lines" id="ab-lines"></svg><div id="ab-nodes"></div></div></div>
      <aside class="ab-side"><h4>Mascot</h4><p>Pick who this agent is</p><div id="ab-masc" class="ab-masc"></div><h4>Connection stack</h4><p>Tools this agent can use</p><div id="ab-stack"></div><div class="ab-sel" id="ab-sel"></div></aside></div>`;
  document.body.appendChild(m); requestAnimationFrame(() => m.classList.add("on")); $("ab-name").value = AB.name; abMascots();
  $("ab-name").oninput = (e) => (AB.name = e.target.value);
  $("ab-x").onclick = abClose; $("ab-add").onclick = () => { AB.sel = null; abSel(true); }; $("ab-undo").onclick = () => { const p = AB.undo.pop(); if (!p) return toast("Nothing to undo"); AB.steps = JSON.parse(p); AB.sel = null; abPaint(); };
  $("ab-json").onclick = async () => { const j = JSON.stringify(abAgent(), null, 2); try { await navigator.clipboard.writeText(j); } catch (e) {} toast("Agent JSON copied"); };
  $("ab-save").onclick = abSave; $("ab-pause").onclick = () => { AB.paused = !AB.paused; $("ab").classList.toggle("paused", AB.paused); $("ab-pause").textContent = AB.paused ? "Resume motion" : "Pause motion"; };
  $("ab-fit").onclick = () => { AB.zoom = 1; abPaint(); }; window.addEventListener("resize", abLines); abPaint();
  document.addEventListener("keydown", abKey, true);
}
function abMascots() {
  const box = $("ab-masc"); if (!box || typeof MASCOTS === "undefined") return;
  box.innerHTML = Object.entries(MASCOTS).map(([k, m]) => `<button class="ab-mc${AB.mascot === k ? " on" : ""}" data-k="${k}" style="--ac:${m.accent}" type="button" title="${m.name}"><img src="agent-mascots/${k}/still.png" alt=""><span>${m.name}</span></button>`).join("");
  box.querySelectorAll(".ab-mc").forEach((b) => (b.onclick = () => { AB.mascot = b.dataset.k; abMascots(); }));
  abTick(true);
  const m = MASCOTS[AB.mascot], face = $("ab-face"), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (face) face.src = `agent-mascots/${AB.mascot}/${still ? "still.png" : "wave.webp"}`;
  if (face && !still) { abMascots.hold = true; delete face.dataset.w; clearTimeout(abMascots.t); abMascots.t = setTimeout(() => { abMascots.hold = false; abTick(true); }, 1900); }
  $("ab-name").placeholder = m.name; $("ab").style.setProperty("--ac", m.accent);
}
// each mascot in the builder follows its own agent: the one that is working shows its real state, the rest idle
function abTick(force) {
  const m = $("ab"); if (!m) return; const act = orlActive(), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const set = (img, k) => { const anim = act && act[0] === k ? act[1] : "idle", want = `agent-mascots/${k}/${still ? "still.png" : anim + ".webp"}`; if (img && (force || img.dataset.w !== want)) { img.dataset.w = want; img.removeAttribute("src"); void img.offsetWidth; img.src = want; } };
  m.querySelectorAll(".ab-mc").forEach((b) => set(b.querySelector("img"), b.dataset.k));
  const f = $("ab-face"); if (f && !abMascots.hold) set(f, AB.mascot);
}
setInterval(() => abTick(false), 500);
function abKey(e) { if (e.key === "Escape" && document.getElementById("ab")) { e.stopPropagation(); abClose(); } }
function abClose() { const m = $("ab"); if (!m) return; m.classList.remove("on"); document.removeEventListener("keydown", abKey, true); setTimeout(() => m.remove(), 180); }
function abToolList() {
  const t = typeof TOOL_INFO !== "undefined" ? Object.entries(TOOL_INFO).map(([k, v]) => ({ k, label: v.label, d: v.desc })) : [];
  return t;
}
function abAgent() {
  const tools = [...new Set(AB.steps.filter((s) => s.type === "tool").map((s) => s.tool))], flow = AB.steps.filter((s) => s.type === "tool" || s.type === "step").map((s, i) => `${i + 1}. ${s.type === "tool" ? "Use " + s.label + (s.text ? ": " + s.text : "") : s.label + (s.text ? ": " + s.text : "")}`);
  const brain = AB.steps.find((s) => s.type === "agent") || { text: "" };
  const mm = typeof MASCOTS !== "undefined" ? MASCOTS[AB.mascot] : null;
  return { name: AB.name.trim() || (mm ? mm.name : "My agent"), mascot: AB.mascot, about: (AB.steps.find((s) => s.type === "trigger") || {}).text || "", instructions: brain.text + (flow.length ? "\n\nFollow these steps in order:\n" + flow.join("\n") : ""), tools: tools.length ? tools : ["run_python"], mode: "high", steps: Math.max(6, Math.min(20, flow.length * 2 + 4)), color: mm ? mm.accent : "#60a5fa", flow: AB.steps };
}
function abSave() {
  const a = abAgent();
  const { flow, ...v } = a; state.settings.agents = state.settings.agents || []; state.settings.agents.push({ ...v, id: "u" + Date.now().toString(36), built: true }); save();
  toast("Saved. Find it under Agents"); abClose(); if (typeof paintAgents === "function") try { paintAgents(); } catch (e) {}
}
function abPos(i) { return { x: 36 + i * 196, y: 70 + (i % 2) * 62 }; }
function abPaint() {
  const nodes = $("ab-nodes"); if (!nodes) return; const kinds = { trigger: "Trigger", tool: "Tool", agent: "AI agent", step: "Step", output: "Delivery" };
  nodes.innerHTML = AB.steps.map((s, i) => { const p = abPos(i); return `<button class="ab-n n-${s.type}${AB.sel === s.id ? " sel" : ""}" data-id="${s.id}" style="left:${p.x}px;top:${p.y}px;--i:${i}" type="button"><em>${kinds[s.type]}</em><b>${o9(s.label)}</b><small>${o9(s.text || "")}</small></button>`; }).join("");
  nodes.querySelectorAll(".ab-n").forEach((n) => (n.onclick = () => { AB.sel = n.dataset.id; abPaint(); }));
  const st = $("ab-stage"); st.style.width = 36 + AB.steps.length * 196 + 40 + "px"; st.style.transform = `scale(${AB.zoom})`;
  const used = new Set(AB.steps.filter((s) => s.type === "tool").map((s) => s.tool));
  $("ab-stack").innerHTML = abToolList().map((t) => `<button class="ab-t${used.has(t.k) ? " on" : ""}" data-k="${t.k}" type="button" title="${o9(t.d)}"><i></i><span>${o9(t.label)}</span></button>`).join("") || `<p class="ab-none">No tools available</p>`;
  $("ab-stack").querySelectorAll(".ab-t").forEach((b) => (b.onclick = () => {
    abPush(); const k = b.dataset.k, at = AB.steps.findIndex((s) => s.type === "tool" && s.tool === k);
    if (at >= 0) AB.steps.splice(at, 1); else { const out = AB.steps.findIndex((s) => s.type === "output"); AB.steps.splice(out < 0 ? AB.steps.length : out, 0, { id: "s" + Date.now().toString(36), type: "tool", tool: k, label: TOOL_INFO[k].label, text: "" }); }
    AB.sel = null; abPaint();
  }));
  abSel(false); requestAnimationFrame(abLines);
}
function abLines() {
  const svg = $("ab-lines"), nodes = $("ab-nodes"); if (!svg || !nodes) return; const ns = [...nodes.children]; if (ns.length < 2) { svg.innerHTML = ""; return; }
  svg.setAttribute("width", $("ab-stage").offsetWidth); svg.setAttribute("height", 300);
  let d = "";
  for (let i = 0; i < ns.length - 1; i++) { const a = ns[i], b = ns[i + 1], x1 = a.offsetLeft + a.offsetWidth, y1 = a.offsetTop + a.offsetHeight / 2, x2 = b.offsetLeft, y2 = b.offsetTop + b.offsetHeight / 2, mx = (x1 + x2) / 2; d += `<path d="M${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" class="ln"/><path d="M${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" class="fl" style="animation-delay:${i * -0.4}s"/>`; }
  svg.innerHTML = d;
}
function abSel(adding) {
  const el = $("ab-sel"); if (!el) return; const s = AB.steps.find((x) => x.id === AB.sel);
  if (adding) { el.innerHTML = `<h4>Add a step</h4><label>After<select id="abs-after">${AB.steps.map((x, i) => `<option value="${i}">${o9(x.label)}</option>`).join("")}</select></label><label>What it does<input id="abs-label" maxlength="40" placeholder="e.g. Check the results" spellcheck="false"></label><button class="ab-do" id="abs-add" type="button">Insert step</button>`; $("abs-after").value = Math.max(0, AB.steps.length - 2); $("abs-label").focus(); $("abs-add").onclick = () => { const l = $("abs-label").value.trim(); if (!l) return toast("Say what the step does"); abPush(); AB.steps.splice(+$("abs-after").value + 1, 0, { id: "s" + Date.now().toString(36), type: "step", label: l, text: "" }); AB.sel = null; abPaint(); }; return; }
  if (!s) { el.innerHTML = `<p class="ab-none">Select a step to edit it, or add one</p>`; return; }
  const fixed = s.type === "trigger" || s.type === "output";
  el.innerHTML = `<h4>Edit step</h4><label>Name<input id="abs-label" maxlength="40" value="${o9(s.label)}" spellcheck="false"></label><label>${s.type === "agent" ? "Instructions" : "Details"}<textarea id="abs-text" rows="${s.type === "agent" ? 6 : 3}" spellcheck="false">${o9(s.text || "")}</textarea></label><div class="ab-row"><button class="ab-do" id="abs-ok" type="button">Update</button>${fixed || s.type === "agent" ? "" : `<button class="ab-rm" id="abs-rm" type="button">Remove selected</button>`}</div>`;
  $("abs-ok").onclick = () => { abPush(); s.label = $("abs-label").value.trim() || s.label; s.text = $("abs-text").value.trim(); abPaint(); };
  $("abs-rm")?.addEventListener("click", () => { abPush(); AB.steps = AB.steps.filter((x) => x.id !== s.id); AB.sel = null; abPaint(); });
}
// entry points: the Agents panel and the command palette
(function abEntry() {
  const acts = document.querySelector("#p-agents .acts"); if (acts && !$("ag-build")) { const b = document.createElement("button"); b.className = "btn"; b.id = "ag-build"; b.textContent = "Agent builder"; b.onclick = () => { closePanels(); abOpen(); }; acts.appendChild(b); }
  if (typeof paletteActions === "function") { const base = paletteActions; paletteActions = function () { const l = base.apply(this, arguments); try { l.push({ label: "Open the Agent builder", run: () => abOpen() }); } catch (e) {} return l; }; }
})();

// =============== 6. tokens: grid, Skyline, streak chips ===============
(function tokens() {
  const act = $("pf2-act"); if (!act || typeof pfChart !== "function") return;
  const tabs = $("pf2-tabs"); tabs.querySelector('[data-v="daily"]').textContent = "Grid"; const sk = document.createElement("button"); sk.dataset.v = "skyline"; sk.setAttribute("role", "tab"); sk.textContent = "Skyline"; tabs.querySelector('[data-v="daily"]').after(sk);
  const head = document.createElement("div"); head.className = "tk-head"; head.id = "tk-head"; act.querySelector(".pf2-h").after(head);
  const foot = document.createElement("div"); foot.className = "tk-foot"; foot.id = "tk-foot"; act.appendChild(foot);
  const base = pfChart;
  pfChart = function (animate) {
    const cells = pfDays(), total = cells.reduce((n, c) => n + c.t, 0), max = Math.max(1, ...cells.map((c) => c.t)), st = usageStats(), best = cells.reduce((b, c) => (c.t > b.t ? c : b), { t: 0, d: new Date() });
    head.innerHTML = `<b>${tokFmt(total)}</b> tokens in the last year`;
    foot.innerHTML = `<div class="tk-chips"><span><small>Current streak</small><b>${st.cur} ${st.cur === 1 ? "day" : "days"}</b></span><span><small>Longest streak</small><b>${st.longestRun} ${st.longestRun === 1 ? "day" : "days"}</b></span><span><small>Busiest day</small><b>${best.t ? best.d.toLocaleDateString("en", { month: "short", day: "numeric" }) : "None yet"}</b>${best.t ? `<small>${tokFmt(best.t)} tokens</small>` : ""}</span></div><div class="tk-leg">Less<i class="hm l0"></i><i class="hm l1"></i><i class="hm l2"></i><i class="hm l3"></i><i class="hm l4"></i>More</div>`;
    if (pfView !== "skyline") { $("pf2-chart").classList.remove("sky"); return base(animate); }
    const box = $("pf2-chart"), months = $("pf2-months"); months.hidden = true; box.className = "pf2-chart v-skyline";
    const cols = Math.ceil(cells.length / 7);
    box.innerHTML = `<div class="sky"><div class="sky-p">${cells.map((c, i) => { const l = level(c.t, max), h = c.t ? 3 + (c.t / max) * 38 : 0; return `<div class="sk l${l}" style="--c:${Math.floor(i / 7)};--r:${i % 7};--h:${h.toFixed(1)}px;--d:${Math.floor(i / 7) * 12}ms" data-i="${i}" data-t="${c.t}"><u class="t"></u><u class="f"></u><u class="s"></u></div>`; }).join("")}</div></div>`;
    box.querySelector(".sky-p").style.setProperty("--cols", cols);
  };
  const t = $("pf2-tip"); document.addEventListener("pointermove", (e) => { const s = e.target.closest && e.target.closest(".sk"); if (!s || !t) return; const c = pfDays()[+s.dataset.i]; t.textContent = `${c.d.toLocaleDateString("en", { month: "short", day: "numeric" })} · ${c.t ? tokFmt(c.t) + " tokens" : "no activity"}`; t.hidden = false; const host = act.getBoundingClientRect(), r = s.getBoundingClientRect(); t.style.left = Math.max(8, Math.min(host.width - t.offsetWidth - 8, r.left - host.left + r.width / 2 - t.offsetWidth / 2)) + "px"; t.style.top = r.top - host.top - 34 + "px"; });
})();

const ORL_LOOK = ["list_files", "read_file", "file_info", "find_in_files", "folder_overview", "search_knowledge", "web_research", "web_search", "web_fetch"];
function orlActive() { // what the running chat's agent is doing: [mascot, animation, words]
    if (typeof generating === "undefined" || !generating) return null;
    const c = cur(), a = c && c.agent && typeof agentById === "function" ? agentById(c.agent.id) : null; if (!a) return null;
    const m = [...c.messages].reverse().find((x) => x.role !== "user") || {}, step = (m.steps || []).find((s) => s.status === "running");
    if (step) { const lbl = (STEP_LABEL[step.name] || [TOOL_INFO[step.name]?.label || step.name])[0]; return [agentMascot(a), ORL_LOOK.includes(step.name) ? "listen" : "working", lbl, a.name]; }
    return [agentMascot(a), m.content ? "talk" : "think", m.content ? "Typing" : "Thinking", a.name];
  }

// =============== 7. the crew: every agent mascot in the Agents panel, with what it is doing right now ===============
(function crew() {
  const p = $("p-agents"); if (!p || typeof MASCOTS === "undefined") return;
  const box = document.createElement("section"); box.id = "ag-crew"; box.setAttribute("aria-label", "Your agents");
  box.innerHTML = Object.entries(MASCOTS).map(([k, m]) => `<div class="cr" data-k="${k}" style="--ac:${m.accent}"><img alt=""><b>${m.name}</b><span class="cr-bar"><i></i><em>Idle</em></span><small></small></div>`).join("");
  (p.querySelector(".ag-safe") || p.querySelector(".ag-intro") || p.querySelector(".p-head")).after(box);
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  function paint() {
    if (!p.classList.contains("on")) return; const act = orlActive();
    const users = {}; (typeof allAgents === "function" ? allAgents() : []).forEach((a) => { const k = agentMascot(a); (users[k] = users[k] || []).push(a.name); });
    box.querySelectorAll(".cr").forEach((el) => {
      const k = el.dataset.k, busy = act && act[0] === k, anim = busy ? act[1] : "sleep", key = anim + (still() ? ":s" : "");
      if (el.dataset.a !== key) { el.dataset.a = key; el.querySelector("img").src = `agent-mascots/${k}/${still() ? "still.png" : anim + ".webp"}`; }
      el.classList.toggle("busy", !!busy); el.querySelector("em").textContent = busy ? `${act[2]}…` : "Idle";
      el.querySelector("small").textContent = busy ? act[3] : (users[k] || []).slice(0, 2).join(", ") || "Not used yet";
    });
  }
  setInterval(paint, 400);
  const base = openPanel; openPanel = function (name) { const r = base.apply(this, arguments); if (name === "agents") setTimeout(paint, 30); return r; };
})();
