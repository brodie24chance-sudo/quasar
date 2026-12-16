"use strict";
const $ = (id) => document.getElementById(id);
const DEFAULTS = { system: "You are a helpful, honest assistant.", temperature: 0.7, max_tokens: 4096, fs: 15, theme: "ps", anim: true, mascot: true, think: true, model: "" };
const state = { chats: [], settings: { ...DEFAULTS }, current: null };
let port = 8080, abortCtl = null, generating = false, saveTimer = null, dlPoll = null, dlWas = false;

// ---------- preview mock (only when not running inside the real app) ----------
if (!window.pywebview) {
  const mockModels = [{ path: "C:/m/qwen-9b.gguf", name: "Qwen3.5-9B-abliterated-Q4_K_M", size: 5.6e9, source: "bundled" }, { path: "C:/m/tiny.gguf", name: "tiny-test-Q4", size: 3.9e8, source: "downloaded" }];
  let active = mockModels[0].path, t0 = Date.now(), dl = { active: false, name: "", done: 0, total: 0, error: "", finished: false };
  window.pywebview = { api: {
    get_status: async () => ({ state: Date.now() - t0 > 3500 ? "ready" : "loading", message: "Loading model into memory...", port: 8080, mode: "GPU", model: mockModels.find((m) => m.path === active).name }),
    load_data: async () => JSON.parse(localStorage.getItem("mock") || '{"chats":[],"settings":{}}'),
    save_data: async (d) => (localStorage.setItem("mock", JSON.stringify(d)), true),
    list_models: async () => ({ models: mockModels, active }),
    switch_model: async (p) => { active = p; t0 = Date.now(); return { ok: true }; },
    delete_model: async () => ({ ok: true }),
    search_models: async (q) => ({ ok: true, results: [{ id: "unsloth/Qwen3.5-9B-GGUF", downloads: 1997920, likes: 1094 }, { id: "bartowski/Llama-3.2-1B-Instruct-GGUF", downloads: 420000, likes: 90 }] }),
    repo_files: async () => ({ ok: true, files: [{ name: "model-Q4_K_M.gguf", size: 5.2e9 }, { name: "model-Q8_0.gguf", size: 9.5e9 }] }),
    start_download: async (r, f) => { dl = { active: true, name: f, done: 0, total: 1e9, error: "", finished: false }; const i = setInterval(() => { dl.done += 1e8; if (dl.done >= dl.total) { dl.active = false; dl.finished = true; clearInterval(i); } }, 500); return { ok: true }; },
    download_progress: async () => dl, cancel_download: async () => true,
  } };
  window.addEventListener("DOMContentLoaded", () => setTimeout(() => window.dispatchEvent(new Event("pywebviewready")), 50));
  window.__mockApi = window.pywebview.api; // lets later scripts tell the preview from the real app at the moment they act
}
const api = () => window.pywebview.api;

