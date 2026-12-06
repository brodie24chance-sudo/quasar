"use strict";
// The Orlune mascot: an ASCII animation above the newest answer. Loop states (idle, think, talk, working, listen, sleep, sad)
// keep playing; one-shot states (blink, wave, happy, surprised, confused) play once and return to idle. Everything else on
// screen shows the still frame, and so does anyone who asked for reduced motion. Files and timings: mascot/manifest.json.
const Mascot = (() => {
  const MS = { idle: [3600, 1], blink: [640, 0], listen: [2400, 1], think: [2880, 1], talk: [1680, 1], working: [1920, 1], happy: [1280, 0], surprised: [960, 0], sleep: [4400, 1], confused: [1680, 0], sad: [2880, 1], wave: [1840, 0] };
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let force = null, forceUntil = 0, n = 0, lastBlink = Date.now(), wasStreaming = false, enabled = true;
  const url = (s, restart) => (still() ? "mascot/still.png" : `mascot/${s}.webp${restart ? "?r=" + ++n : ""}`);
  const lastAi = () => { const l = document.querySelectorAll("#messages .line.ai"); return l[l.length - 1] || null; };
  function img(line) {
    const body = line.querySelector(".body"); if (!body) return null;
    let i = body.querySelector(":scope > .msc"); if (!i) { i = document.createElement("img"); i.className = "msc"; i.alt = ""; i.draggable = false; i.src = "mascot/still.png"; body.prepend(i); }
    return i;
  }
  function want(line) {
    if (force && Date.now() < forceUntil) return force;
    force = null;
    if (line.classList.contains("streaming")) return line.querySelector(".step.running") ? "working" : line.querySelector(".answer:not(:empty)") ? "talk" : "think";
    if (line.querySelector(".step.running")) return "working";
    return "idle";
  }
  function play(state, restart) { force = state; forceUntil = Date.now() + (MS[state] ? MS[state][0] : 1500) + 80; apply(restart); }
  function apply(restart) {
    document.querySelectorAll("#messages .line.ai .msc").forEach((i) => { if (i.closest(".line") !== lastAi()) { i.dataset.s = ""; i.src = "mascot/still.png"; } });
    const line = lastAi(); if (!line) return; const i = img(line); if (!i) return; const s = want(line);
    if (i.dataset.s !== s || restart) { i.dataset.s = s; i.src = url(s, restart || !MS[s][1]); }
  }
  setInterval(() => {
    if (!enabled || document.hidden) return; const line = lastAi(); if (!line) return;
    const streaming = line.classList.contains("streaming");
    if (wasStreaming && !streaming && !force) { const o = typeof lastOutcome !== "undefined" ? lastOutcome : "happy"; play(o === "happy" ? "happy" : o === "confused" ? "confused" : "sad", true); }
    else if (!streaming && !force && Date.now() - lastBlink > 7000 + Math.random() * 4000) { lastBlink = Date.now(); play("blink", true); }
    wasStreaming = streaming; apply(false);
  }, 250);
  const map = { happy: "happy", confused: "confused", curious: "surprised", surprised: "surprised", sad: "sad", hurt: "sad", angry: "confused", wave: "wave" };
  return {
    set: (s) => { if (s === "dead") play("sleep", false); },
    emote: (e) => { if (map[e]) play(map[e], true); }, happy: () => play("happy", true),
    wave: () => play("wave", true), goTo() {}, perch() {}, home() {}, fetch() {}, enable: (on) => { enabled = on !== false; },
  };
})();
