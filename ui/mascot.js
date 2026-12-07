"use strict";
// The Orlune mascot: an ASCII animation beside the newest answer. Agent chats use that agent's own mascot (Cobalt, Mint,
// Amber, Violet, Rose or Silver, from agent-mascots/manifest.json). Loop states (idle, think, talk, working, listen, sleep,
// sad) keep playing; one-shot states (blink, wave, happy, surprised, confused) play once and return to idle. Older answers
// show the still frame, and so does anyone who asked for reduced motion.
const MASCOTS = {
  cobalt: { name: "Cobalt", accent: "#4592ff" }, mint: { name: "Mint", accent: "#4ff2b9" }, amber: { name: "Amber", accent: "#ffab41" },
  violet: { name: "Violet", accent: "#ae76ff" }, rose: { name: "Rose", accent: "#ff74a4" }, silver: { name: "Silver", accent: "#d5e5f5" },
};
const MASCOT_FOR = { code: "cobalt", coder: "violet", analyst: "cobalt", researcher: "mint", math: "amber", files: "amber", writer: "rose", mcp: "silver" };
function agentMascot(a) {
  if (!a) return "";
  if (a.mascot && MASCOTS[a.mascot]) return a.mascot;
  if (MASCOT_FOR[a.id]) return MASCOT_FOR[a.id];
  const c = String(a.color || "").toLowerCase(), near = { "#38bdf8": "cobalt", "#4ade80": "mint", "#facc15": "amber", "#fb923c": "amber", "#a78bfa": "violet", "#f472b6": "rose", "#f87171": "rose", "#e5e7eb": "silver" };
  return near[c] || "cobalt";
}
const mascotStill = (v) => (v && MASCOTS[v] ? `agent-mascots/${v}/still.png` : "mascot/still.png");

// Chat and Code have no mascot: they get a large thinking orb (vendor/thinking-orbs) in colours no other orb in the app uses.
const AVATAR = {
  chat: [[244, 238, 255], [196, 170, 255], [139, 110, 255], [236, 120, 214], [92, 218, 232], [196, 170, 255], [244, 238, 255]],
  code: [[232, 255, 245], [120, 242, 190], [38, 196, 150], [90, 214, 255], [150, 255, 120], [120, 242, 190], [232, 255, 245]],
  fail: [[255, 220, 220], [255, 130, 130], [220, 60, 70], [255, 150, 90], [220, 60, 70], [255, 130, 130], [255, 220, 220]],
};
function avatarOrb(cv, state, kind, old) {
  const o = cv._orb;
  o.state = { think: "solving", talk: "composing", working: "connecting" }[state] || "breathing";
  o.pal = AVATAR[state === "fail" ? "fail" : kind];
  if (o.still !== old) { o.still = old; o.drawnStill = false; } // older answers hold still
}

