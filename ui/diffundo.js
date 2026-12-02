"use strict";
// Agent edits, made safe: before you allow a write you see exactly what changes as a red and green diff, and every run that
// changed files gets an "undo changes" button that puts each file back the way it was (and removes files it created).

function dfLines(a, b) {
  const A = a.split("\n"), B = b.split("\n");
  let s = 0; while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let ea = A.length, eb = B.length; while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
  const out = []; for (let i = 0; i < s; i++) out.push(["=", A[i], i + 1, i + 1]);
  const n = ea - s, m = eb - s;
  if (n * m > 4e6) { for (let i = s; i < ea; i++) out.push(["-", A[i], i + 1, 0]); for (let j = s; j < eb; j++) out.push(["+", B[j], 0, j + 1]); }
  else {
    const L = new Int32Array((n + 1) * (m + 1)), w = m + 1;
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = A[s + i] === B[s + j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[s + i] === B[s + j]) { out.push(["=", A[s + i], s + i + 1, s + j + 1]); i++; j++; }
      else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) { out.push(["-", A[s + i], s + i + 1, 0]); i++; }
      else { out.push(["+", B[s + j], 0, s + j + 1]); j++; }
    }
    while (i < n) { out.push(["-", A[s + i], s + i + 1, 0]); i++; }
    while (j < m) { out.push(["+", B[s + j], 0, s + j + 1]); j++; }
  }
  for (let i = ea; i < A.length; i++) out.push(["=", A[i], i + 1, eb + (i - ea) + 1]);
  return out;
}
function dfHtml(ops, ctx = 3) {
  const keep = new Array(ops.length).fill(false);
  ops.forEach((o, i) => { if (o[0] !== "=") for (let k = Math.max(0, i - ctx); k <= Math.min(ops.length - 1, i + ctx); k++) keep[k] = true; });
  let html = "", hidden = 0;
  ops.forEach((o, i) => {
    if (!keep[i]) { hidden++; return; }
    if (hidden) { html += `<div class="df-gap">${hidden} unchanged line${hidden === 1 ? "" : "s"}</div>`; hidden = 0; }
    html += `<div class="df-l ${o[0] === "+" ? "add" : o[0] === "-" ? "del" : ""}"><b>${o[2] || ""}</b><b>${o[3] || ""}</b><i>${o[0] === "=" ? "" : o[0]}</i><span>${esc(o[1]) || " "}</span></div>`;
  });
  if (hidden) html += `<div class="df-gap">${hidden} unchanged line${hidden === 1 ? "" : "s"}</div>`;
  return html;
}

// the approval card, now with the diff
approveWrite = async function (node, step, path, content, existed) {
  const c = cur(), ws = c && c.agent && c.agent.ws; let before = null;
  if (existed && ws) { try { const r = await api().ws_read_full(ws, path); if (r.ok) before = r.text; } catch (e) {} }
  return new Promise((resolve) => {
    const box = document.createElement("div"); box.className = "approve df";
    const ops = before !== null && (before.length + content.length) < 400000 ? dfLines(before, content) : null;
    const add = ops ? ops.filter((o) => o[0] === "+").length : content.split("\n").length, del = ops ? ops.filter((o) => o[0] === "-").length : 0;
    box.innerHTML = `<div class="df-h"><b>${esc(node._agent.name)}</b> wants to ${existed ? "change" : "create"} <code>${esc(path)}</code><span class="df-n"><em class="a">+${add}</em>${existed ? `<em class="d">−${del}</em>` : ""}</span></div>
      <div class="df-body">${ops ? (ops.some((o) => o[0] !== "=") ? dfHtml(ops) : '<div class="df-gap">No change: the file would stay the same</div>') : `<pre>${esc(clip(content, 6000))}</pre>`}</div>
      <div class="acts"><button class="btn go ok">Allow</button><button class="btn no">Deny</button></div>`;
    node.querySelector(".body").appendChild(box); scrollDown(true); Mascot.emote("confused", 30);
    const done = (ok) => { box.remove(); if (ok) { // remember how to put it back
      step.undo = step.undo || []; step.undo.push({ path, before: before !== null && before.length < 200000 ? before : null, created: !existed, big: existed && (before === null || before.length >= 200000) }); save(); }
      resolve(ok); };
    box.querySelector(".ok").onclick = () => done(true); box.querySelector(".no").onclick = () => done(false); node._deny = () => { box.remove(); resolve(false); };
  });
};

// ---------- undo ----------
const baseUpdateAiDF = updateAi;
updateAi = function (node, m) {
  baseUpdateAiDF(node, m);
  const acts = node.querySelector(":scope .body > .msg-acts"); if (!acts) return;
  let b = acts.querySelector('[data-a="undo"]');
  const n = m.undo && !m.undone ? m.undo.length : 0;
  if (n && !b) { b = document.createElement("button"); b.dataset.a = "undo"; b.title = "Put the files this run changed back the way they were"; acts.appendChild(b); }
  if (b) { b.hidden = !n; b.textContent = `undo changes (${n})`; b._m = m; }
};
$("messages").addEventListener("click", async (e) => {
  const b = e.target.closest('[data-a="undo"]'); if (!b || !b._m) return; e.stopPropagation();
  const m = b._m, c = cur(), ws = c && c.agent && c.agent.ws; if (!ws) return toast("The project folder is not set");
  if (generating) return toast("Wait for the reply to finish first");
  const list = (m.undo || []).slice().reverse(), names = list.map((u) => u.path).join(", ");
  if (!confirm(`Undo the changes this run made to: ${names}?\n\nFiles it changed go back to how they were, and files it created are deleted.`)) return;
  let ok = 0, bad = [];
  for (const u of list) {
    try {
      if (u.created) { const r = await api().ws_delete(ws, u.path); r.ok ? ok++ : bad.push(u.path); }
      else if (u.before !== null) { const r = await api().ws_write(ws, u.path, u.before); r.ok ? ok++ : bad.push(u.path); }
      else bad.push(u.path + " (too big to restore)");
    } catch (x) { bad.push(u.path); }
  }
  if (!bad.length) { m.undone = true; save(); renderAll(); }
  toast(bad.length ? `Restored ${ok}; could not restore ${bad.join(", ")}` : `Undid changes to ${ok} file${ok === 1 ? "" : "s"}`);
}, true);
