"use strict";
// Canvas: open any code block in a side editor next to the chat. Edit it yourself, copy it, save it as a file, or tell Orlune
// what to change and the new version drops into the canvas (the earlier versions are kept so you can step back).

const CV = { open: false, lang: "", hist: [], await: false, awaitFrom: 0 };
const CV_EXT = { javascript: "js", js: "js", typescript: "ts", ts: "ts", python: "py", py: "py", html: "html", css: "css", json: "json", lua: "lua", luau: "luau", rust: "rs", go: "go", java: "java", c: "c", cpp: "cpp", csharp: "cs", cs: "cs", bash: "sh", sh: "sh", powershell: "ps1", sql: "sql", yaml: "yml", md: "md", markdown: "md" };

(function build() {
  const p = document.createElement("aside"); p.id = "canvas"; p.hidden = true; p.setAttribute("aria-label", "Canvas");
  p.innerHTML = `<div class="cv-h"><b>Canvas</b><span class="cv-lang" id="cv-lang"></span><span class="cv-sp"></span>
      <button type="button" id="cv-undo" title="Go back one version" disabled>Undo</button><button type="button" id="cv-copy">Copy</button><button type="button" id="cv-save">Save as…</button><button type="button" id="cv-x" aria-label="Close">${fxSvg("close", 13)}</button></div>
    <textarea id="cv-ed" spellcheck="false" aria-label="Canvas text"></textarea>
    <div class="cv-meta"><span id="cv-count"></span><span id="cv-ver"></span></div>
    <div class="cv-ask"><input id="cv-q" placeholder="Ask Orlune to change this…" spellcheck="false" autocomplete="off"><button type="button" id="cv-go" class="go">Change</button></div>`;
  $("main").appendChild(p);
  $("cv-x").onclick = () => cvClose();
  $("cv-copy").onclick = async () => { try { await navigator.clipboard.writeText($("cv-ed").value); toast("Copied"); } catch (e) { $("cv-ed").select(); document.execCommand("copy"); toast("Copied"); } };
  $("cv-save").onclick = async () => {
    const ext = CV_EXT[(CV.lang || "").toLowerCase()] || "txt", t = $("cv-ed").value;
    try { const b64 = btoa(unescape(encodeURIComponent(t))); const r = await api().save_blob("canvas." + ext, b64); if (r && r.ok) toast("Saved"); } catch (e) { toast("Could not save the file"); }
  };
  $("cv-undo").onclick = () => { const prev = CV.hist.pop(); if (prev === undefined) return; $("cv-ed").value = prev; cvMeta(); };
  $("cv-ed").addEventListener("input", cvMeta);
  $("cv-ed").addEventListener("keydown", (e) => { if (e.key === "Tab") { e.preventDefault(); const t = e.target, s = t.selectionStart; t.setRangeText("  ", s, t.selectionEnd, "end"); cvMeta(); } if (e.key === "Escape") cvClose(); });
  $("cv-go").onclick = cvAsk; $("cv-q").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); cvAsk(); } });
})();
function cvMeta() { const t = $("cv-ed").value; $("cv-count").textContent = `${t.split("\n").length} lines · ${t.length.toLocaleString("en-US")} characters`; $("cv-ver").textContent = CV.hist.length ? `version ${CV.hist.length + 1}` : ""; $("cv-undo").disabled = !CV.hist.length; }
function cvOpen(code, lang) {
  CV.lang = lang || ""; CV.hist = []; $("cv-ed").value = code || ""; $("cv-lang").textContent = lang || "text"; cvMeta();
  $("canvas").hidden = false; document.body.classList.add("cv-on"); CV.open = true; requestAnimationFrame(() => $("canvas").classList.add("in")); setTimeout(() => $("cv-ed").focus(), 150);
}
function cvClose() { $("canvas").classList.remove("in"); document.body.classList.remove("cv-on"); CV.open = false; setTimeout(() => { if (!CV.open) $("canvas").hidden = true; }, 220); }
function cvAsk() {
  const q = $("cv-q").value.trim(); if (!q) return; if (generating) return toast("Wait for the reply to finish first");
  const code = $("cv-ed").value, lang = CV.lang || "";
  $("input").value = `Here is the current content of my canvas:\n\n\`\`\`${lang}\n${code}\n\`\`\`\n\nChange it like this: ${q}\n\nReply with the complete updated version in one fenced code block, and then one short sentence about what you changed.`;
  autosize(); CV.await = true; CV.awaitFrom = (cur() ? cur().messages.length : 0); $("cv-q").value = ""; $("cv-go").disabled = true; $("cv-go").textContent = "Working…"; send();
}
// when the reply arrives, its first code block becomes the new version
setInterval(() => {
  if (!CV.await || generating) return;
  const c = cur(), last = c && c.messages[c.messages.length - 1]; if (!c || c.messages.length <= CV.awaitFrom || !last || last.role !== "assistant") return;
  CV.await = false; $("cv-go").disabled = false; $("cv-go").textContent = "Change";
  const m = /```[\w+-]*\n([\s\S]*?)```/.exec(last.content || "");
  if (!m) return toast("The reply had no code block, so the canvas stayed as it was");
  CV.hist.push($("cv-ed").value); $("cv-ed").value = m[1].replace(/\n$/, ""); cvMeta(); $("cv-ed").classList.remove("cv-new"); void $("cv-ed").offsetWidth; $("cv-ed").classList.add("cv-new"); toast("Canvas updated. Undo steps back.");
}, 700);
// an "Open in canvas" button on every code block
function cvDecorate() {
  document.querySelectorAll("#messages .codeblock .codehead").forEach((h) => {
    if (h.querySelector(".cv-open")) return; const b = document.createElement("button"); b.type = "button"; b.className = "cv-open"; b.textContent = "Open in canvas"; b.title = "Edit this next to the chat";
    b.onclick = (e) => { e.stopPropagation(); const cb = h.closest(".codeblock"); cvOpen(cb.querySelector("code").innerText, (h.querySelector("span") || {}).textContent || ""); };
    const copy = h.querySelector(".copy"); copy ? copy.before(b) : h.appendChild(b);
  });
}
new MutationObserver(() => cvDecorate()).observe($("messages"), { childList: true, subtree: true });
const basePaletteActionsCV = paletteActions;
paletteActions = function () { const A = basePaletteActionsCV(); A.push({ label: "Open the canvas", hint: "", kind: "action", run: () => cvOpen("", "") }); return A; };