// ---------- helpers ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gb = (b) => (b >= 1e9 ? (b / 1e9).toFixed(2) + " GB" : (b / 1e6).toFixed(0) + " MB");
const fmtN = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(0) + "k" : String(n));
function toast(t) { const el = $("toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 2200); }

// only real web and mail links may be clickable: a reply (or a web page it quoted) must never get to run code in the
// app through a javascript:, data: or file: link, because the page can reach Orlune's backend
function safeUrl(href, kinds) {
  try { const u = new URL(String(href || "").trim(), "https://invalid.local/"); return u.hostname !== "invalid.local" && kinds.includes(u.protocol) ? u.href : null; } catch (e) { return null; }
}
marked.use({
  breaks: true,
  renderer: {
    html(t) { return esc(typeof t === "string" ? t : t.text || t.raw || ""); },
    link(href, title, text) {
      const u = safeUrl(href, ["http:", "https:", "mailto:"]);
      if (!u) return `<span class="badlink" title="Link removed: it was not a web address">${text}</span>`;
      return `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer"${title ? ` title="${esc(title)}"` : ""}>${text}</a>`;
    },
    image(href, title, text) {
      const u = safeUrl(href, ["http:", "https:"]);
      return u ? `<img src="${esc(u)}" alt="${esc(text || "")}"${title ? ` title="${esc(title)}"` : ""} loading="lazy" referrerpolicy="no-referrer">` : esc(text || "");
    },
    code(a, lang) {
      const code = typeof a === "string" ? a : a.text, l = (typeof a === "string" ? lang : a.lang) || "code";
      return `<div class="codeblock"><div class="codehead"><span>${esc(l)}</span><button class="copy">Copy code</button></div><pre><code>${esc(code)}</code></pre></div>`;
    },
  },
});
const md = (s) => marked.parse(s || "");

function splitThink(raw) {
  let think = "", answer = raw, open = false;
  const o = raw.indexOf("<think>"), c = raw.indexOf("</think>");
  if (o !== -1) {
    const after = raw.slice(o + 7), ce = after.indexOf("</think>");
    if (ce === -1) { think = after; answer = raw.slice(0, o); open = true; }
    else { think = after.slice(0, ce); answer = raw.slice(0, o) + after.slice(ce + 8); }
  } else if (c !== -1) { think = raw.slice(0, c); answer = raw.slice(c + 8); }
  return { think: think.trim(), answer: answer.replace(/^\s+/, ""), open };
}

// ripple on buttons
document.addEventListener("click", (e) => {
  const b = e.target.closest(".btn"); if (!b || !state.settings.anim) return;
  const r = b.getBoundingClientRect(), s = Math.max(r.width, r.height), d = document.createElement("span");
  d.className = "ripple"; d.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
  b.appendChild(d); setTimeout(() => d.remove(), 650);
});

// ---------- persistence ----------
async function loadData() {
  try { const d = await api().load_data(); state.chats = d.chats || []; state.settings = { ...DEFAULTS, ...(d.settings || {}) }; } catch (e) {}
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { api().save_data({ chats: state.chats, settings: state.settings }); } catch (e) {} }, 400);
}
function applySettings() {
  const s = state.settings, root = document.documentElement;
  root.dataset.theme = s.theme; root.style.setProperty("--fs", s.fs + "px"); root.classList.toggle("noanim", !s.anim);
  $("set-system").value = s.system; $("set-temp").value = s.temperature; $("temp-val").textContent = (+s.temperature).toFixed(2);
  $("set-max").value = s.max_tokens; $("set-fs").value = s.fs; $("fs-val").textContent = s.fs; $("set-anim").checked = s.anim; $("set-mascot").checked = s.mascot; $("think-toggle").classList.toggle("on", !!s.think); Mascot.enable(s.mascot);
  document.querySelectorAll(".theme").forEach((b) => b.classList.toggle("on", b.dataset.theme === s.theme));
}

// ---------- model loading: a bar takes the chat box's place until the model is ready ----------
const LOAD = { run: 0 };
function loadBar() {
  let el = $("load-bar"); if (el) return el;
  el = document.createElement("div"); el.id = "load-bar"; el.setAttribute("role", "status");
  el.innerHTML = '<div class="lb-top"><span class="lb-t"></span><span class="lb-pct"></span></div><div class="lb-g" aria-hidden="true"></div>' +
    '<div class="lb-acts" hidden><button class="btn go" data-a="models">Open Models</button><button class="btn" data-a="close">Close</button></div>';
  el.addEventListener("click", (e) => { const a = e.target.closest("button")?.dataset.a; if (!a) return; $("composer").classList.remove("loading"); if (a === "models") openPanel("models"); });
  $("box").before(el); return el;
}
function loadPaint(el, p) {
  const N = Math.max(24, Math.floor((el.querySelector(".lb-g").clientWidth || 360) / 9)), f = p * N, t = performance.now() / 160, g = ".:+%#@"; let s = "";
  for (let i = 0; i < N; i++) { const d = f - i; s += d >= 1 ? g[(Math.floor(t + i * 1.7) % 3) + 3] : d > 0 ? g[Math.floor(d * 3)] : "\u00b7"; }
  el.querySelector(".lb-g").textContent = s; el.querySelector(".lb-pct").textContent = Math.round(p * 100) + "%";
  el.dataset.c = p < 0.25 ? "red" : p < 0.5 ? "orange" : p < 0.75 ? "yellow" : "green";
}
async function waitReady(title) {
  const run = ++LOAD.run, el = loadBar(), start = Date.now(), mine = () => run === LOAD.run; let shown = false;
  // the engine gives no percentage, so the bar is paced by how long this took last time
  const expect = ((state.settings && state.settings.loadMs) || {})[title] || 12000;
  for (;;) {
    let s; try { s = await api().get_status(); } catch (e) { await sleep(300); continue; }
    port = s.port;
    if (s.state === "ready") {
      nCtx = 0; setChip(s); Mascot.set("idle"); Mascot.happy();
      if (shown) (state.settings.loadMs = state.settings.loadMs || {})[title] = Date.now() - start;
      if (shown && mine()) { loadPaint(el, 1); await sleep(450); }
      if (mine()) $("composer").classList.remove("loading");
      return true;
    }
    if (s.state === "error") {
      Mascot.set("dead");
      if (mine()) { $("composer").classList.add("loading"); loadPaint(el, 1); el.dataset.c = "red"; el.querySelector(".lb-t").textContent = s.message || "Could not load the model"; el.querySelector(".lb-pct").textContent = ""; el.querySelector(".lb-acts").hidden = false; }
      return false;
    }
    if (mine()) {
      if (!shown) { shown = true; Mascot.set("work"); $("composer").classList.add("loading"); el.querySelector(".lb-acts").hidden = true; }
      el.querySelector(".lb-t").textContent = /retry/i.test(s.message || "") ? title + " · " + s.message : title; loadPaint(el, 0.95 * (1 - Math.exp((-1.8 * (Date.now() - start)) / expect)));
    }
    await sleep(250);
  }
}
let lastStatus = {};
function setChip(s) { lastStatus = s; $("chip").textContent = s.mode || ""; $("model-btn").textContent = `${s.model || "no model"} ▾`; }

