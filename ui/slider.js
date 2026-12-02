"use strict";
// The thinking picker as a slider: drag the knob along four stops. It follows the pointer 1:1, carries your release
// speed into a spring that settles on a stop, and can be grabbed again mid-flight.

const SL_STOPS = [
  ["low", "Low", "No thinking, fastest replies"],
  ["medium", "Medium", "Thinks briefly first"],
  ["high", "High", "Thinks properly, a good default"],
  ["ultramode", "Overdrive", "Deep thinking plus the speed boost"],
];
const SL_PAD = 18; // knob radius: the centre of the knob runs from PAD to width - PAD
let slOpen = false, slX = 0, slV = 0, slRaf = 0, slDrag = null, slShown = 2, slW = 264;

(function buildThinkPop() {
  const pop = document.createElement("div"); pop.id = "think-pop"; pop.hidden = true; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Thinking");
  pop.innerHTML = `<div class="tp-head"><div class="tp-titles"><div class="tp-title" id="tp-title">High</div><button class="tp-sub" id="tp-sub" type="button"></button></div>
      <button class="tp-reset" id="tp-reset" type="button" title="Back to the default" aria-label="Reset thinking"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/></svg></button></div>
    <div class="tp-track" id="tp-track" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="3" aria-valuenow="2" aria-label="Thinking level"><div class="tp-rail"></div><div class="tp-fill" id="tp-fill"></div>
      ${SL_STOPS.map((s, i) => `<i class="tp-dot" data-i="${i}"></i>`).join("")}<div class="tp-knob" id="tp-knob"></div></div>
    <div class="tp-labels">${SL_STOPS.map((s, i) => `<button type="button" data-i="${i}">${s[1]}</button>`).join("")}</div>`;
  $("mode-btn").closest(".sel").appendChild(pop);
  $("mode-btn").onclick = (e) => { e.stopPropagation(); slOpen ? slClose() : slOpenPop(); };
  document.addEventListener("pointerdown", (e) => { if (slOpen && !e.target.closest("#think-pop") && !e.target.closest("#mode-btn")) slClose(); }, true);
  document.addEventListener("keydown", (e) => { if (slOpen && e.key === "Escape") { e.stopPropagation(); slClose(); $("input").focus(); } }, true);
  const track = $("tp-track");
  track.addEventListener("pointerdown", slDown);
  track.addEventListener("pointermove", slMove);
  track.addEventListener("pointerup", slUp);
  track.addEventListener("pointercancel", slUp);
  track.addEventListener("keydown", (e) => {
    const k = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -9, End: 9 }[e.key]; if (!k) return;
    e.preventDefault(); const i = Math.max(0, Math.min(3, (k === -9 ? 0 : k === 9 ? 3 : slNearest(slX) + k))); slCommit(i, 0);
  });
  pop.querySelector(".tp-labels").onclick = (e) => { const b = e.target.closest("button[data-i]"); if (b) slCommit(+b.dataset.i, 0); };
  $("tp-reset").onclick = () => slCommit(slIndexOf(document.body.classList.contains("code-mode") ? "medium" : "high"), 0);
  $("tp-sub").onclick = () => { slClose(); $("model-btn").click(); };
})();

const slIndexOf = (key) => Math.max(0, SL_STOPS.findIndex((s) => s[0] === key));
const slStopX = (i) => SL_PAD + (slW - 2 * SL_PAD) * (i / 3);
const slNearest = (x) => Math.max(0, Math.min(3, Math.round(((x - SL_PAD) / (slW - 2 * SL_PAD)) * 3)));
const slReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function slMeasure() { const t = $("tp-track"); slW = t.getBoundingClientRect().width || 264; }
function slPaint() {
  const k = $("tp-knob"), f = $("tp-fill");
  k.style.transform = `translate3d(${slX - SL_PAD}px,0,0)`;
  f.style.width = Math.max(0, slX) + "px";
  // the words follow the knob while you drag, so you see what you are about to pick
  const i = slNearest(slX), s = SL_STOPS[i];
  if (i !== slShown) { slShown = i; slText(i); }
  $("tp-track").setAttribute("aria-valuenow", String(i));
  $("tp-track").style.setProperty("--tp-p", String(Math.max(0, Math.min(1, (slX - SL_PAD) / (slW - 2 * SL_PAD)))));
}
function slText(i) {
  const s = SL_STOPS[i], t = $("tp-title");
  t.textContent = s[1]; t.dataset.k = s[0];
  const model = (typeof lastStatus !== "undefined" && lastStatus && lastStatus.model) ? parseModel(lastStatus.model, 0).pretty : "";
  $("tp-sub").innerHTML = `<span>${esc(s[2])}</span>`;
  $("tp-sub").title = model ? "Using " + model + ". Click to change the model." : "";
  $("tp-sub").classList.toggle("has-model", !!model);
  document.querySelectorAll("#think-pop .tp-labels button").forEach((b) => b.classList.toggle("on", +b.dataset.i === i));
  document.querySelectorAll("#think-pop .tp-dot").forEach((d) => d.classList.toggle("on", +d.dataset.i <= i));
  $("think-pop").dataset.k = s[0];
}

