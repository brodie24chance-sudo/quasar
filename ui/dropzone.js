"use strict";
// Drag a file or folder toward the message box and it reaches for you: it expands, leans toward the pointer on a spring,
// a soft glow follows, and the words change from "Bring it closer" to "Let go to add it". Dropping decides by kind:
// pictures are attached, a folder becomes the project (Code) or opens the File Helper (Chat), a file does the same.

const DZ_NEAR = 180, DZ_MAX_PULL = 10;
const DZ = { on: false, near: false, over: false, last: 0, x: 0, y: 0, s: 1, vx: 0, vy: 0, vs: 0, tx: 0, ty: 0, ts: 1, gx: 0, gy: 0, raf: 0, t: 0 };
const dzFiles = (dt) => !!dt && [...(dt.types || [])].includes("Files");
const dzReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

(function buildDz() {
  const box = $("box"); if (!box) return;
  const el = document.createElement("div"); el.id = "dz"; el.setAttribute("aria-hidden", "true");
  el.innerHTML = `<i class="dz-glow"></i><div class="dz-in"><div class="dz-ico"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7.5A1.5 1.5 0 0 0 6 4.5v15A1.5 1.5 0 0 0 7.5 21h9a1.5 1.5 0 0 0 1.5-1.5V7z"/><path d="M14 3v4h4"/><path d="M12 17v-5m0 0-2 2m2-2 2 2"/></svg></div><b id="dz-t">Drop it here</b><span id="dz-s"></span></div>`;
  box.appendChild(el);
})();

function dzTexts() {
  const code = document.body.classList.contains("code-mode");
  $("dz-t").textContent = DZ.over ? "Let go to add it" : "Bring it closer";
  $("dz-s").textContent = code ? "Drop a folder to make it the project, or a file to look at" : "Pictures, a file or a whole folder";
}
function dzSet(on, near, over) {
  const box = $("box"); if (!box) return;
  const was = DZ.on && DZ.near;
  DZ.on = on; DZ.near = near; DZ.over = over;
  box.classList.toggle("dz-on", on && near); box.classList.toggle("dz-over", on && over);
  if (on && near) dzTexts();
  if (on) { cancelAnimationFrame(DZ.raf); DZ.t = performance.now(); DZ.raf = requestAnimationFrame(dzStep); }
}
function dzStep(now) {
  const dt = Math.min(0.032, (now - DZ.t) / 1000); DZ.t = now;
  // a spring each for the lean (x, y) and the swell (scale): stiff and a little under-damped, so it settles with a hint of life
  const k = 280, c = 24, m = 0.65, box = $("box");
  const go = (p, v, target) => { const a = (-k * (p - target) - c * v) / m; v += a * dt; return [p + v * dt, v]; };
  [DZ.x, DZ.vx] = go(DZ.x, DZ.vx, DZ.tx); [DZ.y, DZ.vy] = go(DZ.y, DZ.vy, DZ.ty); [DZ.s, DZ.vs] = go(DZ.s, DZ.vs, DZ.ts);
  box.style.translate = `${DZ.x.toFixed(2)}px ${DZ.y.toFixed(2)}px`; box.style.scale = DZ.s.toFixed(4);
  const g = $("dz").firstElementChild; g.style.transform = `translate3d(${DZ.gx.toFixed(1)}px,${DZ.gy.toFixed(1)}px,0)`;
  const calm = Math.abs(DZ.x - DZ.tx) < 0.05 && Math.abs(DZ.y - DZ.ty) < 0.05 && Math.abs(DZ.s - DZ.ts) < 0.0005 && Math.abs(DZ.vx) + Math.abs(DZ.vy) + Math.abs(DZ.vs) < 0.01;
  if (!DZ.on && calm) { box.style.translate = ""; box.style.scale = ""; return; }
  DZ.raf = requestAnimationFrame(dzStep);
}
function dzReset() { DZ.tx = DZ.ty = 0; DZ.ts = 1; DZ.gx = DZ.gy = 0; dzSet(false, false, false); }

