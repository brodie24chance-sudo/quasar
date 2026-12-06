"use strict";
// Smarter AI: memory across chats, long chats that summarise themselves, a double-check mode, asking another model,
// diffs + precise edits + a terminal for agents (every change and command waits for your OK), and scheduled tasks.

const AIX = { sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
async function quickComplete(messages, maxTokens) {
  // one short, non-streamed answer from the loaded model (used for memory, summaries)
  const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, stream: false, temperature: 0.2, max_tokens: maxTokens || 300, chat_template_kwargs: { enable_thinking: false } }) });
  if (!r.ok) throw new Error("the model answered " + r.status);
  const j = await r.json(); return (j.choices?.[0]?.message?.content || "").trim();
}
function settingsGroup(title, note) {
  const g = document.createElement("section"); g.className = "grp";
  g.innerHTML = `<h4>${title}</h4><div class="grp-card"></div>${note ? `<p class="grp-note">${note}</p>` : ""}`;
  const danger = document.querySelector("#p-settings .grp.danger");
  danger ? danger.before(g) : $("p-settings").appendChild(g);
  return g.querySelector(".grp-card");
}

// =========================================================== 1. memory across chats
const MEM = () => (state.settings.memory = state.settings.memory || []);
function memoryText() {
  const m = MEM(); if (!m.length) return "";
  return "Things the user asked you to remember about them (use them when relevant, do not repeat them back unless asked):\n" + m.slice(-25).map((x) => "- " + x.text).join("\n");
}
function addMemory(text, quiet) {
  text = String(text || "").trim().replace(/\s+/g, " ").replace(/[.]+$/, "");
  if (!text || text.length > 200) return false;
  const low = text.toLowerCase();
  if (MEM().some((x) => x.text.toLowerCase() === low)) return false;
  MEM().push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text, t: Date.now() });
  save(); paintMemory(); if (!quiet) toast("Remembered: " + text);
  return true;
}
function forgetMemory(q) {
  const low = String(q || "").toLowerCase().trim(); if (!low) return 0;
  const before = MEM().length;
  state.settings.memory = MEM().filter((x) => !x.text.toLowerCase().includes(low));
  save(); paintMemory(); return before - MEM().length;
}
// put memories into the instructions of every chat and every agent
const baseBuildMem = buildMessages;
buildMessages = async function (chat, text, reply) {
  const msgs = await baseBuildMem(chat, text, reply);
  const mt = state.settings.memoryOn === false ? "" : memoryText();
  if (mt) { if (msgs[0] && msgs[0].role === "system") msgs[0].content += "\n\n" + mt; else msgs.unshift({ role: "system", content: mt }); }
  return await compactIfLong(chat, msgs, reply);
};
const baseToolSpecMem = toolSpec;
toolSpec = function (agent, ws) { const mt = state.settings.memoryOn === false ? "" : memoryText(); return baseToolSpecMem(agent, ws) + (mt ? "\n\n" + mt : ""); };

// "remember that ..." / "forget ..." in a message, and learning facts automatically after a reply
// facts that describe the current request, not the person, are dropped
const TEMPORARY = /\b(help|helps|bug|bugs|error|errors|fix|fixes|fixing|line \d+|needs?|seeks?|asks?|asking|question|wants to know|currently|today|right now|this (code|script|file|problem)|works with)\b/i;
async function learnFrom(text) {
  if (state.settings.memoryOn === false || state.settings.memoryAuto === false) return;
  if (typeof isWeakModel === "function" && isWeakModel()) return;
  if (!/\b(i am|i'm|im|i like|i love|i hate|i prefer|i use|i work|i study|i go to|call me|i live|i'm learning|i want to (be|become|learn)|my (name|job|school|age|class|year|grade|favou?rite|hobby|hobbies|pc|laptop|computer|setup|language|goal|team|game))\b/i.test(text)) return;
  try {
    const out = await quickComplete([
      { role: "system", content: "You pick out lasting facts about the user that would help in future conversations: their preferences, background, skills, projects, tools and goals. Ignore one-off questions, what they are asking for or working on right now, and anything temporary. Write each fact as a short sentence about the user in the third person, like \"Codes Roblox games in Luau\". Reply with only a JSON array of strings, or [] if there is nothing lasting." },
      { role: "user", content: text.slice(0, 1500) }], 160);
    const arr = JSON.parse((out.match(/\[[\s\S]*\]/) || ["[]"])[0]);
    const added = (Array.isArray(arr) ? arr : []).filter((x) => typeof x === "string" && !TEMPORARY.test(x)).slice(0, 3).filter((x) => addMemory(x, true));
    if (added.length) toast("Remembered: " + added.join("; "));
  } catch (e) { /* the model could not produce clean JSON: skip */ }
}

