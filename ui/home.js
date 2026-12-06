"use strict";
// The Home screen: a command center. Greeting and engine status, quick actions, today's numbers, and the chats you were
// in the middle of. It opens when Orlune starts (you can turn that off) and from the Home row in the sidebar.

const HOME_TIPS = ["Press Ctrl+Shift+C to flip between Chat and Code.", "Drag a folder onto the message box to work in it.", "Click Think and drag the slider to change how hard Orlune thinks.", "Branch any answer to try a different direction without losing the first.", "Compare two models on the same prompt to see which one you prefer."];
(function buildHome() {
  const p = fxPanel("home", "Home", `
    <div class="hm2-hero"><div><h1 id="hm2-hi"></h1><div class="hm2-eng" id="hm2-eng"></div></div></div>
    <div class="hm2-acts" id="hm2-acts"></div>
    <div class="hm2-stats" id="hm2-stats"></div>
    <section class="hm2-sec"><div class="hm2-h"><h4>Pick up where you left off</h4></div><div class="hm2-chats" id="hm2-chats"></div></section>
    <div class="hm2-foot"><span id="hm2-tip"></span><label class="hm2-opt"><input type="checkbox" id="hm2-start"><span>Show Home when Orlune opens</span></label></div>`);
  $("hm2-start").onchange = (e) => { state.settings.homeStart = e.target.checked; save(); };
  // a Home row at the top of the sidebar
  const nav = document.querySelector("#sidebar nav"); if (nav) {
    const b = document.createElement("button"); b.className = "nav sb-row"; b.id = "sb-home"; b.title = "Your command center";
    b.innerHTML = sbSvg("home") + '<span class="sb-l">Home</span>'; b.onclick = () => openPanel("home"); $("new-chat").after(b);
  }
  // light follows the pointer over the cards
  p.addEventListener("pointermove", (e) => { const c = e.target.closest(".hm2-card,.hm2-chat,.hm2-stat"); if (!c) return; const r = c.getBoundingClientRect(); c.style.setProperty("--mx", e.clientX - r.left + "px"); c.style.setProperty("--my", e.clientY - r.top + "px"); });
})();
const baseOpenPanelHM = openPanel;
openPanel = function (name) { baseOpenPanelHM(name); if (name === "home") homePaint(); };

