"use strict";
// Branching chats: fork a conversation from any answer without losing the original, and see how your chats relate in a
// small tree. A branch is just a new chat that remembers where it came from.

function branchFrom(idx) {
  const c = cur(); if (!c || generating) return toast("Wait for the reply to finish first");
  const base = (c.title || "Chat").replace(/ · branch( \d+)?$/, "");
  const n = state.chats.filter((x) => x.branch && x.branch.from === c.id).length + 1;
  const nc = { id: Date.now().toString(36) + "-b", title: `${base} · branch${n > 1 ? " " + n : ""}`, messages: JSON.parse(JSON.stringify(c.messages.slice(0, idx + 1))), branch: { from: c.id, at: idx + 1 } };
  if (c.agent) nc.agent = { ...c.agent };
  state.chats.unshift(nc); state.current = nc.id; renderAll(); save(); branchBtn();
  toast(`Branched at message ${idx + 1}. The original chat is untouched.`);
  $("input").focus();
}
function branchTreeOf(id) {
  const byId = Object.fromEntries(state.chats.map((c) => [c.id, c])), kids = {};
  state.chats.forEach((c) => { if (c.branch && byId[c.branch.from]) (kids[c.branch.from] = kids[c.branch.from] || []).push(c); });
  let root = byId[id]; while (root && root.branch && byId[root.branch.from]) root = byId[root.branch.from];
  return { root, kids };
}
const hasBranches = (c) => !!c && (!!(c.branch && state.chats.some((x) => x.id === c.branch.from)) || state.chats.some((x) => x.branch && x.branch.from === c.id));

// ---------- the button on every answer ----------
const baseUpdateAiBR = updateAi;
updateAi = function (node, m) {
  baseUpdateAiBR(node, m);
  const acts = node.querySelector(":scope .body > .msg-acts"); if (!acts) return;
  let b = acts.querySelector('[data-a="branch"]');
  if (!b) { b = document.createElement("button"); b.dataset.a = "branch"; b.textContent = "branch"; b.title = "Start a new chat from here and keep this one as it is"; acts.appendChild(b); }
  b.hidden = !!m.kind && m.kind !== "text";
};
$("messages").addEventListener("click", (e) => {
  const b = e.target.closest('[data-a="branch"]'); if (!b) return;
  e.stopPropagation(); const line = b.closest(".line"); const i = [...$("messages").children].indexOf(line);
  if (i >= 0) branchFrom(i);
}, true);

// ---------- the branches button in the top bar and its tree ----------
(function () {
  const btn = document.createElement("button"); btn.id = "bt-btn"; btn.className = "chip bt"; btn.hidden = true; btn.title = "See how this chat is connected to its branches";
  btn.innerHTML = `${fxSvg("branch", 14)}<span id="bt-n"></span>`;
  $("title").after(btn);
  const pop = document.createElement("div"); pop.id = "bt-pop"; pop.hidden = true; document.body.appendChild(pop);
  btn.onclick = (e) => { e.stopPropagation(); pop.hidden ? openTree() : closeTree(); };
  document.addEventListener("pointerdown", (e) => { if (!pop.hidden && !e.target.closest("#bt-pop,#bt-btn")) closeTree(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !pop.hidden) closeTree(); });
})();
function branchBtn() {
  const c = cur(), b = $("bt-btn"); if (!b) return;
  const has = hasBranches(c); b.hidden = !has;
  if (has) { const { root, kids } = branchTreeOf(c.id); let n = 0; const walk = (x) => { n++; (kids[x.id] || []).forEach(walk); }; walk(root); $("bt-n").textContent = n; }
}
function openTree() {
  const c = cur(), pop = $("bt-pop"), { root, kids } = branchTreeOf(c.id);
  let i = 0;
  const node = (x, depth, last) => {
    const ks = kids[x.id] || [], me = x.id === c.id;
    return `<div class="bt-n${me ? " me" : ""}" style="--d:${i++ * 40}ms"><button class="bt-row" data-id="${esc(x.id)}" title="${esc(x.title)}"><i class="bt-dot"></i><span class="bt-t">${esc(x.title)}</span><span class="bt-m">${x.messages.length}${x.branch ? " · from " + x.branch.at : ""}</span></button>` +
      (ks.length ? `<div class="bt-kids">${ks.map((k, j) => node(k, depth + 1, j === ks.length - 1)).join("")}</div>` : "") + `</div>`;
  };
  pop.innerHTML = `<div class="bt-h">Branches<span>Open any version of this conversation</span></div><div class="bt-tree">${node(root, 0, true)}</div>`;
  pop.querySelectorAll(".bt-row").forEach((b) => (b.onclick = () => { if (generating) return toast("Wait for the reply to finish first"); state.current = b.dataset.id; renderAll(); closeTree(); }));
  const r = $("bt-btn").getBoundingClientRect(); pop.style.left = Math.max(12, Math.min(innerWidth - 332, r.left)) + "px"; pop.style.top = r.bottom + 8 + "px";
  pop.hidden = false; pop.classList.remove("out"); pop.classList.add("in");
}
function closeTree() { const p = $("bt-pop"); p.classList.remove("in"); p.classList.add("out"); setTimeout(() => { if (p.classList.contains("out")) p.hidden = true; }, fxReduced() ? 0 : 140); }

// keep the button, the sidebar marks and the palette up to date
const baseRenderAllBR = renderAll;
renderAll = function () { baseRenderAllBR(); branchBtn(); };
const baseRenderHistoryBR = renderHistory;
renderHistory = function () {
  baseRenderHistoryBR();
  const byId = Object.fromEntries(state.chats.map((c) => [c.id, c]));
  document.querySelectorAll("#chat-list .item[data-cid]").forEach((d) => {
    const c = byId[d.dataset.cid]; if (!c || !c.branch || d.querySelector(".bt-mark")) return;
    d.insertAdjacentHTML("afterbegin", `<span class="bt-mark" title="A branch of another chat">${fxSvg("branch", 12)}</span>`);
  });
};
const basePaletteActionsBR = paletteActions;
paletteActions = function () {
  const A = basePaletteActionsBR(), c = cur();
  if (c && c.messages.length && !generating) A.push({ label: "Branch this chat from the last message", hint: "", kind: "action", run: () => branchFrom(c.messages.length - 1) });
  if (hasBranches(c)) A.push({ label: "Show this chat's branches", hint: "", kind: "action", run: () => { branchBtn(); $("bt-btn").click(); } });
  return A;
};