// =========================================================== 2. long chats summarise their older part
async function compactIfLong(chat, msgs, reply) {
  const ctx = typeof nCtx !== "undefined" && nCtx ? nCtx : 8192;
  const est = msgs.reduce((n, m) => n + Math.ceil(String(m.content || "").length / 3.6) + 4, 0);
  const chatMsgs = chat.messages.slice(0, -1);
  if (est < ctx * 0.72 || chatMsgs.length < 8) return msgs;
  const keep = 6, upto = chatMsgs.length - keep;
  if (!chat.compact || chat.compact.upto < upto - 4) {
    const liveNode = document.querySelector(".line.ai.streaming");
    if (reply && liveNode) { reply.live = "Summarising the earlier chat"; updateAi(liveNode, reply); }
    try {
      const transcript = chatMsgs.slice(0, upto).map((m) => (m.role === "user" ? "User: " : "Assistant: ") + String(m.content || "").slice(0, 3000)).join("\n\n");
      const prev = chat.compact ? "Summary so far:\n" + chat.compact.text + "\n\n" : "";
      const text = await quickComplete([
        { role: "system", content: "Summarise this conversation so it can continue later. Keep facts, decisions, numbers, names, code file names and anything the user asked for. Use short bullet points. No introduction." },
        { role: "user", content: prev + transcript.slice(-24000) }], 600);
      if (text) chat.compact = { upto, text, t: Date.now() }; save();
    } catch (e) { return msgs; }
    if (reply) reply.live = "";
  }
  if (!chat.compact) return msgs;
  // msgs = [system?, examples..., chat messages...]: drop the summarised chat messages, put the summary into the system message
  const nChat = chatMsgs.length, cut = Math.min(chat.compact.upto, nChat - 2);
  const head = msgs.slice(0, msgs.length - nChat), tail = msgs.slice(msgs.length - nChat + cut);
  const note = "Summary of the earlier part of this conversation (the full messages are no longer included):\n" + chat.compact.text;
  if (head[0] && head[0].role === "system") head[0] = { ...head[0], content: head[0].content + "\n\n" + note };
  else head.unshift({ role: "system", content: note });
  if (reply) reply.compacted = true;
  return head.concat(tail);
}

