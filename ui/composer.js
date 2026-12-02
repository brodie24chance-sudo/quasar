"use strict";
// The control row under the message box, redone: short chips on the right (mode, thinking, model), small menus,
// and a model menu you can sort by use, size or speed.

// ---------- short chip labels ----------
const CMP_THINK = { low: "Low", medium: "Medium", high: "High", ultramode: "Overdrive" };
function cmpChatLabel() {
  const id = chatModeId(), c = cur(), a = id === "agent" && c && c.agent && agentById(c.agent.id);
  return a ? a.name : id[0].toUpperCase() + id.slice(1);
}
const baseChatModeCMP = paintChatMode;
paintChatMode = function () { baseChatModeCMP(); const b = $("chatmode-btn"); if (b) b.textContent = cmpChatLabel() + " ▾"; };
const basePaintModeCMP = paintMode;
paintMode = function () { basePaintModeCMP(); const b = $("mode-btn"), k = modeKey(); if (b) { b.textContent = "Think · " + (CMP_THINK[k] || k) + " ▾"; b.title = "How hard Orlune thinks (Ctrl+T cycles)"; } };
const baseSetChipCMP = setChip;
setChip = function (s) {
  baseSetChipCMP(s);
  const b = $("model-btn"); if (!b) return;
  const n = s.model || "";
  b.textContent = (n ? parseModel(n, 0).pretty : "No model") + " ▾"; b.title = n ? "Switch model: " + n : "Pick a model";
};
paintChatMode(); paintMode();

// ---------- the model menu ----------
const CMP_SORTS = [["use", "Use"], ["size", "Size"], ["speed", "Speed"]];
let cmpSort = "use"; try { cmpSort = localStorage.getItem("orlune-msort") || "use"; } catch (e) {}
const cmpGb = (b) => (b >= 1e9 ? (b / 1e9).toFixed(b >= 1e10 ? 0 : 1) + " GB" : Math.max(1, Math.round(b / 1e6)) + " MB");

function cmpInfo(m) {
  const p = parseModel(m.name, m.size), f = fitOf(m.fit), sp = speedScore(p, m.fit);
  let use = "Everyday chat";
  if (p.flags.some((x) => x[0] === "code")) use = "Coding";
  else if (p.flags.some((x) => x[0] === "think")) use = "Reasoning";
  else if (p.flags.some((x) => x[0] === "vis")) use = "Sees images";
  else if (m.size < 3.2e9) use = "Small and quick";
  return { m, p, f, sp, use };
}
const CMP_USE_ORDER = ["Everyday chat", "Coding", "Reasoning", "Sees images", "Small and quick"];
function cmpGroups(rows, sort) {
  if (sort === "size") {
    const g = [["Large · over 8 GB", (r) => r.m.size > 8e9], ["Medium · 3 to 8 GB", (r) => r.m.size > 3e9 && r.m.size <= 8e9], ["Small · under 3 GB", (r) => r.m.size <= 3e9]];
    return g.map(([t, fn]) => [t, rows.filter(fn).sort((a, b) => b.m.size - a.m.size)]).filter((x) => x[1].length);
  }
  if (sort === "speed") {
    const g = [["Fast · fits your graphics card", (r) => r.f.s === 5], ["Slower · splits with memory", (r) => r.f.s > 0 && r.f.s < 5], ["Won't run well on this PC", (r) => r.f.s === 0]];
    return g.map(([t, fn]) => [t, rows.filter(fn).sort((a, b) => b.sp - a.sp || a.m.size - b.m.size)]).filter((x) => x[1].length);
  }
  return CMP_USE_ORDER.map((u) => [u, rows.filter((r) => r.use === u).sort((a, b) => b.p.smarts - a.p.smarts || a.m.size - b.m.size)]).filter((x) => x[1].length);
}
function cmpRow(r, active) {
  const q = r.p.quant ? r.p.quant.q : "";
  const rest = sortRowMeta(r);
  return `<button class="mi mm-row${r.m.path === active ? " on" : ""}" data-path="${esc(r.m.path)}" title="${esc(r.m.name)}">` +
    `<i class="mm-dot" style="background:${r.f.color}" title="${esc(r.f.label)}"></i><span class="mm-name">${esc(r.p.pretty)}</span>` +
    `<span class="mm-meta">${rest}${q ? `<em>${esc(q)}</em>` : ""}</span></button>`;
}
const sortRowMeta = (r) => `${cmpGb(r.m.size)}`;
let cmpModels = [], cmpActive = "";
function cmpPaintModelMenu() {
  const menu = $("model-menu");
  const rows = cmpModels.filter((m) => m.kind !== "image").map(cmpInfo).filter((r) => !r.p.helper);
  const tabs = CMP_SORTS.map(([k, l]) => `<button class="mm-tab${k === cmpSort ? " on" : ""}" data-s="${k}">${l}</button>`).join("");
  const body = cmpGroups(rows, cmpSort).map(([t, list]) => `<div class="mm-h">${esc(t)}</div>${list.map((r) => cmpRow(r, cmpActive)).join("")}`).join("") || `<div class="mm-h">No models yet</div>`;
  menu.innerHTML = `<div class="mm-top"><span>Sort by</span><div class="mm-tabs">${tabs}</div></div><div class="mm-list">${body}</div>` +
    `<button class="mi more mm-more"><span>Download more…</span></button>`;
  menu.querySelectorAll(".mm-tab").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); cmpSort = b.dataset.s; try { localStorage.setItem("orlune-msort", cmpSort); } catch (x) {} cmpPaintModelMenu(); }));
  menu.querySelectorAll(".mm-row").forEach((b) => (b.onclick = () => {
    menu.hidden = true; const m = cmpModels.find((x) => x.path === b.dataset.path);
    if (m && m.path !== cmpActive && !generating) switchModel(m);
  }));
  menu.querySelector(".mm-more").onclick = () => { menu.hidden = true; openPanel("models"); setTab("web"); };
}
openModelMenu = async function () {
  const menu = $("model-menu"); if (!menu.hidden) { menu.hidden = true; return; }
  const r = await api().list_models(); cmpModels = r.models || []; cmpActive = r.active;
  cmpPaintModelMenu(); menu.hidden = false;
  menu.querySelector(".mm-row.on")?.scrollIntoView({ block: "nearest" });
};

// ---------- the other two menus: shorter text, same look ----------
const CMP_THINK_DESC = { low: "No thinking, fastest", medium: "Thinks briefly", high: "Thinks properly", ultramode: "Deep thinking + speed boost" };
const basePaintModeMenuCMP = paintModeMenu;
paintModeMenu = function () {
  basePaintModeMenuCMP();
  $("mode-menu").querySelectorAll("button[data-id]").forEach((b) => { const d = CMP_THINK_DESC[b.dataset.id]; if (d) b.querySelector(".meta").textContent = d; });
};
const CMP_CHAT_DESC = { chat: "Talk, write, code", math: "Solves with Python, then checks", image: "Describe a picture, get one" };
const basePaintChatMenuCMP = paintChatMenu;
paintChatMenu = function () {
  basePaintChatMenuCMP();
  $("chatmode-menu").querySelectorAll("button[data-m]").forEach((b) => { b.querySelector("span:first-child").textContent = b.dataset.m[0].toUpperCase() + b.dataset.m.slice(1); b.querySelector(".meta").textContent = CMP_CHAT_DESC[b.dataset.m] || ""; });
};