// ---------- chats ----------
const cur = () => state.chats.find((c) => c.id === state.current);
function newChat() {
  if (generating) return;
  const c = { id: Date.now().toString(36), title: "New chat", messages: [] };
  state.chats.unshift(c); state.current = c.id; renderAll(); save();
}
function renderHistory() {
  $("title").textContent = cur() ? cur().title : "";
  const el = $("chat-list"); el.innerHTML = "";
  state.chats.forEach((c, i) => {
    const d = document.createElement("div"); d.className = "item" + (c.id === state.current ? " active" : ""); d.style.animationDelay = i * 30 + "ms";
    d.innerHTML = `<span>${esc(c.title)}</span><button class="del" title="Delete">✕</button>`;
    d.onclick = () => { if (!generating) { state.current = c.id; renderAll(); closePanels(); Mascot.fetch($("new-chat")); } };
    d.querySelector(".del").onclick = (e) => {
      e.stopPropagation(); if (generating) return;
      state.chats = state.chats.filter((x) => x.id !== c.id); Mascot.emote("sad", 14);
      if (state.current === c.id) state.current = state.chats[0]?.id || null;
      state.current ? (renderAll(), save()) : newChat();
    };
    el.appendChild(d);
  });
}

// message nodes are built once; streaming only touches the answer / think body (keeps <details> state, avoids replaying animations)
function userNode(m) { const d = document.createElement("div"); d.className = "line user"; d.innerHTML = `<span class="prompt">PS&gt;</span><span class="t">${esc(m.content)}</span>`; return d; }
function aiNode(m) {
  const d = document.createElement("div"); d.className = "line ai";
  d.innerHTML = `<div class="body"><div class="answer"></div></div>`;
  updateAi(d, m); return d;
}
function updateAi(node, m) {
  const { think, answer, open } = splitThink((m.reasoning ? `<think>${m.reasoning}</think>` : "") + m.content);
  const body = node.querySelector(".body");
  let det = node.querySelector("details.think");
  if (think && !det) {
    det = document.createElement("details"); det.className = "think"; det._auto = true; det.open = true;
    det.innerHTML = `<summary></summary><div class="think-body"></div>`;
    det.addEventListener("toggle", () => { if (det._auto) det._auto = false; else det.dataset.user = "1"; });
    body.insertBefore(det, body.firstChild);
  }
  if (det) {
    det.classList.toggle("live", open || (generating && !answer));
    det.querySelector("summary").textContent = open || (generating && !answer) ? "reasoning..." : "reasoning";
    const tb = det.querySelector(".think-body"); if (tb.textContent !== think) { tb.textContent = think; tb.scrollTop = tb.scrollHeight; }
    if (!open && answer && det.open && !det.dataset.user) { det._auto = true; det.open = false; }   // auto-collapse once the answer starts
  }
  node.querySelector(".answer").innerHTML = md(answer);
  if (typeof renderSources === "function") renderSources(node, m);
}
function bannerNode() {
  const d = document.createElement("div"); d.className = "greet";
  d.innerHTML = `<img src="icon.png" alt=""><h1>What do you need${window.userName ? ", " + esc(window.userName) : ""}?</h1>`;
  return d;
}
let aiNodeLive = null;
function renderMessages() {
  const c = cur(), box = $("messages"); box.innerHTML = ""; aiNodeLive = null;
  if (!c || !c.messages.length) box.appendChild(bannerNode());
  else c.messages.forEach((m) => box.appendChild(m.role === "user" ? userNode(m) : aiNode(m)));
  scrollDown(true);
}
function renderAll() { renderHistory(); renderMessages(); refreshUsage(); }
function scrollDown(force) { const s = $("screen"); if (force || s.scrollHeight - s.scrollTop - s.clientHeight < 120) s.scrollTop = s.scrollHeight; }

