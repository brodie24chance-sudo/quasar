"use strict";
// Terminal-bloom shell: boot log and digital rain, typed greeting, one consistent composer bar (mode / think / model
// pills), the profile panel, summaries, and the glow switch. Loaded last.

// ---------- preview mock ----------
if (!api().auth_profile) {
  Object.assign(api(), {
    auth_profile: async () => ({ ok: true, name: "wasz", created: Math.floor(Date.now() / 1000) - 86400 * 9, bytes: 48e6 }),
    auth_change_password: async (o, n) => (n.length < 4 ? { ok: false, error: "Password must be at least 4 characters." } : { ok: true }),
    auth_rename: async (n) => ({ ok: true, user: n }), auth_delete: async () => ({ ok: true }), export_chats: async () => ({ ok: true, path: "chats.json" }),
  });
}
const sleepT = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- boot log ----------
(function () {
  const boot = $("boot"), log = document.createElement("pre"); log.id = "boot-log"; boot.appendChild(log);
  const line = (t, tag = "ok") => { const d = document.createElement("div"); d.innerHTML = tag === "dim" ? `<span class="dim">      ${esc(t)}</span>` : `<span class="${tag === "wait" ? "dim" : "ok"}">[ ${tag === "wait" ? ".." : "ok"} ]</span> ${esc(t)}`; log.appendChild(d); while (log.children.length > 8) log.firstChild.remove(); };
  ["orlune // offline ai", "bootloader", "sandbox: python locked down", "engine: llama.cpp"].forEach((t, i) => setTimeout(() => line(t, i ? "ok" : "dim"), 180 + i * 260));
  let last = "";
  new MutationObserver(() => { const m = $("boot-msg").textContent.trim(); if (m && m !== last) { last = m; line(m, /^ready/i.test(m) ? "ok" : "wait"); } }).observe($("boot-msg"), { childList: true, characterData: true, subtree: true });
})();

// ---------- typed greeting ----------
function typeInto(el, parts, speed = 22) {
  let i = 0, shown = ""; const full = parts.map((p) => (typeof p === "string" ? p : p.t)).join("");
  (function step() { if (!el.isConnected || i > full.length) return; shown = full.slice(0, i++); el.innerHTML = esc(shown).replace(/(BODDA-1|v[\d.]+|offline|gpu|cpu)/gi, "<b>$1</b>"); setTimeout(step, speed); })();
}
const baseBannerT = bannerNode;
bannerNode = function () {
  const d = baseBannerT(), sub = document.createElement("div"); sub.className = "greet-sub"; d.appendChild(sub);
  const s = lastStatus || {}; setTimeout(() => typeInto(sub, [`orlune v${s.version || ""} · ${s.model || "no model"} · ${(s.mode || "").toLowerCase() || "gpu"} · offline`]), 500);
  return d;
};
const baseUserNodeT = userNode;
userNode = function (m) { const d = baseUserNodeT(m); const p = d.querySelector(".prompt"); if (p) p.textContent = m.kind === "imagine" ? "◈" : "❯"; return d; };
const baseSetImageModeT = setImageMode;
setImageMode = function (on) { baseSetImageModeT(on); $("ps").textContent = on ? "◈" : "❯"; paintChatMode(); };
$("ps").textContent = "❯";