// =========================================================== 3. double-check mode and asking another model
async function doubleCheck(c, m, node) {
  // Two steps (tested on the real models): a one-word verdict, and only if it is WRONG, a corrected answer.
  const history = c.messages.slice(0, -1).filter((x) => !x.kind).slice(-6).map((x) => ({ role: x.role, content: String(x.content || "") }));
  const convo = [...history, { role: "assistant", content: m.content },
    { role: "user", content: "You are a strict checker. Look for any mistake in the answer above: wrong facts, wrong arithmetic, wrong logic, broken code, or not answering the question. Work it out yourself first. Then end your reply with a final line that is exactly VERDICT: CORRECT or VERDICT: WRONG." }];
  const call = async (msgs, n) => {
    abortCtl = new AbortController();
    const r = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" }, signal: abortCtl.signal,
      body: JSON.stringify({ messages: msgs, stream: false, temperature: 0.1, max_tokens: n, chat_template_kwargs: { enable_thinking: false } }) });
    const j = await r.json(); return (j.choices?.[0]?.message?.content || "").trim();
  };
  generating = true; setGenerating(true); node.classList.add("streaming"); m.live = "Double-checking"; updateAi(node, m);
  let verdict = "", fixed = "";
  try {
    const v = await call(convo, 600);
    verdict = (v.match(/VERDICT:\s*(CORRECT|WRONG)/gi) || []).pop() || "";
    if (/WRONG/i.test(verdict)) {
      m.live = "Fixing a mistake"; updateAi(node, m);
      fixed = await call([...convo, { role: "assistant", content: v }, { role: "user", content: "Now write the corrected, complete answer to my original question, as if answering it fresh. Do not mention the check or the earlier mistake." }], 2048);
      fixed = fixed.replace(/^\s*VERDICT:.*$/gim, "").trim();
    }
  } catch (e) { /* stopped or failed: keep the answer as it was */ }
  m.live = ""; generating = false; setGenerating(false); abortCtl = null; node.classList.remove("streaming");
  if (fixed && fixed.length > 1) { m.unchecked = m.content; m.content = fixed; m.checked = "fixed"; }
  else if (verdict) m.checked = "ok";
  updateAi(node, m); save();
}
const baseSendAI = send;
send = async function () {
  const text = $("input").value.trim(), c0 = cur();
  // "remember that ..." and "forget ..." are handled here and still sent on to the model
  const rem = /^(?:please\s+)?remember(?: that)?\s+(.{3,200})$/i.exec(text), fg = /^(?:please\s+)?forget(?: that| about)?\s+(.{2,120})$/i.exec(text);
  if (rem) addMemory(rem[1].replace(/^i\b/i, "The user").replace(/\bmy\b/gi, "their"));
  if (fg) { const n = forgetMemory(fg[1]); if (n) toast(`Forgot ${n} thing${n > 1 ? "s" : ""}`); }
  const r = await baseSendAI.apply(this, arguments);
  const c = cur(); if (!c || c !== c0) return r;
  const m = c.messages.at(-1);
  if (!m || m.role !== "assistant" || m.kind || !m.content || /\(stopped|\*\*Error/.test(m.content)) return r;
  if (text && !rem && !fg) learnFrom(text);
  if (state.settings.check && !(c.agent) && !generating) {
    const node = [...document.querySelectorAll("#messages .line.ai")].pop();
    if (node && node._m === m) await doubleCheck(c, m, node);
  }
  return r;
};
async function askAnotherModel() {
  if (generating) return toast("Wait for the reply to finish first");
  const c = cur(); const lastUser = c && [...c.messages].reverse().find((m) => m.role === "user" && !m.kind);
  if (!lastUser) return toast("Ask something first, then compare with another model");
  const list = (await api().list_models() || []).filter((m) => m.kind === "chat");
  const here = state.settings.model;
  const others = list.filter((m) => m.path !== here);
  if (!others.length) return toast("Download another chat model first (Models)");
  const pickBox = document.createElement("div"); pickBox.id = "pal";
  pickBox.innerHTML = `<div class="pal-card"><div class="pal-foot" style="border:0;border-bottom:1px solid var(--line)">Answer your last question again with another model</div><div id="pal-list">${others.map((m, i) => `<div class="pr" data-i="${i}"><span class="pk chat">model</span><span class="pl">${esc(m.name)}</span><span class="ph">${m.size ? (m.size / 1e9).toFixed(1) + " GB" : ""}</span></div>`).join("")}</div></div>`;
  document.body.appendChild(pickBox);
  const chosen = await new Promise((res) => { pickBox.onmousedown = (e) => { const r = e.target.closest(".pr"); if (r) res(others[+r.dataset.i]); else if (e.target === pickBox) res(null); }; });
  pickBox.remove(); if (!chosen) return;
  await api().switch_model(chosen.path); const ok = await waitReady("Loading " + chosen.name); if (!ok) return;
  $("input").value = lastUser.content; autosize();
  await baseSendAI();
  const m = cur().messages.at(-1); if (m && m.role === "assistant") { m.byModel = chosen.name; updateAi([...document.querySelectorAll("#messages .line.ai")].pop(), m); save(); }
  if (here) { await api().switch_model(here); await waitReady("Switching back"); }
}

// labels under a reply: which model, whether it was checked, whether the chat was summarised
const baseUpdateAiAIX = updateAi;
updateAi = function (node, m) {
  baseUpdateAiAIX(node, m);
  const acts = node.querySelector(":scope .body > .msg-acts"); if (!acts) return;
  let t = acts.querySelector(".ai-tags"); if (!t) { t = document.createElement("span"); t.className = "ai-tags"; const k = acts.querySelector(".k-speed"); k ? k.before(t) : acts.appendChild(t); }
  const tags = [];
  if (m.byModel) tags.push(`<span class="tg">${esc(m.byModel)}</span>`);
  if (m.checked === "ok") tags.push('<span class="tg ok" title="Double-checked: no changes needed">checked</span>');
  if (m.checked === "fixed") tags.push('<span class="tg fix" title="Double-check corrected this answer. Click to see the first version.">corrected after check</span>');
  if (m.compacted) tags.push('<span class="tg" title="Older messages were summarised to fit the model\'s memory">earlier chat summarised</span>');
  t.innerHTML = tags.join("");
  const fx = t.querySelector(".tg.fix");
  if (fx && m.unchecked) fx.onclick = () => { const swap = m.content; m.content = m.unchecked; m.unchecked = swap; m.checked = m.checked === "fixed" ? "fixed" : m.checked; updateAi(node, m); save(); toast("Switched between the first and the corrected version"); };
};

// composer switch for the double-check mode
(function () {
  const b = document.createElement("button"); b.id = "check-toggle"; b.className = "sw"; b.title = "Double-check: after each answer, the AI checks it for mistakes and fixes them (slower)";
  b.innerHTML = "<i></i><span>Check</span>";
  ($("math-toggle") || $("img-toggle")).after(b);
  const paint = () => b.classList.toggle("on", !!state.settings.check);
  b.onclick = () => { state.settings.check = !state.settings.check; save(); paint(); toast(state.settings.check ? "Double-check on: answers are checked for mistakes" : "Double-check off"); };
  const baseApplyCk = applySettings; applySettings = function () { baseApplyCk(); paint(); }; paint();
})();

// =========================================================== 4. agents: diffs, precise edits, a terminal
function lineDiff(a, b) {
  const A = a.split("\n"), B = b.split("\n");
  let s = 0; while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let ea = A.length - 1, eb = B.length - 1; while (ea >= s && eb >= s && A[ea] === B[eb]) { ea--; eb--; }
  const midA = A.slice(s, ea + 1), midB = B.slice(s, eb + 1), out = [];
  const ctx = 3;
  for (let i = Math.max(0, s - ctx); i < s; i++) out.push([" ", A[i], i + 1]);
  if (midA.length * midB.length <= 250000) {
    // LCS on the changed middle part
    const n = midA.length, m = midB.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = midA[i] === midB[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && midA[i] === midB[j]) { out.push([" ", midA[i], s + i + 1]); i++; j++; }
      else if (j < m && (i >= n || L[i][j + 1] > L[i + 1][j])) { out.push(["+", midB[j], null]); j++; }
      else { out.push(["-", midA[i], s + i + 1]); i++; }
    }
  } else { midA.forEach((l, i) => out.push(["-", l, s + i + 1])); midB.forEach((l) => out.push(["+", l, null])); }
  for (let i = ea + 1; i < Math.min(A.length, ea + 1 + ctx); i++) out.push([" ", A[i], i + 1]);
  const add = out.filter((x) => x[0] === "+").length, del = out.filter((x) => x[0] === "-").length;
  return { rows: out, add, del };
}
function diffHtml(d) {
  return `<div class="diff">${d.rows.slice(0, 600).map(([k, l]) => `<div class="dl ${k === "+" ? "a" : k === "-" ? "d" : ""}"><span class="dk">${k}</span><span class="dt">${esc(l)}</span></div>`).join("")}${d.rows.length > 600 ? '<div class="dl"><span class="dk"></span><span class="dt">… more changes not shown</span></div>' : ""}</div>`;
}
// writes to an existing file now show a diff instead of the whole new file
approveWrite = async function (node, step, path, content, existed) {
  let old = "";
  if (existed) { try { const r = await api().ws_read_full(node._agent && cur().agent ? cur().agent.ws : "", path); if (r.ok) old = r.text; } catch (e) {} }
  return new Promise((resolve) => {
    const box = document.createElement("div"); box.className = "approve";
    const d = existed && old ? lineDiff(old, content) : null;
    box.innerHTML = `<div><b>${esc(node._agent.name)}</b> wants to ${existed ? "change" : "create"} <code>${esc(path)}</code>${d ? ` <span class="dstat"><b class="a">+${d.add}</b> <b class="d">−${d.del}</b></span>` : ` (${(new Blob([content]).size / 1024).toFixed(1)} KB)`}</div>
      ${d ? diffHtml(d) : `<details open><summary>Preview</summary><pre>${esc(clip(content, 6000))}</pre></details>`}
      <div class="acts"><button class="btn go ok">Allow</button><button class="btn no">Deny</button></div>`;
    node.querySelector(".body").appendChild(box); scrollDown(true);
    box.querySelector(".ok").onclick = () => { box.remove(); resolve(true); };
    box.querySelector(".no").onclick = () => { box.remove(); resolve(false); };
    node._deny = () => { box.remove(); resolve(false); };
  });
};
async function approveCommand(node, command) {
  return new Promise((resolve) => {
    const box = document.createElement("div"); box.className = "approve";
    box.innerHTML = `<div><b>${esc(node._agent.name)}</b> wants to run a command in your folder:</div><pre class="cmd">${esc(command)}</pre>
      <div class="sub small">It runs with your permissions in the workspace folder, for up to 2 minutes.</div>
      <div class="acts"><button class="btn go ok">Run it</button><button class="btn no">Don't run</button></div>`;
    node.querySelector(".body").appendChild(box); scrollDown(true);
    box.querySelector(".ok").onclick = () => { box.remove(); resolve(true); };
    box.querySelector(".no").onclick = () => { box.remove(); resolve(false); };
    node._deny = () => { box.remove(); resolve(false); };
  });
}
Object.assign(TOOL_INFO, {
  edit_file: { label: "Edit files", sig: "edit_file(path, find, replace)", desc: "changes part of an existing text file: replaces the exact text `find` (copy it from read_file, including spaces) with `replace`. Use it instead of write_file for small changes to big files. The user sees a diff and approves it." },
  run_command: { label: "Run commands", sig: "run_command(command)", desc: "runs one Windows command in the workspace folder (cmd.exe), for example `python test.py`, `git status`, `npm test`, and returns its output. The user approves every command before it runs. Use it to run tests and tools, never to delete things the user did not ask to delete." },
});
FILE_TOOLS.push("edit_file", "run_command");
Object.assign(STEP_LABEL, { edit_file: ["Waiting for your OK", "Edited"], run_command: ["Waiting for your OK", "Ran"] });
const baseRunToolAI = runTool;
runTool = async function (node, m, call, ws) {
  const a = call.args || {}, agent = node._agent;
  if (call.name === "edit_file" && agent.tools.includes("edit_file")) {
    if (!ws) return "Error: no workspace folder is set.";
    const path = String(a.path || ""), find = String(a.find ?? ""), rep = String(a.replace ?? "");
    const r = await api().ws_read_full(ws, path); if (!r.ok) return "Error: " + r.error;
    const n = find ? r.text.split(find).length - 1 : 0;
    if (!n) return "Error: the text to find was not found in the file. Read the file again and copy the exact lines, including spaces.";
    if (n > 1) return `Error: that text appears ${n} times. Include more surrounding lines so it matches only once.`;
    const next = r.text.replace(find, rep);
    const ok = await approveWrite(node, m, path, next, true);
    if (!ok) return "The user denied this edit. Do not try it again; explain or ask instead.";
    const w = await api().ws_write(ws, path, next);
    return w.ok ? `Edited ${path}.` : "Error: " + w.error;
  }
  if (call.name === "run_command" && agent.tools.includes("run_command")) {
    if (!ws) return "Error: no workspace folder is set, so commands are off.";
    const command = String(a.command || "").trim(); if (!command) return "Error: run_command needs a command.";
    const ok = await approveCommand(node, command);
    if (!ok) return "The user chose not to run that command. Do not run it again; explain or ask instead.";
    const r = await api().run_command(ws, command, 120);
    return `exit code ${r.code}${r.timed_out ? " (stopped at the time limit)" : ""} after ${r.seconds || "?"}s\n${clip(r.output || "", 5000)}`;
  }
  return baseRunToolAI(node, m, call, ws);
};
// the Coder gets precise edits and commands; a new Terminal agent; the File Helper can edit too
(function () {
  const coder = BUILTIN_AGENTS.find((x) => x.id === "coder");
  if (coder) { ["edit_file", "run_command"].forEach((t) => coder.tools.includes(t) || coder.tools.push(t)); coder.steps = Math.max(coder.steps || 10, 16);
    coder.instructions += " For changes to existing files prefer edit_file (small exact replacements) over rewriting the whole file. After changing code, run the tests or the program with run_command when that makes sense, read the output and fix what fails."; }
  const fh = BUILTIN_AGENTS.find((x) => x.id === "files"); if (fh && !fh.tools.includes("edit_file")) fh.tools.push("edit_file");
  if (!BUILTIN_AGENTS.some((x) => x.id === "terminal")) BUILTIN_AGENTS.push({ id: "terminal", name: "Terminal", color: "#94a3b8", builtin: true,
    tools: ["run_command", "list_files", "read_file", "file_info", "edit_file"], mode: "high", steps: 14,
    about: "Runs commands in a folder you pick (git, npm, python, build tools) and reads the results. You approve every command.",
    instructions: "You help with command-line work on Windows (cmd.exe) inside the user's workspace folder. Plan, then run one command at a time with run_command, read the output, and continue. Explain briefly what each command does before you run it. Never run commands that delete or overwrite things the user did not ask for, never install software unless asked, and stop to ask when unsure." });
})();