// ---------- streaming ----------
function setGenerating(g) { generating = g; $("send").hidden = g; $("stop").hidden = !g; }

// when the user asks for a graph, the answer must contain one: ask once more for just the graph if it is missing
const wantsGraph = (t) => /\b(graphs?|graphing|graphed|plots?|plotting|plotted|sketch)\b/i.test(t || "");
const hasGraph = (t) => /```(plot|mermaid)\b/i.test(t || "");
async function graphFollowUp(msgs, answer) {
  abortCtl = new AbortController();
  const ask = "The user asked for a graph and your answer has none. Reply with ONLY the graph, in this exact format and nothing else. For a function use a plot block, one curve per line, plain formulas (x^2, sqrt(x), cbrt(x), sin(x), abs(x)), then an x range and optional key points:\n```plot\ny = x^(4/3) - 2*x\nx: -3..4\npoints: (0, 0), (1.5, -1.2)\n```\nFor anything that is not a function (steps, a process, relationships) use a ```mermaid diagram instead.";
  const body = { messages: [...msgs, { role: "assistant", content: String(answer).slice(0, 6000) }, { role: "user", content: ask }], stream: false, temperature: 0.3, max_tokens: 900, chat_template_kwargs: { enable_thinking: false } };
  const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" }, signal: abortCtl.signal, body: JSON.stringify(body) });
  if (!r.ok) return "";
  const j = await r.json(), out = j.choices?.[0]?.message?.content || "";
  const m = /```(plot|mermaid)[^\n]*\n[\s\S]*?```/i.exec(out);
  return m ? m[0] : "";
}
async function send() {
  const input = $("input"), text = input.value.trim(), c = cur();
  if (!text || generating || !c) return;
  input.value = ""; autosize();
  c.messages.push({ role: "user", content: text });
  if (c.messages.length === 1) c.title = text.slice(0, 40);
  const reply = { role: "assistant", content: "", reasoning: "" };
  c.messages.push(reply);
  if (c.messages.length === 2) $("messages").innerHTML = "";
  $("messages").appendChild(userNode(c.messages.at(-2)));
  aiNodeLive = aiNode(reply); aiNodeLive.classList.add("streaming"); $("messages").appendChild(aiNodeLive);
  renderHistory(); scrollDown(true); setGenerating(true); Mascot.set("think");
  updateAi(aiNodeLive, reply);

  const msgs = await buildMessages(c, text, reply);
  abortCtl = new AbortController();
  let frame = 0, outcome = "happy"; const node = aiNodeLive;
  const paint = () => { frame = 0; updateAi(node, reply); scrollDown(); Mascot.set(reply.content ? "type" : "think"); };
  try {
    const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: abortCtl.signal,
      body: JSON.stringify({ messages: msgs, stream: true, temperature: +state.settings.temperature, max_tokens: typeof modeMax === "function" ? modeMax() : +state.settings.max_tokens, repeat_penalty: 1.05, dry_multiplier: 0.8, dry_base: 1.75, dry_allowed_length: 3, chat_template_kwargs: { enable_thinking: typeof modeThink === "function" ? modeThink() : !!state.settings.think } }),
    });
    if (!r.ok) throw new Error("Server returned " + r.status);
    const reader = r.body.getReader(), dec = new TextDecoder(); let buf = "";
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith("data:")) continue;
        const p = line.slice(5).trim(); if (p === "[DONE]") continue;
        try { const j = JSON.parse(p); if (j.timings) lastTimings = j.timings; const d = j.choices?.[0]?.delta || {}; if (d.reasoning_content) reply.reasoning += d.reasoning_content; if (d.content) reply.content += d.content; } catch (e) {}
      }
      // a model stuck repeating itself: stop it instead of letting it fill the screen
      if (typeof looping === "function" && (looping(reply.content) || looping(reply.reasoning))) { reply.looped = true; abortCtl.abort(); break; }
      if (!frame) frame = requestAnimationFrame(paint);
    }
  } catch (e) { outcome = e.name === "AbortError" ? "confused" : "hurt"; if (e.name !== "AbortError") { reply.content += `\n\n**Error:** ${e.message}`; if (typeof orlFail === "function") orlFail("The reply failed", e.message); } }
  if (reply.looped) {
    delete reply.looped; outcome = "confused";
    reply.content = (typeof trimLoop === "function" ? trimLoop(reply.content) : reply.content).trim() + "\n\n_(stopped: the model started repeating itself. A bigger or less compressed model, like a Q4 one, avoids this.)_";
  }
  if (!reply.content.trim() && reply.reasoning.trim() && outcome === "happy") { reply.content = reply.reasoning.trim(); reply.reasoning = ""; }  // model answered inside its reasoning
  if (outcome === "happy" && wantsGraph(text) && reply.content.trim() && !hasGraph(reply.content)) {
    reply.live = "Drawing the graph"; updateAi(node, reply);
    try { const g = await graphFollowUp(msgs, reply.content); if (g) reply.content += "\n\n" + g; } catch (e) { if (e.name === "AbortError") outcome = "confused"; }
    reply.live = "";
  }
  if (!reply.content && !reply.reasoning) reply.content = "_(stopped)_";
  lastOutcome = outcome;
  cancelAnimationFrame(frame); setGenerating(false); abortCtl = null;
  node.classList.remove("streaming"); updateAi(node, reply); save(); Mascot.set("idle"); Mascot.emote(outcome, outcome === "happy" ? 10 : 16); if (lastTimings) sessionTokens += lastTimings.predicted_n || 0; refreshUsage();
}