window.addEventListener("dragover", (e) => {
  if (!dzFiles(e.dataTransfer)) return;
  const box = $("box"); if (!box || !box.offsetParent || document.querySelector(".panel.on")) return;
  DZ.last = performance.now();
  const r = box.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const ex = Math.max(Math.abs(e.clientX - cx) - r.width / 2, 0), ey = Math.max(Math.abs(e.clientY - cy) - r.height / 2, 0);
  const dist = Math.hypot(ex, ey), mr = ($("main") || box).getBoundingClientRect(), over = e.clientX >= mr.left && e.clientX <= mr.right && e.clientY >= mr.top && e.clientY <= mr.bottom;
  const prox = over ? 1 : Math.max(0, 1 - dist / DZ_NEAR);
  if (prox === 0) return dzReset();
  const dx = e.clientX - cx, dy = e.clientY - cy, d = Math.max(Math.hypot(dx, dy), 1), pull = over ? 0 : prox * DZ_MAX_PULL;
  const calm = dzReduced();
  DZ.tx = calm ? 0 : (dx / d) * pull; DZ.ty = calm ? 0 : (dy / d) * pull; DZ.ts = calm ? 1 : over ? 1.02 : 1.008;
  DZ.gx = calm ? 0 : Math.max(-r.width / 2, Math.min(r.width / 2, dx)); DZ.gy = calm ? 0 : Math.max(-r.height / 2, Math.min(r.height / 2, dy));
  const wasOver = DZ.over, wasNear = DZ.near;
  dzSet(true, true, over);
  if (wasOver !== over || !wasNear) dzTexts();
}, true);
["dragend", "drop"].forEach((t) => window.addEventListener(t, dzReset, true));
window.addEventListener("dragleave", (e) => { if (!e.relatedTarget) dzReset(); }, true);
setInterval(() => { if (DZ.on && performance.now() - DZ.last > 280) dzReset(); }, 140);
// the old full-screen overlay stays for update zips only
window.addEventListener("dragenter", (e) => {
  const zip = [...(e.dataTransfer?.items || [])].some((i) => /zip/.test(i.type));
  if (!zip && $("drop")) setTimeout(() => ($("drop").hidden = true), 0);
});

// ---------- what a drop does (the app sends real paths, because a web page cannot see them) ----------
const DZ_IMG = /\.(png|jpe?g|gif|webp|bmp)$/i;
const dzName = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p;
const dzDir = (p) => p.replace(/[\\/][^\\/]*$/, "") || p;
window.onPathsDropped = function (items) {
  items = (items || []).filter((i) => i.dir || !DZ_IMG.test(i.path)); // pictures are attached by the page itself
  if (!items.length) return;
  if (generating) return toast("Wait for the reply to finish first");
  const folder = items.find((i) => i.dir), file = items.find((i) => !i.dir), code = document.body.classList.contains("code-mode");
  const extra = items.length > 1 ? ` (and ${items.length - 1} more, one at a time for now)` : "";
  if (code) {
    const path = folder ? folder.path : dzDir(file.path), name = dzName(path);
    let c = cur();
    if (!isCodeChat(c) || c.messages.length) { newChat(); c = cur(); }
    if (!c.agent) c.agent = { id: "code", ws: "", file: "" };
    c.agent.ws = path; state.settings.codeWs = path; save(); paintAgentBar();
    if (!folder) { $("input").value = `Read ${dzName(file.path)} and explain what it does.`; autosize(); }
    $("input").focus(); toast(folder ? `Project folder: ${name}${extra}` : `Looking in ${name}${extra}`);
    return;
  }
  const agent = agentById("files"); if (!agent) return toast("The File Helper agent is missing");
  if (folder) { startAgentChat(agent, folder.path, ""); $("input").value = "Give me an overview of this folder: what's in it and anything worth knowing."; }
  else { startAgentChat(agent, dzDir(file.path), dzName(file.path)); $("input").value = "Look at this file and tell me what it is and what's in it."; }
  autosize(); $("input").focus(); Mascot.emote("curious", 10); toast((folder ? "Opened " : "Looking at ") + dzName((folder || file).path) + extra);
};
