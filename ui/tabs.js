"use strict";
// Chat tabs along the top (the chats you have open, in the current mode), and a side-by-side pane that shows a second chat
// next to the one you are in, read only, so you can look at one while writing in the other. Chat mode only for the pane:
// Code mode keeps its context dock on that side.

const TB = { max: 8 };
const tbMode = () => (typeof CODE === "function" ? CODE() : false);
const tbOk = (c) => c && (typeof isCodeChat === "function" ? isCodeChat(c) === tbMode() : true);
function tbIds() { state.settings.tabs = (state.settings.tabs || []).filter((id) => state.chats.some((c) => c.id === id)); return state.settings.tabs; }

(function build() {
  const bar = document.createElement("div"); bar.id = "tabs"; bar.hidden = true;
  bar.innerHTML = `<div class="tb-row" id="tb-row" role="tablist"></div><button class="tb-new" id="tb-new" type="button" title="New chat" aria-label="New chat">+</button><button class="tb-split" id="tb-split" type="button" title="Show another chat beside this one">Side by side</button>`;
  $("top").after(bar);
  $("tb-new").onclick = () => { if (!generating) newChat(); };
  $("tb-split").onclick = () => tbSplit(!document.body.classList.contains("split-on"));
  const sp = document.createElement("aside"); sp.id = "split"; sp.setAttribute("aria-label", "Second chat");
  sp.innerHTML = `<div class="sp-h"><select id="sp-sel" aria-label="Chat to show"></select><button type="button" id="sp-open" title="Make this the main chat">Open here</button><button type="button" id="sp-x" aria-label="Close">${fxSvg("close", 13)}</button></div><div class="sp-body" id="sp-body"></div>`;
  $("main").appendChild(sp);
  $("sp-x").onclick = () => tbSplit(false);
  $("sp-open").onclick = () => { const id = $("sp-sel").value; if (id && !generating) { state.current = id; renderAll(); } };
  $("sp-sel").onchange = () => { state.settings.splitId = $("sp-sel").value; save(); spPaint(); };
})();
function tbSync() {
  const ids = tbIds(), cur0 = state.current;
  if (cur0 && state.chats.some((c) => c.id === cur0) && !ids.includes(cur0)) { ids.push(cur0); while (ids.length > TB.max) { const i = ids.findIndex((x) => x !== cur0); ids.splice(i, 1); } save(); }
  const shown = ids.map((id) => state.chats.find((c) => c.id === id)).filter(tbOk), bar = $("tabs");
  bar.hidden = shown.length < 2;
  $("tb-row").innerHTML = shown.map((c) => `<div class="tb${c.id === cur0 ? " on" : ""}" role="tab" aria-selected="${c.id === cur0}" data-id="${esc(c.id)}" title="${esc(c.title)}"><span class="tb-t">${esc(c.title || "New chat")}</span><button type="button" class="tb-c" data-id="${esc(c.id)}" aria-label="Close tab">${fxSvg("close", 11)}</button></div>`).join("");
  $("tb-row").querySelectorAll(".tb").forEach((t) => {
    t.onclick = (e) => { if (e.target.closest(".tb-c") || generating || t.dataset.id === state.current) return; state.current = t.dataset.id; renderAll(); };
    t.onauxclick = (e) => { if (e.button === 1) tbClose(t.dataset.id); };
  });
  $("tb-row").querySelectorAll(".tb-c").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); tbClose(b.dataset.id); }));
  $("tb-split").hidden = tbMode(); if (tbMode()) document.body.classList.remove("split-on");
  document.body.classList.toggle("has-tabs", !bar.hidden);
  const on = document.querySelector("#tb-row .tb.on"); if (on) on.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function tbClose(id) {
  if (generating && id === state.current) return toast("Wait for the reply to finish first");
  const ids = tbIds(), i = ids.indexOf(id); if (i < 0) return; ids.splice(i, 1); save();
  if (id === state.current) { const next = ids.map((x) => state.chats.find((c) => c.id === x)).filter(tbOk).pop() || state.chats.find((c) => c.id !== id && tbOk(c)); next ? (state.current = next.id, renderAll()) : newChat(); } else tbSync();
}
function tbSplit(on) {
  if (on && tbMode()) return toast("Side by side is for Chat mode; Code mode keeps its context window on that side");
  document.body.classList.toggle("split-on", !!on); $("tb-split").classList.toggle("on", !!on); state.settings.splitOn = !!on; save();
  if (on) { spOptions(); spPaint(); }
}
function spOptions() {
  const others = state.chats.filter((c) => c.id !== state.current && c.messages.length && tbOk(c)), sel = $("sp-sel"), want = state.settings.splitId;
  sel.innerHTML = others.length ? others.map((c) => `<option value="${esc(c.id)}">${esc(c.title || "Chat")}</option>`).join("") : `<option value="">No other chats yet</option>`;
  sel.value = others.some((c) => c.id === want) ? want : (others[0] ? others[0].id : "");
}
function spPaint() {
  const c = state.chats.find((x) => x.id === $("sp-sel").value), body = $("sp-body");
  if (!c) { body.innerHTML = `<div class="gs-empty">Start another chat, then pick it here.</div>`; return; }
  body.innerHTML = c.messages.filter((m) => !m.compacted && (m.content || "").trim()).map((m) => `<div class="sp-m ${m.role === "user" ? "u" : "a"}"><span class="sp-r">${m.role === "user" ? "You" : "Orlune"}</span><div class="sp-c">${m.role === "user" ? esc(m.content) : (typeof md === "function" ? md(m.content) : esc(m.content))}</div></div>`).join("");
  body.scrollTop = body.scrollHeight;
}
const baseRenderAllTB = renderAll;
renderAll = function () { baseRenderAllTB(); tbSync(); if (document.body.classList.contains("split-on")) { spOptions(); spPaint(); } };
if (state.settings.splitOn) setTimeout(() => tbSplit(true), 1500);
const basePaletteActionsTB = paletteActions;
paletteActions = function () { const A = basePaletteActionsTB(); A.push({ label: "Show another chat side by side", hint: "", kind: "action", run: () => tbSplit(true) }); return A; };
setTimeout(tbSync, 800);
