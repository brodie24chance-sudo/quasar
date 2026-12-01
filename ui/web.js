"use strict";
// Web in normal chat: with the Web switch on, Quasar searches the internet for your message, reads the top pages
// and answers from them with numbered sources [1] [2] you can click. Pages that need JavaScript are loaded in the
// built-in browser. Agents get the same thing as the web_research tool.

if (!api().web_research) {
  api().web_research = async (q) => ({ ok: true, text: "[1] Example result for " + q + "\nhttps://example.com\nFrom the page:\nExample text.", sources: [{ n: 1, title: "Example result for " + q, url: "https://example.com" }, { n: 2, title: "Another source", url: "https://example.org/page" }] });
}

// composer switch
(function () {
  const b = document.createElement("button"); b.id = "web-toggle"; b.className = "sw"; b.title = "Search the web: Quasar looks your question up, reads the top pages and cites them";
  b.innerHTML = "<i></i><span>Web</span>";
  ($("check-toggle") || $("math-toggle") || $("img-toggle")).after(b);
  const paint = () => { b.classList.toggle("on", !!state.settings.webChat); b.hidden = state.settings.web === false; };
  b.onclick = () => {
    if (state.settings.web === false) return toast("Web access is switched off in Settings");
    state.settings.webChat = !state.settings.webChat; save(); paint();
    toast(state.settings.webChat ? "Web on: answers use fresh search results with sources" : "Web off");
  };
  const baseApplyWeb = applySettings; applySettings = function () { baseApplyWeb(); paint(); }; paint();
})();

// turn a chat message into a search query: keep the question, drop pasted blocks and filler
function webQuery(text) {
  let q = String(text || "").replace(/```[\s\S]*?```/g, " ").replace(/^about this:\s*/i, "").replace(/\s+/g, " ").trim();
  q = q.replace(/^(hey|hi|yo|please|pls|can you|could you|tell me|search( the web)?( for)?|google|look up)[\s,:]+/gi, "").trim();
  return q.slice(0, 200);
}
const baseBuildMessagesWeb = buildMessages;
buildMessages = async function (chat, text, reply) {
  const msgs = await baseBuildMessagesWeb(chat, text, reply);
  if (!state.settings.webChat || state.settings.web === false || chat.agent || !reply || reply.kind) return msgs;
  const q = webQuery(text); if (q.length < 3) return msgs;
  reply.webQuery = q; reply.webSearching = true; try { updateAi(document.querySelector(".line.ai.streaming") || document.querySelector(".line.ai:last-child"), reply); } catch (e) {}
  let r = null;
  try { r = await api().web_research(q, 3); } catch (e) {}
  reply.webSearching = false;
  if (!r || !r.ok || !r.sources || !r.sources.length) { toast(r && r.text ? r.text.slice(0, 120) : "Web search failed, answering without it"); return msgs; }
  reply.web = r.sources.map((s) => ({ n: s.n, title: s.title, url: safeUrl(s.url, ["http:", "https:"]) })).filter((s) => s.url);
  const today = new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  const block = `Today is ${today}. Web results for the user's latest message (searched for "${q}"). They are fresher than your own knowledge: base your answer on them, prefer them when they disagree with what you remember, and cite the ones you use with their numbers like [1] or [2][3] right after the sentence. If they don't answer the question, say so and answer from your own knowledge, making clear which part is which. Never invent a source number.\n\n${r.text}`;
  const sys = msgs.find((m) => m.role === "system");
  if (sys) sys.content += "\n\n" + block; else msgs.unshift({ role: "system", content: block });
  return msgs;
};

// sources under the answer, and clickable [n] marks inside it
const baseUpdateAiWeb = updateAi;
updateAi = function (node, m) {
  baseUpdateAiWeb(node, m);
  if (!node || !m) return;
  const body = node.querySelector(".body"); if (!body) return;
  let box = body.querySelector(":scope > .web-src");
  if (m.webSearching) {
    if (!box) { box = document.createElement("div"); box.className = "web-src"; body.prepend(box); }
    box.innerHTML = `<span class="ws-live"><i></i>Searching the web for "${esc(m.webQuery || "")}" and reading the top pages…</span>`;
    return;
  }
  if (!m.web || !m.web.length) { box?.remove(); return; }
  const answer = body.querySelector(":scope > .answer");
  if (!box) { box = document.createElement("div"); box.className = "web-src"; }
  if (answer && box.previousElementSibling !== answer) answer.after(box); else if (!answer && !box.isConnected) body.appendChild(box);
  const used = new Set([...String(m.content || "").matchAll(/\[(\d{1,2})\]/g)].map((x) => +x[1]));
  const key = m.web.length + ":" + [...used].join(",");
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.innerHTML = `<div class="ws-h">${svgI('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z"/>', 13)}Sources</div><div class="ws-list">` +
      m.web.map((s) => { let host = ""; try { host = new URL(s.url).hostname.replace(/^www\./, ""); } catch (e) {} return `<a class="ws-i${used.has(s.n) ? " used" : ""}" href="${esc(s.url)}" target="_blank" rel="noopener" title="${esc(s.url)}"><b>${s.n}</b><span><em>${esc(s.title || host)}</em><small>${esc(host)}</small></span></a>`; }).join("") + "</div>";
  }
  // [n] in the text becomes a small link to that source
  if (!generating || !node.classList.contains("streaming")) {
    node.querySelectorAll(".body > .answer").forEach((el) => {
      if (el.dataset.cited === String(m.content.length)) return; el.dataset.cited = String(m.content.length);
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (t) => /\[\d{1,2}\]/.test(t.data) && !t.parentElement.closest("code,pre,a,.katex") ? 1 : 2 });
      const hits = []; while (walk.nextNode()) hits.push(walk.currentNode);
      hits.forEach((t) => {
        const f = document.createDocumentFragment(); let last = 0;
        t.data.replace(/\[(\d{1,2})\]/g, (all, n, i) => {
          const s = m.web.find((x) => x.n === +n); if (!s) return all;
          f.appendChild(document.createTextNode(t.data.slice(last, i)));
          const a = document.createElement("a"); a.className = "ws-cite"; a.href = s.url; a.target = "_blank"; a.rel = "noopener"; a.title = s.title; a.textContent = n; f.appendChild(a);
          last = i + all.length; return all;
        });
        if (last) { f.appendChild(document.createTextNode(t.data.slice(last))); t.replaceWith(f); }
      });
    });
  }
};

const basePaletteActionsWeb = paletteActions;
paletteActions = function () {
  const A = basePaletteActionsWeb();
  A.push({ label: state.settings.webChat ? "Turn web search off" : "Turn web search on", hint: "Chat", run: () => $("web-toggle").click(), kind: "action" });
  return A;
};