// ---------- one consistent composer: every control is the same kind of pill ----------
(function () {
  const wrap = document.createElement("div"); wrap.className = "sel";
  wrap.innerHTML = `<button id="chatmode-btn" class="pill" title="What Orlune does with your message"></button><div id="chatmode-menu" class="menu" hidden></div>`;
  $("attach-btn").after(wrap);
  $("attach-btn").textContent = "+"; $("attach-btn").classList.add("pill");
  $("chatmode-btn").onclick = (e) => { e.stopPropagation(); const m = $("chatmode-menu"); if (!m.hidden) { m.hidden = true; return; } paintChatMenu(); m.hidden = false; };
  document.addEventListener("click", (e) => { if (!e.target.closest("#chatmode-menu") && !e.target.closest("#chatmode-btn")) $("chatmode-menu").hidden = true; });
})();
const CHAT_MODES = [["chat", "Talk, write, explain, code"], ["math", "Computes with Python + SymPy, then checks"], ["image", "Describe a picture, get a picture"]];
function chatModeId() { if (IMG.mode) return "image"; const c = cur(); return c && c.agent ? (c.agent.id === "math" ? "math" : "agent") : "chat"; }
function paintChatMode() {
  const id = chatModeId(), c = cur(), a = id === "agent" && agentById(c.agent.id);
  $("chatmode-btn").textContent = `mode: ${a ? a.name.toLowerCase() : id} ▾`;
  $("box").classList.toggle("mathmode", id === "math");
}
function paintChatMenu() {
  const id = chatModeId(), m = $("chatmode-menu");
  m.innerHTML = CHAT_MODES.map(([k, d]) => `<button class="mi ${k === id ? "on" : ""}" data-m="${k}"><span>${k}</span><span class="meta">${d}</span></button>`).join("");
  m.querySelectorAll("button").forEach((b) => (b.onclick = () => { m.hidden = true; setChatMode(b.dataset.m); }));
}
function setChatMode(id) {
  if (generating) return toast("wait for the reply to finish");
  const c = cur(); if (!c) return;
  if (id === "image") { if (c.agent && c.agent.id === "math") delete c.agent; setImageMode(true); }
  else { if (IMG.mode) setImageMode(false); if (id === "math") c.agent = { id: "math", ws: "" }; else if (c.agent) delete c.agent; }
  save(); paintAgentBar(); paintMath(); paintChatMode(); $("input").focus();
  if (id === "math") Mascot.emote("happy", 8);
}
const basePaintMathT = paintMath; paintMath = function () { basePaintMathT(); paintChatMode(); };
const baseRenderAllT = renderAll; renderAll = function () { baseRenderAllT(); paintChatMode(); paintAvatar(); paintSumBtn(); };
// same "name: value ▾" wording on every pill
const baseSetChipT = setChip; setChip = function (s) { baseSetChipT(s); $("model-btn").textContent = `model: ${s.model || "none"} ▾`; };
const basePaintModeT = paintMode; paintMode = function () { basePaintModeT(); const k = modeKey(); $("mode-btn").textContent = k === "ultramode" ? "overdrive" : `think: ${MODES[k].label.toLowerCase()} ▾`; };
setInterval(() => { const t = $("ctx-txt"), b = $("rail-btn"); if (t && b) b.textContent = `context ${t.textContent}`; }, 1200);