// ---------- panels ----------
function openPanel(name) {
  closePanels(); Mascot.perch(document.querySelector(`#p-${name} .p-head h3`)); $("p-" + name).classList.add("on"); $("backdrop").classList.add("on");
  if (name === "models") { refreshModels(); moveInk(); }
  if (name === "usage") refreshUsage();
  if (name === "train") { openTrain(); moveInk(); }
}
function closePanels() { document.querySelectorAll(".panel.on").forEach((p) => p.classList.remove("on")); $("backdrop").classList.remove("on"); Mascot.home(); }
function moveInk(panel) {
  panel = panel || document.querySelector(".panel.on"); if (!panel) return;
  const t = panel.querySelector(".tab.on"), ink = panel.querySelector(".tab-ink");
  if (t && ink) { ink.style.left = t.offsetLeft + "px"; ink.style.width = t.offsetWidth + "px"; }
}
function setTab(name) {
  const tab = document.querySelector(`.tab[data-tab="${name}"]`), panel = tab.closest(".panel");
  panel.querySelectorAll(".tab").forEach((t) => t.classList.toggle("on", t === tab));
  panel.querySelectorAll(".tabpane").forEach((p) => p.classList.toggle("on", p.id === "tab-" + name));
  moveInk(panel); if (name === "web" && !$("web-list").children.length) searchWeb("");
}