function homeActions() {
  const code = document.body.classList.contains("code-mode");
  return [
    ["chat", "New chat", "Start fresh", () => { if (code) setCodeMode(false); else { closePanels(); newChat(); $("input").focus(); } if (code) setTimeout(() => $("input").focus(), 400); }],
    ["code", "New code project", "Pick a folder and start building", async () => { closePanels(); if (!document.body.classList.contains("code-mode")) await setCodeMode(true); newChat(); const p = await wsPick(); if (p) { const c = cur(); if (c && c.agent) c.agent.ws = p; state.settings.codeWs = p; save(); paintAgentBar(); } $("input").focus(); }],
    ["compare", "Compare models", "One prompt, two answers", () => openPanel("compare")],
    ["image", "Make a picture", "Describe it, get an image", () => { closePanels(); const c = cur(); if (!c || c.messages.length || c.agent) newChat(); if (typeof setImageMode === "function") setImageMode(true); $("input").focus(); }],
    ["folder", "Open a folder", "Explore and summarize it", () => { closePanels(); if (typeof pointAt === "function") pointAt("folder"); }],
    ["perf", "Performance", "Live speed and memory", () => { closePanels(); perfToggle(true); }],
  ];
}
async function homePaint() {
  const p = $("p-home"); p.classList.remove("seen"); void p.offsetWidth;
  const h = new Date().getHours(), word = h < 5 ? "Still up" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  $("hm2-hi").textContent = `${word}, ${typeof userName === "string" && userName ? userName : "there"}`;
  const s = await fxActiveModel(), ready = s.state === "ready";
  $("hm2-eng").innerHTML = `<i class="hm2-dot ${ready ? "ok" : "wait"}"></i>${ready ? `${esc(typeof parseModel === "function" ? parseModel(s.model || "", 0).pretty : s.model)} is loaded · ${esc((s.mode || "").toLowerCase())}` : esc(s.message || "Loading the model…")}`;
  $("hm2-acts").innerHTML = homeActions().map(([ic, t, d], i) => `<button class="hm2-card" data-i="${i}" style="--d:${i * 45}ms"><span class="hm2-ic">${fxSvg(ic, 20)}</span><b>${t}</b><em>${d}</em></button>`).join("");
  $("hm2-acts").querySelectorAll(".hm2-card").forEach((b) => (b.onclick = () => homeActions()[+b.dataset.i][3]()));
  // today's numbers
  const u = typeof usage === "function" ? usage() : { days: {} }, st = typeof usageStats === "function" ? usageStats() : { cur: 0 }, today = u.days[dayKey()] || { t: 0, r: 0 };
  let models = 0, bytes = 0; try { const r = await api().list_models(); const list = (r.models || []).filter((m) => m.kind !== "image"); models = list.length; bytes = list.reduce((n, m) => n + (m.size || 0), 0); } catch (e) {}
  const tiles = [["Tokens today", today.t, (n) => tokFmt(n)], ["Replies today", today.r, (n) => String(Math.round(n))], ["Day streak", st.cur, (n) => Math.round(n) + (Math.round(n) === 1 ? " day" : " days")], [bytes ? `Models · ${gb(bytes)}` : "Models on this PC", models, (n) => String(Math.round(n))]];
  $("hm2-stats").innerHTML = tiles.map(([l], i) => `<div class="hm2-stat" style="--d:${i * 50 + 120}ms"><b>0</b><span>${l}</span></div>`).join("");
  $("hm2-stats").querySelectorAll(".hm2-stat b").forEach((b, i) => fxCount(b, tiles[i][1], tiles[i][2]));
  // chats to pick up
  const recent = state.chats.filter((c) => c.messages.length).slice(0, 6);
  $("hm2-chats").innerHTML = recent.length ? recent.map((c, i) => {
    const last = [...c.messages].reverse().find((m) => m.content && !m.kind), snip = last ? String(last.content).replace(/[#*`>_\n]+/g, " ").trim().slice(0, 90) : "";
    const tags = [c.agent && c.agent.id === "code" ? "Code" : c.agent ? ((typeof agentById === "function" && agentById(c.agent.id)) || {}).name || "Agent" : "", c.branch ? "Branch" : ""].filter(Boolean);
    return `<button class="hm2-chat" data-id="${esc(c.id)}" style="--d:${i * 50 + 200}ms"><span class="t">${esc(c.title)}</span><span class="s">${esc(snip) || "No text yet"}</span><span class="m">${tags.map((t) => `<i>${esc(t)}</i>`).join("")}<em>${ago(chatTime(c))} · ${c.messages.length} messages</em></span></button>`;
  }).join("") : `<div class="hm2-empty">Your chats will show up here.</div>`;
  $("hm2-chats").querySelectorAll(".hm2-chat").forEach((b) => (b.onclick = () => { if (generating) return toast("Wait for the reply to finish first"); state.current = b.dataset.id; closePanels(); renderAll(); $("input").focus(); }));
  $("hm2-tip").textContent = "Tip: " + HOME_TIPS[Math.floor(Date.now() / 60000) % HOME_TIPS.length];
  $("hm2-start").checked = state.settings.homeStart !== false;
  setTimeout(() => p.classList.add("seen"), 40);
}
// open Home when Orlune starts, once, if you are not already in the middle of something
let homeOnce = false;
const baseApplySettingsHM = applySettings;
applySettings = function () {
  baseApplySettingsHM();
  if (homeOnce) return; homeOnce = true;
  setTimeout(() => { const c = cur(); if (state.settings.homeStart !== false && !document.querySelector(".panel.on") && (!c || !c.messages.length) && $("auth")?.hidden !== false) openPanel("home"); }, 900);
};
const basePaletteActionsHM = paletteActions;
paletteActions = function () { const A = basePaletteActionsHM(); A.push({ label: "Go to Home", hint: "", kind: "action", run: () => openPanel("home") }); return A; };
