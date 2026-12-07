"use strict";
// The installer's mascot: the still frame with a one-line caption. The chat app's mascot code looks for chat messages,
// which Setup does not have, so Setup has this small one of its own.
const Mascot = (() => {
  const host = document.getElementById("composer"), el = document.createElement("div");
  el.style.cssText = "position:absolute;right:0;bottom:0;display:flex;flex-direction:column;align-items:center;gap:2px;pointer-events:none;font:500 11px Consolas,monospace;color:#8a8a95";
  el.innerHTML = '<img src="mascot.png" alt="" width="56" height="56"><span></span>';
  if (host) host.appendChild(el);
  const cap = el.querySelector("span"), say = (t) => { cap.textContent = t; };
  const WORDS = { work: ".:+ working", dead: "x_x failed", idle: "" };
  return { set: (s) => say(WORDS[s] || ""), happy: () => say("done!"), emote: () => say("hmm?") };
})();