// =========================================================== 5. scheduled tasks
const SCHED = () => (state.settings.schedules = state.settings.schedules || []);
function nextDue(t, now) {
  const [h, mi] = String(t.time || "09:00").split(":").map(Number), d = new Date(now); d.setHours(h || 0, mi || 0, 0, 0);
  if (t.every === "weekly") { const want = +(t.day ?? 1); while (d.getDay() !== want) d.setDate(d.getDate() + 1); }
  return d.getTime();
}
async function runSchedule(t) {
  if (generating) return false;
  let c = state.chats.find((x) => x.id === t.chatId);
  if (!c) { c = { id: Date.now().toString(36), title: "Scheduled: " + t.name, messages: [] }; state.chats.unshift(c); t.chatId = c.id; }
  if (t.agent && agentById(t.agent)) c.agent = { id: t.agent, ws: t.ws || "" }; else delete c.agent;
  state.current = c.id; closePanels(); renderAll();
  $("input").value = t.prompt; autosize();
  t.last = Date.now(); save();
  toast("Running scheduled task: " + t.name);
  await send();
  return true;
}
setInterval(async () => {
  if (generating || document.getElementById("auth") && !document.getElementById("auth").hidden) return;
  const now = Date.now();
  for (const t of SCHED()) {
    if (t.paused) continue;
    const due = nextDue(t, now), dueToday = due <= now, lastRun = t.last || 0;
    const sameSlot = t.every === "weekly" ? now - lastRun < 6 * 864e5 : new Date(lastRun).toDateString() === new Date(now).toDateString();
    if (dueToday && !sameSlot && now - due < 6 * 3600e3) { await runSchedule(t); break; }
  }
}, 30000);