// ---------- models ----------
async function refreshModels() {
  const { models, active } = await api().list_models(), el = $("model-list"); el.innerHTML = "";
  if (!models.length) el.innerHTML = `<div class="empty">No models yet. Open "Browse online" to download one.</div>`;
  models.forEach((m, i) => {
    const d = document.createElement("div"), on = m.path === active; d.className = "card" + (on ? " active" : ""); d.style.animationDelay = i * 50 + "ms";
    const notChat = m.kind && m.kind !== "chat";
    d.innerHTML = `<div class="row1"><span class="nm">${esc(m.name)}</span><span class="badge">${gb(m.size)}</span></div>
      <div class="row1" style="margin-top:6px">${notChat ? `<span class="fit no">${m.kind === "partial" ? "Missing a part. Download it again to finish" : m.kind === "image" ? "Image-generation model, not a chat model" : "Damaged or not a model file"}</span>` : fitTag(m.fit)}</div>
      <div class="row1" style="margin-top:8px"><span class="dim small">${m.source}${m.arch ? " · " + esc(m.arch) : ""}</span><span>${on ? '<span class="dim">active</span>' : `${notChat ? "" : '<button class="btn load">Load</button>'} ${m.source === "downloaded" ? '<button class="btn del">Delete</button>' : ""}`}</span></div>`;
    d.querySelector(".load")?.addEventListener("click", () => switchModel(m));
    d.querySelector(".del")?.addEventListener("click", async () => { if (!confirm(`Delete ${m.name}?`)) return; const r = await api().delete_model(m.path); r.ok ? (toast("Deleted"), refreshModels()) : toast(r.error); });
    el.appendChild(d);
  });
}
async function switchModel(m) {
  if (abortCtl) abortCtl.abort();
  closePanels();
  const r = await api().switch_model(m.path);
  if (!r.ok) return toast(r.error);
  state.settings.model = m.path; save();
  await waitReady("Loading " + m.name);
}
async function searchWeb(q) {
  const el = $("web-list"); el.innerHTML = `<div class="empty">Searching<span class="dots"></span></div>`;
  const r = await api().search_models(q);
  if (!r.ok) { el.innerHTML = `<div class="empty msg-err">${esc(r.error)}</div>`; return; }
  el.innerHTML = r.results.length ? "" : `<div class="empty">Nothing found.</div>`; if (!r.results.length) Mascot.emote("confused", 18);
  r.results.forEach((m, i) => {
    const d = document.createElement("div"); d.className = "card"; d.style.animationDelay = i * 40 + "ms";
    d.innerHTML = `<div class="row1"><span class="nm">${esc(m.id)}</span><span class="badge">${m.gated ? "login needed · " : ""}↓ ${fmtN(m.downloads)}</span></div><div class="row1" style="margin-top:4px">${m.vision ? '<span class="tagv">can see images</span>' : "<span></span>"}<span class="sub small">click to see files</span></div><div class="files"></div>`;
    d.querySelector(".row1").style.cursor = "pointer";
    d.querySelector(".row1").onclick = async () => {
      d.classList.toggle("open"); const fl = d.querySelector(".files"); if (fl.dataset.loaded) return;
      fl.innerHTML = `<span class="dim small">Loading files<span class="dots"></span></span>`;
      const f = await api().repo_files(m.id);
      if (!f.ok) { fl.innerHTML = `<span class="msg-err small">${esc(f.error)}</span>`; return; }
      fl.dataset.loaded = 1; fl.innerHTML = f.files.length ? "" : `<span class="dim small">No single-file GGUFs here.</span>`;
      f.files.forEach((x) => {
        const row = document.createElement("div"); row.className = "file";
        row.innerHTML = `<span class="nm">${esc(x.name)}<br>${fitTag(x.fit)}</span><span><span class="badge">${gb(x.size)}</span> <button class="btn">Download</button></span>`;
        row.querySelector("button").onclick = async () => { const r = await api().start_download(m.id, x.name); r.ok ? (toast("Download started"), pollDownload()) : toast(r.error); };
        fl.appendChild(row);
      });
    };
    el.appendChild(d);
  });
}
function pollDownload() {
  clearInterval(dlPoll);
  const tick = async () => {
    const s = await api().download_progress(), box = $("dl-box"), chip = $("dl-chip"), pct = s.total ? Math.floor((s.done / s.total) * 100) : 0;
    if (s.active) {
      if (!generating) Mascot.set("work"); dlWas = true; box.hidden = false; chip.hidden = false; chip.textContent = `↓ ${pct}%`;
      box.innerHTML = `<div>Downloading <b>${esc(s.name)}</b></div><div class="dl-bar"><i style="width:${pct}%"></i></div><div class="row1" style="display:flex;justify-content:space-between"><span class="dim small">${gb(s.done)} / ${s.total ? gb(s.total) : "?"} (${pct}%)</span><button class="btn stop" id="dl-cancel">Cancel</button></div>`;
      $("dl-cancel").onclick = () => api().cancel_download();
    } else {
      clearInterval(dlPoll); chip.hidden = true; if (dlWas) { dlWas = false; if (!generating) Mascot.set("idle"); if (s.finished) Mascot.happy(); }
      if (s.finished) { box.hidden = true; toast("Download complete: " + s.name); refreshModels(); }
      else if (s.error) { Mascot.emote(/cancel/i.test(s.error) ? "confused" : "hurt", 18); box.hidden = false; box.innerHTML = `<span class="msg-err">${esc(s.error)}</span>`; setTimeout(() => (box.hidden = true), 6000); }
    }
  };
  tick(); dlPoll = setInterval(tick, 800);
}

