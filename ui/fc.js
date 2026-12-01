"use strict";
// Desktop look: sidebar icons (search, collapse), the start screen with the question and two links under the composer.
(function () {
  const svg = (d) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const I = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    panel: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    arrow: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
    send: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  };

  // sidebar head: brand, search (command palette), collapse
  const s = document.createElement("button"); s.className = "fc-ico"; s.title = "Search chats and commands (Ctrl+P)"; s.innerHTML = svg(I.search);
  s.onclick = () => paletteOpen();
  $("sb-toggle").before(s);
  $("sb-toggle").innerHTML = svg(I.panel); $("sb-open").innerHTML = svg(I.panel);

  // "New chat" row with a round plus
  const nc = $("new-chat"); const k = nc.querySelector("kbd");
  nc.innerHTML = '<span class="fc-plus">' + svg('<path d="M12 6v12"/><path d="M6 12h12"/>').replace('width="16" height="16"', 'width="12" height="12"') + "</span>New chat"; if (k) nc.appendChild(k);

  // send button: an up arrow
  if ($("send") && !$("send").querySelector("svg")) $("send").innerHTML = svg(I.send);

  // under the composer on the start screen: work on a folder (left), agents (right)
  const foot = document.createElement("div"); foot.id = "fc-foot";
  foot.innerHTML = `<button id="fc-folder">${svg(I.folder)}Work on a folder</button><button id="fc-agents">Browse agents${svg(I.arrow)}</button>`;
  $("box").after(foot);
  $("fc-folder").onclick = () => pointAt("folder");
  $("fc-agents").onclick = () => openPanel("agents");

  // the start screen: no chat yet -> big question, composer centered
  const paint = () => {
    const g = document.querySelector("#messages .greet");
    document.body.classList.toggle("fc-empty", !!g);
    if (g) { const h = g.querySelector("h1"); if (h && h.dataset.fc !== "1") { h.textContent = "What are we working on?"; h.dataset.fc = "1"; } }
  };
  new MutationObserver(paint).observe($("messages"), { childList: true });
  paint();
})();

// ---------- simple loading screen: logo + name, one spinner, one line of status ----------
(function () {
  const boot = $("boot"); if (!boot) return;
  const img = boot.querySelector("img");
  const brand = document.createElement("div"); brand.className = "fc-brand";
  if (img) brand.appendChild(img);
  const name = document.createElement("span"); name.textContent = "Quasar"; brand.appendChild(name);
  boot.prepend(brand);
  const row = document.createElement("div"); row.className = "fc-load";
  row.innerHTML = '<i class="fc-ring"></i>';
  const title = $("boot-title"); row.appendChild(title);
  brand.after(row);
  $("boot-msg").classList.add("fc-msg");
})();

// ---------- Claude Code-style sparkle next to "Thinking" while the AI works ----------
(function () {
  const G = ["✢", "✳", "✶", "✻", "✽", "✻", "✶", "✳"]; let i = 0;
  setInterval(() => { const g = G[i++ % G.length]; document.querySelectorAll(".act.live .act-w").forEach((w) => (w.dataset.g = g)); }, 140);
})();
