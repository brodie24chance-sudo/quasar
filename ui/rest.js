"use strict";
// Free up memory while idle, and one-click Shorter / Simpler under the last answer.
(function () {
  let lastUse = Date.now(), resting = false, waking = null;
  const mins = () => (state.settings.rest === undefined ? 15 : +state.settings.rest);
  const loading = () => $("composer").classList.contains("loading");
  const busy = () => generating || loading() || (typeof CMP !== "undefined" && CMP.busy);
  ["pointerdown", "pointermove", "keydown", "wheel"].forEach((n) => addEventListener(n, () => (lastUse = Date.now()), { passive: true, capture: true }));
  setInterval(async () => {
    if (busy()) { lastUse = Date.now(); return; }
    if (!state.settings || !mins() || resting || Date.now() - lastUse < mins() * 60000) return;
    try { const r = await api().idle_unload(); if (r && r.ok) resting = true; } catch (e) {}
  }, 15000);
  function wake() {
    if (!resting) return Promise.resolve(true);
    waking = waking || ensureText().then((ok) => { resting = !ok; waking = null; return ok; }, () => { waking = null; return false; });
    return waking;
  }
  // start loading as soon as typing starts, without covering the chat box
  $("input").addEventListener("input", () => { if (resting) api().wake_text(); });
  // anything else that asks the model (compare, summaries, tools) wakes it first
  const plainFetch = window.fetch.bind(window);
  window.fetch = async (url, opts) => { if (resting && String(url).includes("/v1/chat/completions")) await wake(); return plainFetch(url, opts); };

  const sendNow = send;
  send = async function () {
    if (loading() && !(await ensureText())) return; // a scheduled task or redo that fires mid-load waits
    if (resting && !(await wake())) return;
    return sendNow();
  };
  $("send").onclick = () => send();

  const baseApply = applySettings;
  applySettings = function () { baseApply(); if ($("set-rest")) $("set-rest").value = String(mins()); };
  $("set-rest").onchange = (e) => { state.settings.rest = +e.target.value; save(); };
  if (state.settings) $("set-rest").value = String(mins());

  // Home shows the essentials; numbers and storage are one click away
  const stats = document.createElement("button"); stats.className = "hm2-more"; stats.type = "button"; stats.textContent = "Show stats";
  stats.onclick = () => (stats.textContent = $("p-home").classList.toggle("stats") ? "Hide stats" : "Show stats");
  $("p-home").querySelector(".hm2-foot").before(stats);

  // ---------- Shorter / Simpler ----------
  const ASK = {
    shorter: "Rewrite your last answer so it is much shorter. Keep what matters. Reply with the rewritten answer only.",
    simpler: "Rewrite your last answer in simple, everyday words that a beginner can follow. Reply with the rewritten answer only.",
  };
  async function rewrite(kind) {
    const c = cur(); if (!c || busy()) return;
    const m = c.messages.at(-1), user = c.messages.at(-2), node = [...$("messages").querySelectorAll(".line.ai")].pop();
    if (!m || m.role !== "assistant" || !user || !node || !(await ensureText())) return;
    const old = m.content; let acc = "";
    abortCtl = new AbortController(); setGenerating(true); node.classList.add("streaming");
    try {
      const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" }, signal: abortCtl.signal,
        body: JSON.stringify({ stream: true, temperature: 0.4, chat_template_kwargs: { enable_thinking: false }, messages: [
          { role: "user", content: user.content }, { role: "assistant", content: old }, { role: "user", content: ASK[kind] }] }) });
      if (!r.ok) throw new Error("the model answered " + r.status);
      const reader = r.body.getReader(), dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
        while ((i = buf.indexOf("\n")) !== -1) { const ln = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!ln.startsWith("data:") || ln.slice(5).trim() === "[DONE]") continue;
          try { acc += JSON.parse(ln.slice(5)).choices?.[0]?.delta?.content || ""; } catch (e) {} }
        if (acc) { m.content = acc; updateAi(node, m); }
      }
      if (!acc.trim()) throw new Error("nothing came back");
      m.before = m.before || old; m.content = acc.trim(); m.reasoning = ""; delete m.stats;
    } catch (e) {
      m.content = old; toast(e.name === "AbortError" ? "Stopped, kept the first answer" : "Could not rewrite: " + e.message);
    }
    setGenerating(false); node.classList.remove("streaming"); save(); if (cur() === c) renderAll();
  }
  const baseUpdate = updateAi;
  updateAi = function (node, m) {
    baseUpdate(node, m);
    const acts = node.querySelector(":scope .body > .msg-acts"); if (!acts) return;
    const c = cur(), prev = c && c.messages.at(-2);
    const ok = c && !c.agent && c.messages.at(-1) === m && !generating && !m.kind && !!m.content && prev && prev.role === "user" && !(prev.images && prev.images.length);
    for (const k of ["shorter", "simpler"]) {
      let b = acts.querySelector(`[data-a="${k}"]`);
      if (ok && !b) { b = document.createElement("button"); b.dataset.a = k; b.textContent = k; b.title = k === "shorter" ? "Say it in fewer words" : "Say it in easier words"; b.onclick = () => rewrite(k); acts.appendChild(b); }
      if (b) b.hidden = !ok;
    }
    let u = acts.querySelector('[data-a="unrewrite"]');
    const can = ok && !!m.before;
    if (can && !u) { u = document.createElement("button"); u.dataset.a = "unrewrite"; u.textContent = "undo"; u.title = "Bring back the first answer"; u.onclick = () => { m.content = m.before; delete m.before; save(); renderAll(); }; acts.appendChild(u); }
    if (u) u.hidden = !can;
  };
})();

// ---------- the model goes by its real name ----------
// Local models do not reliably know what they are and often say "Claude" or "Gemini", so chats, agents and Code mode tell them.
let whoFile = "";
function whoLine() {
  if (!whoFile) return "";
  const name = parseModel(whoFile.replace(/-\d{5}-of-\d{5}$/, "")).pretty;
  return `The language model you run on is ${name}, running on the user's own PC inside the Orlune app. If asked what model or AI you are, or who made you, go by that. Never claim to be a different one, such as Claude, ChatGPT or Gemini.`;
}
const whoRead = async () => { try { whoFile = (await api().get_status()).model || ""; } catch (e) {} };
const baseSetChipWho = setChip;
setChip = function (s) { if (s && s.model) whoFile = s.model; return baseSetChipWho(s); };
const baseBuildMessagesWho = buildMessages;
buildMessages = async function (chat, text, reply) {
  const msgs = await baseBuildMessagesWho(chat, text, reply);
  await whoRead();
  const who = houseOn() ? "" : whoLine();  // Orlune's own setups already say who they are
  if (!who) return msgs;
  if (msgs[0] && msgs[0].role === "system") msgs[0] = { ...msgs[0], content: who + "\n\n" + msgs[0].content };
  else msgs.unshift({ role: "system", content: who });
  return msgs;
};
const baseToolSpecWho = toolSpec;  // agents and Code mode build their instructions here
toolSpec = function (...args) { const who = whoLine(); return (who ? who + "\n\n" : "") + baseToolSpecWho(...args); };