// ---------- wiring ----------
function autosize() { const t = $("input"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 180) + "px"; }
$("input").addEventListener("input", autosize);
$("input").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } });
$("send").onclick = send; $("stop").onclick = () => abortCtl && abortCtl.abort();
$("new-chat").onclick = () => { newChat(); $("input").focus(); };
document.querySelectorAll("[data-open]").forEach((b) => (b.onclick = () => openPanel(b.dataset.open)));
document.querySelectorAll("[data-close]").forEach((b) => (b.onclick = closePanels));
$("backdrop").onclick = closePanels;
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePanels(); });
document.querySelectorAll(".tab").forEach((t) => (t.onclick = () => setTab(t.dataset.tab)));
$("q-go").onclick = () => searchWeb($("q").value.trim()); $("q").addEventListener("keydown", (e) => e.key === "Enter" && searchWeb($("q").value.trim()));
document.querySelectorAll(".chipbtn").forEach((b) => (b.onclick = () => { $("q").value = b.dataset.q; searchWeb(b.dataset.q); }));
$("messages").addEventListener("click", (e) => {
  if (!e.target.classList.contains("copy")) return;
  const code = e.target.closest(".codeblock").querySelector("code").innerText, ok = () => { e.target.textContent = "Copied!"; setTimeout(() => (e.target.textContent = "Copy code"), 1500); };
  (navigator.clipboard?.writeText(code) || Promise.reject()).then(ok).catch(() => { const ta = document.createElement("textarea"); ta.value = code; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); ok(); });
});
$("set-system").oninput = (e) => { state.settings.system = e.target.value; save(); };
$("set-temp").oninput = (e) => { state.settings.temperature = +e.target.value; $("temp-val").textContent = (+e.target.value).toFixed(2); save(); };
$("set-max").onchange = (e) => { state.settings.max_tokens = Math.max(64, +e.target.value || 4096); save(); };
$("set-fs").oninput = (e) => { state.settings.fs = +e.target.value; applySettings(); save(); };
$("set-mascot").onchange = (e) => { state.settings.mascot = e.target.checked; applySettings(); save(); };
$("set-anim").onchange = (e) => { state.settings.anim = e.target.checked; applySettings(); save(); };
document.querySelectorAll(".theme").forEach((b) => (b.onclick = () => { state.settings.theme = b.dataset.theme; applySettings(); save(); }));
$("delete-all").onclick = () => { if (generating || !confirm("Delete all chats?")) return; state.chats = []; newChat(); closePanels(); Mascot.emote("angry", 22); };

async function boot() {
  await ensureLogin();
  await loadData(); applySettings();
  $("app").hidden = false;
  if (!state.chats.length) newChat(); else { state.current = state.chats[0].id; renderAll(); }
  if (await waitReady("Loading model")) $("input").focus();
  pollDownload();
}
window.addEventListener("pywebviewready", boot);