// a spring that starts from where the knob is and the speed it was going (px/s), never from the target
function slSpring(target, v0) {
  cancelAnimationFrame(slRaf);
  if (slReduced()) { slX = target; slV = 0; slPaint(); return; }
  const response = 0.34, damping = Math.abs(v0) > 240 ? 0.82 : 1; // a flick may overshoot a touch; a tap or key press never does
  const w = (2 * Math.PI) / response, k = w * w, c = 2 * damping * w;
  let last = performance.now(); slV = v0;
  const step = (now) => {
    const dt = Math.min(0.032, (now - last) / 1000); last = now;
    const a = -k * (slX - target) - c * slV; slV += a * dt; slX += slV * dt; slPaint();
    if (Math.abs(slX - target) < 0.15 && Math.abs(slV) < 4) { slX = target; slV = 0; slPaint(); return; }
    slRaf = requestAnimationFrame(step);
  };
  slRaf = requestAnimationFrame(step);
}
// where a flick would come to rest: Apple's projection, then pick the stop nearest to that
const slProject = (v) => ((v / 1000) * 0.998) / (1 - 0.998);
const slRubber = (over, dim = 40, c = 0.55) => (over * dim * c) / (dim + c * Math.abs(over));

function slDown(e) {
  if (e.button > 0) return;
  const t = $("tp-track"); t.setPointerCapture(e.pointerId); cancelAnimationFrame(slRaf); slMeasure();
  const r = t.getBoundingClientRect(), x = e.clientX - r.left, onKnob = Math.abs(x - slX) < SL_PAD + 6;
  slDrag = { id: e.pointerId, grab: onKnob ? x - slX : 0, hist: [[performance.now(), x]], moved: false, startX: x };
  t.classList.add("drag"); $("tp-knob").classList.add("down");
  if (!onKnob) { slDrag.grab = 0; slX = Math.max(SL_PAD, Math.min(slW - SL_PAD, x)); slPaint(); } // a press on the rail pulls the knob under your finger
}
function slMove(e) {
  if (!slDrag || e.pointerId !== slDrag.id) return;
  const r = $("tp-track").getBoundingClientRect(), x = e.clientX - r.left;
  slDrag.hist.push([performance.now(), x]); if (slDrag.hist.length > 6) slDrag.hist.shift();
  if (Math.abs(x - slDrag.startX) > 3) slDrag.moved = true;
  let nx = x - slDrag.grab, lo = SL_PAD, hi = slW - SL_PAD;
  if (nx < lo) nx = lo + slRubber(nx - lo); else if (nx > hi) nx = hi + slRubber(nx - hi);
  slX = nx; slPaint();
}
function slUp(e) {
  if (!slDrag || e.pointerId !== slDrag.id) return;
  const h = slDrag.hist, a = h[0], b = h[h.length - 1];
  const v = h.length > 1 && b[0] > a[0] ? ((b[1] - a[1]) / (b[0] - a[0])) * 1000 : 0; // px per second at release
  slDrag = null; $("tp-track").classList.remove("drag"); $("tp-knob").classList.remove("down");
  slCommit(slNearest(slX + slProject(v) * 0.6), v);
}
function slCommit(i, v) {
  const was = modeKey(), id = SL_STOPS[i][0];
  slSpring(slStopX(i), v);
  if (id !== was && typeof setMode === "function" && !generating) setMode(id);
  else if (generating && id !== was) toast("Wait for the reply to finish first");
}

function slOpenPop() {
  const pop = $("think-pop"); pop.hidden = false; slOpen = true;
  $("mode-btn").setAttribute("aria-expanded", "true");
  slMeasure(); slShown = -1;
  const i = slIndexOf(modeKey()); slX = slStopX(i); slPaint(); slText(i);
  pop.classList.remove("in"); void pop.offsetWidth; pop.classList.add("in");
  $("tp-track").focus({ preventScroll: true });
}
function slClose() {
  const pop = $("think-pop"); if (!slOpen) return;
  cancelAnimationFrame(slRaf); slOpen = false; $("mode-btn").setAttribute("aria-expanded", "false");
  pop.classList.remove("in"); pop.classList.add("out");
  setTimeout(() => { if (!slOpen) { pop.hidden = true; pop.classList.remove("out"); } }, slReduced() ? 0 : 140);
}
// if the level changes some other way (Ctrl+T, the palette), the open slider follows
const baseSetModeSL = paintMode;
paintMode = function () { baseSetModeSL(); if (slOpen && !slDrag) { const i = slIndexOf(modeKey()); slSpring(slStopX(i), 0); } };