// ---------- profile ----------
const AVATARS = ["#8b5cf6", "#38bdf8", "#4ade80", "#f472b6", "#facc15", "#fb923c", "#f87171", "#e5e7eb"];
function paintAvatar() {
  const c = (state.settings && state.settings.avatar) || AVATARS[0];
  [$("acct-av"), document.querySelector(".prof-av")].forEach((e) => e && (e.style.background = c));
  const av = $("acct-av"); if (av) av.title = "Your profile";
}
(function () {
  const p = document.createElement("aside"); p.className = "panel right"; p.id = "p-profile";
  p.innerHTML = `<div class="p-head"><h3>Profile</h3><button class="x" data-close>✕</button></div>
    <div class="prof-head"><div class="prof-av" id="pf-av"></div><div><b id="pf-name"></b><div class="sub small" id="pf-since"></div></div></div>
    <div class="prof-grid"><div class="prof-stat"><b id="ps-chats">0</b><span>chats</span></div><div class="prof-stat"><b id="ps-msgs">0</b><span>messages</span></div><div class="prof-stat"><b id="ps-pics">0</b><span>pictures made</span></div><div class="prof-stat"><b id="ps-kb">0</b><span>training sources</span></div></div>
    <div class="sec"><div class="sec-h">Avatar colour</div><div class="sw-row" id="pf-colors"></div></div>
    <div class="sec"><div class="sec-h">Name</div><div class="prof-row"><input id="pf-newname" maxlength="24" spellcheck="false"><button class="btn" id="pf-rename">Save</button></div><div class="prof-msg" id="pf-m1"></div></div>
    <div class="sec"><div class="sec-h">Password</div><div class="prof-row"><input id="pf-old" type="password" placeholder="current"><input id="pf-new" type="password" placeholder="new"></div><div class="prof-row" style="margin-top:8px"><button class="btn" id="pf-pw">Change password</button></div><div class="prof-msg" id="pf-m2"></div></div>
    <div class="sec"><div class="sec-h">Your data <span class="sub" id="pf-size"></span></div><div class="acts"><button class="btn" id="pf-export">Export chats</button><button class="btn stop" id="pf-clear">Delete all chats</button></div><p class="sub small" style="margin:8px 0 0">Stored only on this PC, in your own folder.</p></div>
    <div class="sec"><div class="acts"><button class="btn" id="pf-logout">Log out</button><button class="btn stop" id="pf-del">Delete account</button></div><div class="prof-msg" id="pf-m3"></div></div>`;
  $("app").appendChild(p);
  p.querySelector("[data-close]").onclick = closePanels;
  $("pf-colors").innerHTML = AVATARS.map((c) => `<button data-c="${c}" style="background:${c}"></button>`).join("");
  $("pf-colors").onclick = (e) => { const c = e.target.dataset.c; if (!c) return; state.settings.avatar = c; save(); paintAvatar(); paintColors(); };
  $("acct-av").onclick = $("acct-name").onclick = () => openPanel("profile");
  $("logout").textContent = "⏻"; $("logout").title = "Log out";
  const msg = (id, t, ok) => { const e = $(id); e.textContent = t; e.className = "prof-msg " + (ok ? "ok" : "bad"); };
  $("pf-rename").onclick = async () => { const n = $("pf-newname").value.trim(); if (!n || n === userName) return msg("pf-m1", "Pick a different name.", false); const r = await api().auth_rename(n); if (r.ok) { setUser(r.user); $("pf-name").textContent = r.user; msg("pf-m1", "Saved.", true); renderAll(); } else msg("pf-m1", r.error, false); };
  $("pf-pw").onclick = async () => { const r = await api().auth_change_password($("pf-old").value, $("pf-new").value); if (r.ok) { $("pf-old").value = $("pf-new").value = ""; msg("pf-m2", "Password changed.", true); } else msg("pf-m2", r.error, false); };
  $("pf-export").onclick = async () => { await api().save_data({ chats: state.chats, settings: state.settings }); const r = await api().export_chats(); if (r.ok) toast("Exported"); };
  $("pf-clear").onclick = () => { closePanels(); $("delete-all").click(); };
  $("pf-logout").onclick = () => $("logout").click();
  $("pf-del").onclick = async () => { const pw = prompt("Delete this account and everything in it (chats, training, pictures)? This cannot be undone.\n\nType your password to confirm:"); if (pw === null) return; const r = await api().auth_delete(pw); if (r.ok) location.reload(); else msg("pf-m3", r.error, false); };
})();
function paintColors() { const c = state.settings.avatar || AVATARS[0]; document.querySelectorAll("#pf-colors button").forEach((b) => b.classList.toggle("on", b.dataset.c === c)); }
const baseOpenPanelT = openPanel;
openPanel = async function (name) {
  baseOpenPanelT(name);
  if (name !== "profile") return;
  $("pf-name").textContent = userName; $("pf-av").textContent = (userName[0] || "?").toUpperCase(); $("pf-newname").value = userName; paintAvatar(); paintColors();
  $("ps-chats").textContent = state.chats.length; $("ps-msgs").textContent = state.chats.reduce((n, c) => n + c.messages.length, 0);
  $("ps-pics").textContent = state.chats.reduce((n, c) => n + c.messages.reduce((k, m) => k + (m.kind === "image" ? (m.items || []).length : 0), 0), 0);
  try { $("ps-kb").textContent = (await api().kb_list()).sources.length; } catch (e) {}
  try { const r = await api().auth_profile(); if (r.ok) { $("pf-since").textContent = "since " + new Date(r.created * 1000).toLocaleDateString(); $("pf-size").textContent = "· " + gb(r.bytes); } } catch (e) {}
};

