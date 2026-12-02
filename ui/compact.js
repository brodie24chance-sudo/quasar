"use strict";
// Auto-compaction: when a chat fills most of the model's memory, the older messages are summarized into a short note and
// folded away (they stay visible, dimmed, and a click shows the note). The model then reads the note plus the recent
// messages, so a long chat keeps going instead of forgetting its beginning.

const CP = { busy: false, keep: 6, at: 0.8 };
const cpAuto = () => state.settings.autoCompact !== false;

function cpPct() { // how full the window is for the current chat, from the same numbers the context dock uses
  if (typeof cdLive !== "function") return 0;
  const n = (typeof nCtx !== "undefined" && nCtx) || 16384, v = cdLive();
  const sum = (typeof cur === "function" && cur() && cur().summary) ? Math.round(cur().summary.length / 3.6) : 0;
  return (v.reduce((a, b) => a + b, 0) + sum) / n;
}
function cpCandidates(c) { // old messages that can be folded: everything but the newest few, skipping pictures and summaries
  const live = c.messages.filter((m) => !m.compacted);
  return live.slice(0, Math.max(0, live.length - CP.keep)).filter((m) => !m.kind || m.kind === "text");
}
async function cpAsk(text) {
  const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stream: false, temperature: 0.2, max_tokens: 700, chat_template_kwargs: { enable_thinking: false }, messages: [
      { role: "system", content: "You compress a conversation so it can continue with less memory. Write a faithful summary in under 350 words: the user's goals, decisions made, facts and names, file names and code identifiers, what is done and what is still open. Plain text, short bullet points. No introduction." },
      { role: "user", content: text }] }) });
  if (!r.ok) throw new Error("The model answered " + r.status);
  const j = await r.json(); return String(j.choices?.[0]?.message?.content || "").trim();
}
async function compactChat(c, auto) {
  if (CP.busy || !c) return false;
  if (generating) return auto ? false : toast("Wait for the reply to finish first");
  const old = cpCandidates(c);
  if (old.length < 3) return auto ? false : toast("This chat is short enough already");
  CP.busy = true; document.body.classList.add("cp-busy");
  const btn = document.getElementById("cp-btn"); if (btn) { btn.disabled = true; btn.textContent = "Compacting…"; }
  try {
    if (!(await ensureText())) throw new Error("The model is not ready");
    let text = (c.summary ? "Earlier summary:\n" + c.summary + "\n\nNewer messages:\n" : "") + old.map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${String(m.content || "").slice(0, 2500)}${(m.steps || []).length ? "\n[used tools: " + m.steps.map((s) => s.name).join(", ") + "]" : ""}`).join("\n\n");
    if (text.length > 24000) text = text.slice(0, 12000) + "\n[...]\n" + text.slice(-12000);
    const sum = await cpAsk(text); if (!sum) throw new Error("The summary came back empty");
    const before = cpPct();
    c.summary = sum; old.forEach((m) => (m.compacted = true)); c.compactedAt = Date.now(); save();
    renderAll(); try { cdPaint(true); } catch (e) {}
    const after = cpPct(); toast(`${auto ? "Auto-compacted" : "Compacted"} ${old.length} messages · ${Math.round(before * 100)}% to ${Math.round(after * 100)}% full`);
    return true;
  } catch (e) { if (!auto) toast("Could not compact: " + (e.message || e)); return false; }
  finally { CP.busy = false; document.body.classList.remove("cp-busy"); if (btn) { btn.disabled = false; btn.textContent = "Compact now"; } }
}
// dimmed old messages and a divider that opens the summary
const baseRenderAllCP = renderAll;
renderAll = function () {
  baseRenderAllCP();
  const c = cur(), box = $("messages"); if (!c || !c.summary) return;
  const kids = [...box.children]; let firstLive = -1, n = 0;
  c.messages.forEach((m, i) => { if (m.compacted && kids[i]) { kids[i].classList.add("compacted"); n++; } else if (firstLive < 0 && kids[i]) firstLive = i; });
  if (!n) return;
  const d = document.createElement("div"); d.className = "cp-div";
  d.innerHTML = `<button type="button"><span>${n} earlier messages were summarized to save space</span><i>show summary</i></button><div class="cp-sum" hidden>${esc(c.summary)}<div class="cp-act"><button type="button" class="cp-undo">Bring the messages back</button></div></div>`;
  d.querySelector("button").onclick = () => { const s = d.querySelector(".cp-sum"); s.hidden = !s.hidden; d.querySelector("i").textContent = s.hidden ? "show summary" : "hide summary"; };
  d.querySelector(".cp-undo").onclick = () => { c.messages.forEach((m) => delete m.compacted); delete c.summary; save(); renderAll(); try { cdPaint(true); } catch (e) {} toast("Messages restored"); };
  box.insertBefore(d, kids[firstLive >= 0 ? firstLive : kids.length] || null);
};
// the dock gets a Compact now button; the setting and the auto check
(function () {
  const dock = $("cd-live"); if (!dock) return;
  const row = document.createElement("div"); row.className = "cp-row";
  row.innerHTML = `<button id="cp-btn" class="cp-btn" type="button" title="Summarize the older messages to free space in the context window">Compact now</button><label class="cp-auto"><input id="cp-auto" type="checkbox"><span>Compact automatically near the limit</span></label>`;
  $("cd-legend").after(row);
  $("cp-auto").checked = cpAuto(); $("cp-auto").onchange = (e) => { state.settings.autoCompact = e.target.checked; save(); };
  $("cp-btn").onclick = () => compactChat(cur(), false);
})();
setInterval(() => {
  if (!cpAuto() || generating || CP.busy) return;
  const a = $("auth"); if (a && !a.hidden) return;
  const c = cur(); if (!c || !c.messages.length) return;
  if (cpPct() >= CP.at && cpCandidates(c).length >= 3 && Date.now() - (c.compactedAt || 0) > 90000) compactChat(c, true);
}, 5000);
// the usage numbers ignore folded messages and count the summary instead
const baseCdLiveCP = typeof cdLive === "function" ? cdLive : null;
if (baseCdLiveCP) cdLive = function () {
  const c = cur(); if (!c || !c.summary) return baseCdLiveCP();
  const real = c.messages; c.messages = real.filter((m) => !m.compacted);
  try { const v = baseCdLiveCP(); v[2] += Math.round(c.summary.length / 3.6); return v; } finally { c.messages = real; }
};
const basePaletteActionsCP = paletteActions;
paletteActions = function () { const A = basePaletteActionsCP(), c = cur(); if (c && cpCandidates(c).length >= 3) A.push({ label: "Compact this chat (summarize older messages)", hint: "", kind: "action", run: () => compactChat(c, false) }); return A; };
