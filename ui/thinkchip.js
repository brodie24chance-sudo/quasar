"use strict";
// The thinking chip: a signal-bars icon and the level's name. Click it and the bars climb one step and the name changes;
// at Overdrive the tallest bar punches through the top of the meter. Right-click for the slider.

const TC = [["low", "Low"], ["medium", "Medium"], ["high", "High"], ["ultramode", "Overdrive"]];
let tcPrev = -1;

function tcPaint() {
  const b = $("mode-btn"); if (!b) return;
  const k = typeof modeKey === "function" ? modeKey() : "high", i = Math.max(0, TC.findIndex((x) => x[0] === k)), name = TC[i][1];
  b.dataset.lv = String(i); b.classList.toggle("tc-od", i === 3);
  b.innerHTML = `<span class="tbars" aria-hidden="true"><i></i><i></i><i></i><u></u></span><span class="tl">${name}</span>`;
  b.title = "Click to raise the thinking level (right-click for the slider, Ctrl+T cycles)";
  b.setAttribute("aria-label", "Thinking: " + name);
  if (tcPrev >= 0 && tcPrev !== i && !fxReduced()) {
    const bars = b.querySelector(".tbars"); bars.classList.add(i > tcPrev || (tcPrev === 3 && i === 0) ? "tc-up" : "tc-down");
    if (i === 3) { b.classList.add("tc-break"); setTimeout(() => b.classList.remove("tc-break"), 1100); }
    setTimeout(() => bars.classList.remove("tc-up", "tc-down"), 520);
  }
  tcPrev = i;
}
const basePaintModeTC = paintMode;
paintMode = function () { basePaintModeTC(); tcPaint(); };
$("mode-btn").onclick = (e) => {
  e.stopPropagation(); if (typeof slOpen !== "undefined" && slOpen) slClose();
  if (generating) return toast("Wait for the reply to finish first");
  const i = TC.findIndex((x) => x[0] === modeKey());
  setMode(TC[(i + 1) % TC.length][0]);
};
$("mode-btn").addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); typeof slOpen !== "undefined" && slOpen ? slClose() : slOpenPop(); });
tcPaint();

// turning Overdrive on or off restarts the engine: do it quietly in the background instead of covering the screen
async function tcQuietReady(label) {
  const b = $("mode-btn"); b.classList.add("tc-wait"); b.title = label + " is getting ready…";
  const t0 = Date.now();
  for (;;) {
    let s; try { s = await api().get_status(); } catch (e) { await sleep(400); continue; }
    if (s.state === "ready") { port = s.port; if (typeof nCtx !== "undefined") nCtx = 0; setChip(s); b.classList.remove("tc-wait"); tcPaint(); toast(label + " is ready"); return true; }
    if (s.state === "error") { b.classList.remove("tc-wait"); tcPaint(); toast(s.message || "The engine could not restart"); return false; }
    if (Date.now() - t0 > 240000) { b.classList.remove("tc-wait"); return false; }
    await sleep(500);
  }
}
setMode = async function (id) {
  const was = modeKey(); state.settings.mode = id; state.settings.think = MODES[id].think; save(); paintMode();
  if (!!MODES[id].turbo !== !!MODES[was].turbo) {
    const r = await api().set_turbo(!!MODES[id].turbo);
    if (r.reloading) tcQuietReady(MODES[id].turbo ? "Overdrive" : "The engine"); // no await: you can keep using the app
  }
  if (id === "ultramode") { Mascot.emote("happy", 12); toast("Overdrive engaged"); } else toast(MODES[id].label + " thinking");
};