// ---------- copy + summarize ----------
async function streamSummary(text, onText) {
  if (!(await ensureText())) throw new Error("the model is not ready");
  const body = text.length > 14000 ? text.slice(0, 7000) + "\n[...]\n" + text.slice(-7000) : text;
  const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stream: true, temperature: 0.3, max_tokens: 500, chat_template_kwargs: { enable_thinking: false }, messages: [
      { role: "system", content: 'You write short, accurate summaries. Reply with 3 to 6 bullet points, each starting with "- ", most important first. Keep key numbers, names and results. No introduction, no closing line.' },
      { role: "user", content: "Summarize this:\n\n" + body }] }) });
  if (!r.ok) throw new Error("the model answered " + r.status);
  const reader = r.body.getReader(), dec = new TextDecoder(); let buf = "", acc = "", reason = "";
  for (;;) {
    const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
    while ((i = buf.indexOf("\n")) !== -1) { const ln = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!ln.startsWith("data:") || ln.slice(5).trim() === "[DONE]") continue;
      try { const d = JSON.parse(ln.slice(5)).choices?.[0]?.delta || {}; if (d.content) acc += d.content; if (d.reasoning_content) reason += d.reasoning_content; } catch (e) {} }
    onText(acc || "");
  }
  return (acc || reason).trim();
}
function sumCard(cls, label, text, busy, hideAct) {
  const d = document.createElement("div"); d.className = "sumcard " + cls + (busy ? " busy" : "");
  d.innerHTML = `<div class="sh"><span>${label}</span><span><button data-a="copysum">copy</button> <button data-a="hidesum">hide</button></span></div><div class="sb">${text ? md(text) : ""}</div>`; return d;
}
function paintSum(node, m) {
  node.querySelectorAll(":scope .body > .sumcard").forEach((e) => e.remove());
  if (m.summary === undefined || m.sumHidden) return;
  const card = sumCard("", "tl;dr", m.summary, m.sumBusy); const acts = node.querySelector(".msg-acts"); node.querySelector(".body").insertBefore(card, acts || null);
}
const baseUpdateAiT = updateAi;
updateAi = function (node, m) {
  node._m = m; baseUpdateAiT(node, m);
  const body = node.querySelector(".body"); if (!body) return;
  let acts = body.querySelector(":scope > .msg-acts");
  if (m.kind || node.classList.contains("streaming")) { acts && acts.remove(); return; }
  if (!acts) { acts = document.createElement("div"); acts.className = "msg-acts"; acts.innerHTML = '<button data-a="copy">copy</button><button data-a="sum">summarize</button>'; body.appendChild(acts); }
  acts.querySelector('[data-a="sum"]').hidden = (m.content || "").length < 280;
  paintSum(node, m);
};
async function summarizeMessage(node, m) {
  if (generating || m.sumBusy) return;
  if (m.summary !== undefined && m.sumHidden) { m.sumHidden = false; paintSum(node, m); save(); return; }
  if (m.summary !== undefined) { m.summary = undefined; }
  m.sumBusy = true; m.summary = ""; m.sumHidden = false; paintSum(node, m); Mascot.set("think");
  try { m.summary = await streamSummary(m.content, (t) => { m.summary = t; paintSum(node, m); }); } catch (e) { m.summary = "Could not summarize: " + e.message; }
  m.sumBusy = false; paintSum(node, m); save(); Mascot.set("idle"); Mascot.happy();
}
$("messages").addEventListener("click", (e) => {
  const node = e.target.closest(".line.ai"), b = e.target.closest("button"); if (!node || !b || !node._m) return; const m = node._m, a = b.dataset.a;
  if (a === "copy") navigator.clipboard?.writeText(m.content).then(() => toast("Copied")).catch(() => {});
  else if (a === "sum") summarizeMessage(node, m);
  else if (a === "copysum" && !b.closest(".sumcard.chat")) navigator.clipboard?.writeText(m.summary || "").then(() => toast("Copied")).catch(() => {});
  else if (a === "hidesum" && !b.closest(".sumcard.chat")) { m.sumHidden = true; paintSum(node, m); save(); }
});

// ---------- summarize the whole chat ----------
(function () {
  const b = document.createElement("button"); b.id = "sum-chat"; b.textContent = "summarize"; b.title = "A short summary of this whole chat"; b.hidden = true; $("dl-chip").before(b);
  b.onclick = async () => {
    const c = cur(); if (!c || generating || c.sumBusy) return;
    const text = c.messages.filter((m) => !m.kind || m.kind === "imagine").slice(-30).map((m) => (m.role === "user" ? "You: " : "Orlune: ") + (m.content || "")).join("\n\n");
    c.sumBusy = true; c.summary = ""; c.sumHidden = false; paintChatSum(); Mascot.set("think");
    try { c.summary = await streamSummary(text, (t) => { c.summary = t; paintChatSum(); }); } catch (e) { c.summary = "Could not summarize: " + e.message; }
    c.sumBusy = false; paintChatSum(); save(); Mascot.set("idle"); Mascot.happy();
  };
})();
function paintSumBtn() { const c = cur(); $("sum-chat").hidden = !c || c.messages.filter((m) => m.role === "user").length < 1; }
function paintChatSum() {
  const c = cur(), box = $("messages"); box.querySelectorAll(":scope > .sumcard.chat").forEach((e) => e.remove());
  if (!c || c.summary === undefined || c.sumHidden) return;
  const card = sumCard("chat", "chat summary", c.summary, c.sumBusy);
  card.querySelector('[data-a="copysum"]').onclick = () => navigator.clipboard?.writeText(c.summary || "").then(() => toast("Copied"));
  card.querySelector('[data-a="hidesum"]').onclick = () => { c.sumHidden = true; paintChatSum(); save(); };
  box.insertBefore(card, box.firstChild);
}
const baseRenderMessagesT = renderMessages; renderMessages = function () { baseRenderMessagesT(); paintChatSum(); paintSumBtn(); };

const baseApplySettingsT = applySettings;
applySettings = function () { baseApplySettingsT(); paintAvatar(); };
document.documentElement.classList.remove("nofx");
paintChatMode();
paintMode();
