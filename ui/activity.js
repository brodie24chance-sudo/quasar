"use strict";
// Activity line on every reply: animated dots, a status word, a timer, and a dropdown of the steps taken.
const THINK_WORDS = ["Thinking", "Noodling", "Cooking", "Brewing", "Pondering", "Scheming", "Marinating", "Overthinking", "Consulting the void",
  "Booting brain", "Percolating", "Stewing", "Plotting", "Doing math, probably", "Asking the pixels", "Rummaging", "Conjuring", "Buffering genius",
  "Chewing on it", "Staring into space", "Googling without Google", "Rubbing two neurons together", "Loading opinions", "Squinting at it"];
const WRITE_WORDS = ["Typing", "Scribbling", "Yapping", "Hammering keys", "Spitting it out", "Putting words down", "Wordsmithing", "Monologuing",
  "Transcribing brain", "Clacking away", "Committing to the bit", "Making it sound smart"];
const DONE_WORDS = ["Done", "Cooked", "Served", "Shipped", "Nailed it", "That's the one", "Finished", "Wrapped"];
const pick = (list, seed) => list[Math.abs(seed) % list.length];
const secs = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s >= 60 ? Math.floor(s / 60) + "m " + (s % 60) + "s" : s + "s"; };
let liveAct = null;

function actState(m, live) {
  const { think, answer, open } = splitThink((m.reasoning ? "<think>" + m.reasoning + "</think>" : "") + m.content);
  const thinking = live && (open || !answer);
  return { think, answer, thinking, writing: live && !thinking };
}
function actHead(node, m, live) {
  const st = actState(m, live), w = node.querySelector(".act-w"), t = node.querySelector(".act-t"), now = Date.now();
  const slot = Math.floor(now / 2600) + (m.t0 || 0);
  if (live) { w.textContent = pick(st.thinking ? THINK_WORDS : WRITE_WORDS, slot); t.textContent = m.t0 ? secs(now - m.t0) : ""; }
  else if (m.t0 && m.tEnd) { w.textContent = m.outcome === "stopped" ? "Stopped" : m.outcome === "error" ? "Failed" : pick(DONE_WORDS, m.t0); t.textContent = "in " + secs(m.tEnd - m.t0); }
  else { w.textContent = "Details"; t.textContent = ""; }
  node.querySelector(".act").classList.toggle("live", live);
}
function actRows(node, m, live) {
  const st = actState(m, live), rows = [];
  const row = (label, detail, cls) => rows.push('<div class="act-r ' + (cls || "") + '"><span class="l">' + label + "</span>" + (detail ? '<span class="d">' + detail + "</span>" : "") + "</div>");
  if (m.rules || m.examples) row("Applied", [m.rules ? m.rules + " rule" + (m.rules > 1 ? "s" : "") : "", m.examples ? m.examples + " example" + (m.examples > 1 ? "s" : "") : ""].filter(Boolean).join(" · "));
  if (m.sources && m.sources.length) {
    row("Searched", "your knowledge · " + m.sources.length + " chunk" + (m.sources.length > 1 ? "s" : ""));
    m.sources.forEach((s) => row("Read", '<b>' + esc(s) + "</b>"));
  }
  if (st.think) row(st.thinking ? "Reasoning" : "Reasoned", m.tThink && m.t0 ? "for " + secs(m.tThink - m.t0) : "", "has-think" + (st.thinking ? " on" : ""));
  if (st.writing) row("Writing", "the answer", "on");
  else if (!live && m.t0) {
    if (m.outcome === "stopped") row("Stopped", "by you", "bad");
    else if (m.outcome === "error") row("Failed", "see the message below", "bad");
    else row("Wrote", "the answer" + (m.stats ? " · " + m.stats.n + " tokens · " + m.stats.tps + " tokens/s" : ""));
  }
  const body = node.querySelector(".act-b"), sig = rows.join("");
  if (body.dataset.sig !== sig) {
    const wasOpen = body.querySelector(".act-think") && body.querySelector(".act-think").open;
    body.dataset.sig = sig; body.innerHTML = sig;
    const tr = body.querySelector(".has-think");
    if (tr) { const d = document.createElement("details"); d.className = "act-think"; d.open = !!wasOpen; d.innerHTML = "<summary>show reasoning</summary><div class='think-body'></div>"; tr.after(d); }
  }
  const tb = body.querySelector(".think-body");
  if (tb && tb.textContent !== st.think) { tb.textContent = st.think; tb.scrollTop = tb.scrollHeight; }
  return st;
}

// Replaces the simpler renderer in app.js.
function updateAi(node, m) {
  const live = generating && node.classList.contains("streaming");
  if (live) { if (!m.t0) m.t0 = Date.now(); liveAct = { node, m }; }
  let act = node.querySelector(".act");
  if (!act) {
    act = document.createElement("div"); act.className = "act";
    act.innerHTML = '<button class="act-h"><span class="dots4"><i></i><i></i><i></i><i></i></span><span class="act-w"></span><span class="act-t"></span><span class="chev">⌄</span></button><div class="act-b"></div>';
    act.querySelector(".act-h").onclick = () => { act.classList.toggle("open"); act.dataset.user = "1"; };
    node.querySelector(".body").prepend(act);
    if (live) act.classList.add("open");
  }
  const st = actRows(node, m, live);
  if (live && st.answer && !m.tThink) m.tThink = Date.now();
  if (!live && m.t0 && !m.tEnd) {
    m.tEnd = Date.now();
    m.outcome = /\*\*Error:\*\*/.test(m.content) ? "error" : (m.content === "_(stopped)_" || typeof lastOutcome !== "undefined" && lastOutcome === "confused") ? "stopped" : "ok";
    if (lastTimings && m.outcome === "ok") m.stats = { n: lastTimings.predicted_n || 0, tps: (lastTimings.predicted_per_second || 0).toFixed(1) };
    if (!act.dataset.user) act.classList.remove("open");
    actRows(node, m, false);
  }
  act.hidden = !m.t0 && !st.think && !(m.sources && m.sources.length);
  actHead(node, m, live);
  node.querySelector(".answer").innerHTML = colorize(md(st.answer));
}
setInterval(() => { if (liveAct && generating && liveAct.node.isConnected) actHead(liveAct.node, liveAct.m, true); }, 400);