const Mascot = (() => {
  const MS = { done: [1440, 0], fail: [2120, 0], idle: [3600, 1], blink: [640, 0], listen: [2400, 1], think: [2880, 1], talk: [1680, 1], working: [1920, 1], happy: [1280, 0], surprised: [960, 0], sleep: [4400, 1], confused: [1680, 0], sad: [2880, 1], wave: [1840, 0] };
  const VMS = {}; // per-variant timings from the manifest
  fetch("agent-mascots/manifest.json").then((r) => r.json()).then((m) => { for (const [k, v] of Object.entries(m.variants || {})) { VMS[k] = {}; for (const [s, a] of Object.entries(v.animations || {})) VMS[k][s] = [a.durationMs, a.loop ? 1 : 0]; } }).catch(() => {});
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let force = null, forceUntil = 0, n = 0, lastBlink = Date.now(), wasStreaming = false, enabled = true;
  const variant = () => { const c = typeof cur === "function" ? cur() : null; const a = c && c.agent && typeof agentById === "function" ? agentById(c.agent.id) : null; return a && a.id !== "code" ? agentMascot(a) : ""; }; // "" = Chat or Code: the moon, no mascot
  const ms = (v, s) => (v && VMS[v] && VMS[v][s]) || MS[s] || [1500, 0];
  const url = (v, s) => (still() ? mascotStill(v) : `agent-mascots/${v}/${s}.webp`);
  const setSrc = (i, u, restart) => { if (restart || i.getAttribute("src") === u) { i.removeAttribute("src"); void i.offsetWidth; } i.src = u; }; // no query strings: the app's file server does not accept them
  const lastAi = () => { const l = document.querySelectorAll("#messages .line.ai"); return l[l.length - 1] || null; };
  function img(line, v) {
    const body = line.querySelector(".body"); if (!body) return null;
    let i = body.querySelector(":scope > .msc"); if (i && (i.tagName === "CANVAS") !== !v) { i.remove(); i = null; }
    if (!i && !v) { if (typeof Orbs === "undefined" || !Orbs) return null; i = Orbs.make("breathing", 64); i.classList.add("msc"); /* the engine has presets for 20 and 64 only; CSS shows it at 52 */ body.prepend(i); }
    if (!i) { i = document.createElement("img"); i.className = "msc"; i.alt = ""; i.draggable = false; i.onerror = () => { const st = mascotStill(variant()); if (i.getAttribute("src") !== st) { i.dataset.s = "still"; i.src = st; } }; i.src = mascotStill(v); body.prepend(i); }
    if (!body.querySelector(":scope > .ans-who")) {
      const c = typeof cur === "function" ? cur() : null, a = c && c.agent && typeof agentById === "function" ? agentById(c.agent.id) : null;
      const who = document.createElement("div"); who.className = "ans-who"; who.innerHTML = `<b>${esc(a ? a.name : "Orlune")}</b>`;
      if (v && MASCOTS[v]) line.style.setProperty("--who", MASCOTS[v].accent);
      i.after(who);
    }
    return i;
  }
  function want(line) {
    if (force && Date.now() < forceUntil) return force;
    force = null;
    if (line.classList.contains("streaming")) return line.querySelector(".step.running") ? "working" : line.querySelector(".answer:not(:empty)") ? "talk" : "think";
    if (line.querySelector(".step.running")) return "working";
    return "idle";
  }
  function play(state, restart) { force = state; forceUntil = Date.now() + ms(variant(), state)[0] + 80; apply(restart); }
  function apply(restart) {
    const last = lastAi(), v = variant();
    const kind = typeof isCodeChat === "function" && isCodeChat(typeof cur === "function" ? cur() : null) ? "code" : "chat";
    document.querySelectorAll("#messages .line.ai").forEach((l) => { const i = img(l, v); if (i && l !== last) { if (!v) avatarOrb(i, "idle", kind, true); else if (i.dataset.s !== "still") { i.dataset.s = "still"; i.src = mascotStill(v); } } });
    if (!last) return; const i = img(last, v); if (!i) return; const s = want(last), key = v + ":" + s;
    if (!v) return avatarOrb(i, ["fail", "sad", "confused"].includes(s) ? "fail" : s, kind, false);
    if (i.dataset.s !== key || restart) { i.dataset.s = key; setSrc(i, url(v, s), restart || !ms(v, s)[1]); }
  }
  setInterval(() => {
    if (!enabled || document.hidden) return; const line = lastAi(); if (!line) return;
    const streaming = line.classList.contains("streaming");
    if (wasStreaming && !streaming && !force) { const o = typeof lastOutcome !== "undefined" ? lastOutcome : "happy"; play(o === "happy" ? "done" : "fail", true); }
    else if (!streaming && !force && Date.now() - lastBlink > 7000 + Math.random() * 4000) { lastBlink = Date.now(); play("blink", true); }
    wasStreaming = streaming; apply(false);
  }, 250);
  const map = { happy: "happy", confused: "confused", curious: "surprised", surprised: "surprised", sad: "sad", hurt: "fail", angry: "fail", wave: "wave" };
  return {
    set: (s) => { if (s === "dead") play("sleep", false); },
    emote: (e) => { if (map[e]) play(map[e], true); }, happy: () => play("happy", true), done: () => play("done", true),
    wave: () => play("wave", true), goTo() {}, perch() {}, home() {}, fetch() {}, enable: (on) => { enabled = on !== false; },
  };
})();