// ---------- composer options + shortcuts ----------
function toggleThink() { state.settings.think = !state.settings.think; applySettings(); save(); toast("think " + (state.settings.think ? "on" : "off")); }
$("think-toggle").onclick = toggleThink;
async function openModelMenu() {
  const menu = $("model-menu"); if (!menu.hidden) { menu.hidden = true; return; }
  const { models, active } = await api().list_models(); menu.innerHTML = "";
  models.forEach((m) => {
    const b = document.createElement("button"); b.className = "mi" + (m.path === active ? " on" : "");
    b.innerHTML = `<span>${esc(m.name)}</span><span class="meta">${gb(m.size)}</span>`;
    b.onclick = () => { menu.hidden = true; if (m.path !== active && !generating) switchModel(m); };
    menu.appendChild(b);
  });
  const more = document.createElement("button"); more.className = "mi more"; more.innerHTML = "<span>download more...</span>";
  more.onclick = () => { menu.hidden = true; openPanel("models"); setTab("web"); };
  menu.appendChild(more); menu.hidden = false;
}
$("model-btn").onclick = (e) => { e.stopPropagation(); openModelMenu(); };
document.addEventListener("click", (e) => { if (!e.target.closest(".sel")) $("model-menu").hidden = true; });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") $("model-menu").hidden = true;
  if (!e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase(), map = { b: () => toggleSidebar(), m: () => openPanel("models"), ",": () => openPanel("settings"), u: () => openPanel("usage"), n: () => { newChat(); closePanels(); $("input").focus(); }, t: toggleThink };
  if (map[k]) { e.preventDefault(); map[k](); }
});

// ---------- context window ----------
let lastOutcome = "happy", lastTimings = null, sessionTokens = 0, nCtx = 0, usageSeq = 0;
const SEG = [["Your messages", "#3b82f6"], ["Orlune replies", "#10b981"], ["System + training", "#d99a1c"], ["Formatting", "#8a8a8a"]];
const kfmt = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n));
async function countTokens(text) {
  if (!text) return 0;
  const r = await fetch(`http://127.0.0.1:${port}/tokenize`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: text }) });
  return ((await r.json()).tokens || []).length;
}
async function refreshUsage() {
  if (generating) return;
  const seq = ++usageSeq, c = cur(), msgs = c ? c.messages : [];
  let parts;
  try {
    if (!nCtx) { const p = await (await fetch(`http://127.0.0.1:${port}/props`)).json(); nCtx = p.default_generation_settings?.n_ctx || 8192; }
    const join = (role) => msgs.filter((m) => m.role === role).map((m) => m.content).join(" ");
    const [u, a, sys] = await Promise.all([countTokens(join("user")), countTokens(join("assistant")), countTokens(state.settings.system + " " + trainStaticText())]);
    parts = [u, a, sys, (msgs.length + (state.settings.system.trim() ? 1 : 0)) * 4];
  } catch (e) { return; }
  if (seq !== usageSeq) return;
  const used = parts.reduce((x, y) => x + y, 0), pct = Math.min(100, Math.round((used / nCtx) * 100)), free = Math.max(0, nCtx - used);
  const ctx = $("ctx"); $("ctx-txt").textContent = pct + "%"; ctx.style.setProperty("--p", pct); ctx.classList.toggle("warn", pct >= 80);
  $("u-model").textContent = lastStatus.model || "none"; $("u-backend").textContent = "llama.cpp · " + (lastStatus.mode || "?");
  $("u-pct").textContent = pct + "% used"; $("u-total").textContent = `${kfmt(used)} / ${kfmt(nCtx)}`;
  $("u-bar").innerHTML = parts.map((n, i) => `<i style="width:${(n / nCtx) * 100}%;background:${SEG[i][1]}"></i>`).join("");
  $("u-rows").innerHTML = parts.map((n, i) => `<div class="urow"><i style="background:${SEG[i][1]}"></i><span>${SEG[i][0]}</span><span class="n">${kfmt(n)}</span><b>${((n / nCtx) * 100).toFixed(1)}%</b></div>`).join("") +
    `<div class="urow free"><i></i><span>Free space</span><span class="n">${kfmt(free)}</span><b>${((free / nCtx) * 100).toFixed(1)}%</b></div>`;
  $("u-note").textContent = pct >= 80 ? "Nearly full. Start a new chat soon, or the model will begin to lose the earliest messages." : "This is how much of the model's memory this chat fills. A new chat starts empty.";
  if (lastTimings) { $("u-last").textContent = (lastTimings.predicted_n || 0) + " tokens"; $("u-speed").textContent = (lastTimings.predicted_per_second || 0).toFixed(1) + " tokens/s"; }
  $("u-session").textContent = kfmt(sessionTokens) + " tokens";
}
$("ctx").onclick = () => openPanel("usage");

// how well a model runs on this PC: [level, label] from the spec scan
function fitTag(f) {
  if (!f) return "";
  const [lvl, label] = f;
  return `<span class="fit ${lvl}" title="Based on your graphics card and memory">${esc(label)}</span>`;
}