// =========================================================== settings: Memory and Scheduled tasks
function paintMemory() {
  const el = $("mem-list"); if (!el) return;
  const m = MEM();
  el.innerHTML = m.length ? m.slice().reverse().map((x) => `<div class="mem-i"><span>${esc(x.text)}</span><button class="fc-ico mem-del" data-id="${x.id}" title="Forget this">${svgI('<path d="M6 6l12 12M18 6 6 18"/>', 14)}</button></div>`).join("")
    : '<p class="dim small" style="margin:0">Nothing yet. Say "remember that …" in any chat, or let Orlune learn from what you tell it.</p>';
  el.querySelectorAll(".mem-del").forEach((b) => (b.onclick = () => { state.settings.memory = MEM().filter((x) => x.id !== b.dataset.id); save(); paintMemory(); }));
}
(function () {
  const card = settingsGroup("Memory", "Memories are stored only on this PC and added to every chat. Say \"forget …\" in a chat to remove one.");
  card.innerHTML = `<label class="row"><input id="set-mem" type="checkbox"><span>Use memory in chats<small>Orlune keeps short facts about you and uses them in every chat.</small></span></label>
    <label class="row"><input id="set-mem-auto" type="checkbox"><span>Learn from what I say<small>When you mention something lasting about yourself, Orlune remembers it and tells you.</small></span></label>
    <div><div id="mem-list" class="mem-list"></div><div class="mem-add"><input id="mem-new" class="upd-src" placeholder="Add a memory, e.g. I code Roblox games in Luau" spellcheck="false"><button class="btn" id="mem-add-btn">Add</button></div></div>`;
  $("set-mem").onchange = (e) => { state.settings.memoryOn = e.target.checked; save(); };
  $("set-mem-auto").onchange = (e) => { state.settings.memoryAuto = e.target.checked; save(); };
  const add = () => { if (addMemory($("mem-new").value)) $("mem-new").value = ""; };
  $("mem-add-btn").onclick = add; $("mem-new").onkeydown = (e) => { if (e.key === "Enter") add(); };

  const sc = settingsGroup("Scheduled tasks", "Tasks run while Orlune is open. Each one has its own chat, so you can read every result.");
  sc.innerHTML = `<div id="sched-list" class="mem-list"></div>
    <div class="sched-form"><input id="sch-name" class="upd-src" placeholder="Name, e.g. Morning notes" spellcheck="false">
      <textarea id="sch-prompt" class="upd-src" rows="2" placeholder="What to ask, e.g. Summarise what changed in my notes folder today"></textarea>
      <div class="sch-row"><select id="sch-every"><option value="daily">Every day</option><option value="weekly">Every week</option></select>
        <select id="sch-day" hidden>${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => `<option value="${i}">${d}</option>`).join("")}</select>
        <input id="sch-time" type="time" value="09:00"><select id="sch-agent"><option value="">Normal chat</option></select>
        <button class="btn" id="sch-add">Add task</button></div></div>`;
  $("sch-every").onchange = (e) => ($("sch-day").hidden = e.target.value !== "weekly");
  $("sch-add").onclick = async () => {
    const name = $("sch-name").value.trim(), prompt = $("sch-prompt").value.trim();
    if (!name || !prompt) return toast("Give the task a name and something to ask");
    const t = { id: Date.now().toString(36), name, prompt, every: $("sch-every").value, day: +$("sch-day").value, time: $("sch-time").value || "09:00", agent: $("sch-agent").value, last: Date.now() };
    const ag = t.agent && agentById(t.agent);
    if (ag && ag.tools.some((x) => FILE_TOOLS.includes(x))) { const p = await wsPick(); if (p) t.ws = p; }
    SCHED().push(t); save(); paintSched(); $("sch-name").value = ""; $("sch-prompt").value = ""; toast("Scheduled: " + name);
  };
  const baseApplyAIX = applySettings;
  applySettings = function () {
    baseApplyAIX();
    $("set-mem").checked = state.settings.memoryOn !== false; $("set-mem-auto").checked = state.settings.memoryAuto !== false;
    paintMemory(); paintSched();
    const sel = $("sch-agent"); if (sel && sel.options.length < 2) allAgents().forEach((a) => sel.add(new Option(a.name, a.id)));
  };
})();
function paintSched() {
  const el = $("sched-list"); if (!el) return;
  const L = SCHED(), days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  el.innerHTML = L.length ? L.map((t) => `<div class="mem-i"><span><b>${esc(t.name)}</b> <span class="dim small">${t.every === "weekly" ? days[t.day] + " " : "daily "}${esc(t.time)}${t.agent ? " · " + esc((agentById(t.agent) || {}).name || "") : ""}${t.paused ? " · paused" : ""}</span></span>
      <span class="sch-acts"><button class="btn" data-a="run" data-id="${t.id}">Run now</button><button class="btn" data-a="pause" data-id="${t.id}">${t.paused ? "Resume" : "Pause"}</button><button class="fc-ico" data-a="del" data-id="${t.id}" title="Delete">${svgI('<path d="M6 6l12 12M18 6 6 18"/>', 14)}</button></span></div>`).join("")
    : '<p class="dim small" style="margin:0">No tasks yet.</p>';
  el.querySelectorAll("button[data-a]").forEach((b) => (b.onclick = async () => {
    const t = SCHED().find((x) => x.id === b.dataset.id); if (!t) return;
    if (b.dataset.a === "del") state.settings.schedules = SCHED().filter((x) => x !== t);
    else if (b.dataset.a === "pause") t.paused = !t.paused;
    else if (b.dataset.a === "run") { save(); return runSchedule(t); }
    save(); paintSched();
  }));
}

// palette entries
const basePaletteActionsAI = paletteActions;
paletteActions = function () {
  const A = basePaletteActionsAI(), act = (label, hint, fn) => A.push({ label, hint, run: fn, kind: "action" });
  act("Ask another model the same question", "", askAnotherModel);
  act(state.settings.check ? "Turn double-check off" : "Turn double-check on", "", () => $("check-toggle").click());
  act("Open Memory", "Settings", () => { openPanel("settings"); setTimeout(() => $("mem-list")?.scrollIntoView({ block: "center" }), 200); });
  act("Open Scheduled tasks", "Settings", () => { openPanel("settings"); setTimeout(() => $("sched-list")?.scrollIntoView({ block: "center" }), 200); });
  return A;
};
