"use strict";
// Updates: drag a Moku-Update-vX.Y.Z.zip onto the window, or pick it in Settings.

if (!api().update_check) { // preview mock
  let st = { phase: "idle", done: 0, total: 0 };
  Object.assign(api(), {
    update_pick: async () => ({ ok: true, path: "C:/Users/you/Downloads/Moku-Update-v1.2.0.zip", version: "1.2.0", current: "1.1.0", notes: ["Example note one.", "Example note two."], size: 1.1e8, newer: true, same: false, frozen: true }),
    update_check: async (p) => api().update_pick(),
    update_install: async () => { st = { phase: "verify", done: 0, total: 1.1e8 }; setTimeout(() => (st.phase = "unpack"), 500); const i = setInterval(() => { st.done += 1.4e7; if (st.done >= st.total) { st.done = st.total; st.phase = "ready"; clearInterval(i); } }, 200); return { ok: true }; },
    update_progress: async () => ({ ...st }), update_apply: async () => ({ ok: true }),
    update_repo: async () => "",
    update_remote_check: async (repo) => repo ? ({ ok: true, version: "9.9.9", current: "1.5.0", newer: true, same: false, size: 1.2e8, notes: ["Example online update."], remote: true }) : ({ ok: false, setup: true, error: "No update source is set. Put your GitHub repo (owner/name) in Settings > Updates." }),
    update_remote_install: async () => api().update_install(""),
  });
}

const U = { info: null };
function upModal(html) {
  let m = $("upd");
  if (!m) { m = document.createElement("div"); m.id = "upd"; document.body.appendChild(m); }
  m.innerHTML = `<div class="upd-card"><img src="icon.png" alt="">${html}</div>`; m.hidden = false; return m;
}
function upClose() { if (U.locked) return; const m = $("upd"); if (m) m.hidden = true; }

async function onUpdateFile(path) {
  if (generating) return toast("Wait for the reply to finish, then drop the update again");
  const r = path ? await api().update_check(path) : await api().update_pick();
  if (!r.ok) { if (r.error) { Mascot.emote("confused", 16); upModal(`<h2>Not an update</h2><p class="sub">${esc(r.error)}</p><div class="acts"><button class="btn go" id="up-ok">OK</button></div>`); $("up-ok").onclick = upClose; } return; }
  U.info = r;
  const notes = (r.notes || []).map((n) => `<li>${esc(n)}</li>`).join("");
  const warn = r.newer ? "" : r.same ? `<p class="sub">You already have v${esc(r.version)}. Installing it again repairs the app.</p>` : `<p class="msg-err">This is older than your version (v${esc(r.current)}). Installing it goes back to v${esc(r.version)}.</p>`;
  upModal(`<h2>Orlune v${esc(r.version)}</h2><p class="sub">You have v${esc(r.current)}${r.size ? " · " + gb(r.size) : ""}</p>${notes ? `<ul class="upd-notes">${notes}</ul>` : ""}${warn}
    <p class="sub small">Your account, chats, training and models stay exactly as they are. Orlune restarts once to finish.</p>
    <div class="acts"><span class="spacer"></span><button class="btn" id="up-no">Not now</button><button class="btn go" id="up-go">${r.newer ? "Update" : "Install anyway"}</button></div>`);
  $("up-no").onclick = upClose; $("up-go").onclick = () => installUpdate(r.path);
  Mascot.emote("happy", 8);
}
window.onUpdateFile = onUpdateFile;

async function installUpdate(path, remote) {
  if (abortCtl) abortCtl.abort();
  upModal(`<h2 id="up-t">Checking the update</h2><div class="upd-pct" id="up-pct">0%</div><div class="dl-bar"><i id="up-bar"></i></div><p class="sub small" id="up-f"></p>`);
  Mascot.set("work");
  const started = remote ? await api().update_remote_install() : await api().update_install(path);
  if (!started.ok) { Mascot.set("idle"); upModal(`<h2>Update not started</h2><p class="sub">Another update is already running.</p><div class="acts"><span class="spacer"></span><button class="btn go" id="up-ok">OK</button></div>`); $("up-ok").onclick = upClose; return; }
  for (;;) {
    const s = await api().update_progress(), pct = s.total ? Math.floor((s.done / s.total) * 100) : 0;
    if (s.phase === "error") { Mascot.set("idle"); Mascot.emote("hurt", 18); upModal(`<h2>Update failed</h2><p class="msg-err">${esc(s.error)}</p><p class="sub small">Nothing was changed. Orlune is still on v${esc(U.info.current)}.</p><div class="acts"><span class="spacer"></span><button class="btn go" id="up-ok">OK</button></div>`); $("up-ok").onclick = upClose; return; }
    $("up-t").textContent = s.phase === "download" ? "Downloading the update" : s.phase === "unpack" ? "Installing" : s.phase === "ready" ? "Restarting Orlune" : "Checking the update";
    $("up-pct").textContent = pct + "%"; $("up-bar").style.width = pct + "%"; $("up-f").textContent = s.phase === "download" ? gb(s.done) + " / " + gb(s.total) : (s.file || "");
    if (s.phase === "ready") break;
    await sleep(200);
  }
  $("up-f").textContent = "Orlune will close and open again in a few seconds.";
  Mascot.set("idle"); Mascot.happy();
  await sleep(900);
  const a = await api().update_apply();
  if (!a.ok) { upModal(`<h2>Update not applied</h2><p class="msg-err">${esc(a.error || "")}</p><div class="acts"><span class="spacer"></span><button class="btn go" id="up-ok">OK</button></div>`); $("up-ok").onclick = upClose; }
}

// Settings: version + install button
(function () {
  const sec = document.createElement("div"); sec.className = "sec"; sec.id = "upd-sec";
  sec.innerHTML = `<div class="sec-h">Updates</div><div class="kv"><span>Version</span><b id="upd-ver">-</b></div>
    <p class="sub small" style="margin:6px 0 10px">Got an update zip? Drag it onto this window, or pick it here.</p><button class="btn" id="upd-pick">Install update file…</button>`;
  $("p-settings").insertBefore(sec, $("delete-all"));
  $("upd-pick").onclick = () => onUpdateFile(null);
})();
let stNow = null, stReady = false;
function whatsNew(ver, notes, title) {
  const li = (notes || []).map((n) => `<li>${esc(n)}</li>`).join("");
  upModal(`<h2>${esc(title || "Updated to")} v${esc(ver)}</h2><p class="sub">Here's what's new:</p>${li ? `<ul class="upd-notes">${li}</ul>` : ""}<div class="acts"><span class="spacer"></span><button class="btn go" id="up-ok">Nice</button></div>`);
  $("up-ok").onclick = upClose; setTimeout(() => { try { Mascot.happy(); } catch (e) {} }, 600);
}
// shows once per version: after an in-app update, or after the installer put a newer version on top
function tryWhatsNew() {
  if (!stNow || !stReady) return;
  const s = stNow; stNow = null;
  const seen = state.settings.seenVersion, ver = s.version;
  if (s.updated) whatsNew(s.updated, s.notes);
  else if (seen && seen !== ver) whatsNew(ver, s.notes);
  if (seen !== ver) { state.settings.seenVersion = ver; save(); }
}
const baseApplySettingsUP = applySettings;
applySettings = function () { baseApplySettingsUP(); if (!stReady) { stReady = true; tryWhatsNew(); } };
api().get_status().then((s) => {
  $("upd-ver").textContent = "v" + (s.version || "?");
  stNow = s; tryWhatsNew();
  const b = document.createElement("button"); b.className = "btn"; b.id = "upd-notes-btn"; b.textContent = "What's new in this version"; b.style.marginLeft = "8px";
  b.onclick = () => whatsNew(s.version, s.notes, "What's new in");
  $("upd-pick").after(b);
});


// ---------- online updates (GitHub Releases) ----------
const updRepo = async () => (state.settings.updrepo || "").trim() || (await api().update_repo()) || "";
async function checkOnline(manual) {
  const btn = $("upd-btn"); if (btn.classList.contains("busy")) return;
  if (manual && generating) return toast("Wait for the reply to finish, then check for updates");
  btn.classList.add("busy");
  let r; try { r = await api().update_remote_check(await updRepo()); } catch (e) { r = { ok: false, error: "The update check failed." }; }
  btn.classList.remove("busy");
  if (!r.ok) {
    if (!manual) return false;
    Mascot.emote(r.setup ? "curious" : "confused", 16);
    upModal(`<h2>${r.setup ? "Set up updates" : "Couldn't check"}</h2><p class="sub">${esc(r.error || "")}</p><div class="acts"><span class="spacer"></span>${r.setup ? '<button class="btn" id="up-set">Open Settings</button>' : ""}<button class="btn go" id="up-ok">OK</button></div>`);
    $("up-ok").onclick = upClose; if (r.setup) $("up-set").onclick = () => { upClose(); openPanel("settings"); };
    return;
  }
  U.info = r; U.online = r.newer ? r : null; btn.classList.toggle("has", !!r.newer);
  btn.title = r.newer ? "Update available: v" + r.version : "Check for updates";
  if (!r.newer) { if (manual) { toast("You're up to date (v" + r.current + ")"); Mascot.emote("happy", 8); } return false; }
  showOnline(r); return true;
}
// updating with no internet: a Moku-Update zip (with its .sha256 beside it) in Downloads, on the Desktop, on a USB stick or in
// the updates folder is found and offered; it goes through the same checks as a dropped file
async function localUpdateCheck(manual) {
  if (!api().update_find_local) return false;
  let r; try { r = await api().update_find_local(); } catch (e) { r = { ok: false }; }
  if (!r || !r.ok) { if (manual) toast("No newer update file found in Downloads, Desktop, USB drives or the updates folder."); return false; }
  onUpdateFile(r.path); return true;
}
function showOnline(r) {
  U.locked = !!r.required; // a release marked [required] cannot be put off
  const notes = (r.notes || []).map((n) => `<li>${esc(n)}</li>`).join("");
  upModal(`<h2>Orlune v${esc(r.version)} is available</h2><p class="sub">You have v${esc(r.current)}${r.size ? " · " + gb(r.size) + " to download" : ""}</p>${notes ? `<ul class="upd-notes">${notes}</ul>` : ""}
    <p class="sub small">Orlune checks the download against its checksum before installing. Your account, chats, training and models stay exactly as they are. Orlune restarts once to finish.</p>
    ${r.required ? '<p class="sub small"><b>This update is required.</b> Orlune needs it before you can keep using it.</p>' : ""}<div class="acts"><span class="spacer"></span>${r.required ? "" : '<button class="btn" id="up-no">Later</button>'}<button class="btn go" id="up-go">Update now</button></div>`);
  if ($("up-no")) $("up-no").onclick = upClose;
  $("up-go").onclick = () => { if (generating) return toast("Wait for the reply to finish first"); U.locked = false; installUpdate("", true); };
  Mascot.emote("happy", 8);
}
$("upd-btn").onclick = () => (U.online ? showOnline(U.online) : checkOnline(true));
(function () {
  const sec = $("upd-sec");
  const box = document.createElement("div");
  box.innerHTML = `<label class="row wide"><input id="set-updauto" type="checkbox"><span>Ask me to update every time Orlune opens<small>On by default: if a newer version is out, a window offers it right away. Orlune contacts GitHub only for this check; nothing about you is sent.</small></span></label>
    <label class="sub small" style="display:block;margin-top:8px">Update source (GitHub, owner/name)<input id="set-updrepo" class="upd-src" placeholder="owner/moku" spellcheck="false"></label>
    <button class="btn" id="upd-now" style="margin-top:8px">Check for updates now</button>
    <button class="btn" id="upd-local" style="margin-top:8px;margin-left:8px">Look for an update file on this PC</button>
    <p class="sub small" style="margin:8px 0 0">Offline? Put <b>Moku-Update-vX.Y.Z.zip</b> and its <b>.sha256</b> file in Downloads, on the Desktop, or on a USB stick. Orlune finds it, checks it and offers to install it.</p>`;
  sec.appendChild(box);
  $("upd-now").onclick = () => { closePanels(); checkOnline(true); };
  $("upd-local").onclick = () => { closePanels(); localUpdateCheck(true); };
  $("set-updauto").onchange = (e) => { state.settings.updauto = e.target.checked; save(); };
  $("set-updrepo").onchange = (e) => { state.settings.updrepo = e.target.value.trim(); save(); };
  const baseApplyUpd = applySettings;
  applySettings = function () { baseApplyUpd(); $("set-updauto").checked = state.settings.updauto !== false; $("set-updrepo").value = state.settings.updrepo || ""; };
  // every time Orlune opens: look for a newer version and, if there is one, ask right away (once you are signed in)
  setTimeout(async () => {
    if (state.settings.updauto === false) return;
    for (let i = 0; i < 240; i++) { const a = $("auth"); if (!a || a.hidden) break; await sleep(500); }
    const shown = await checkOnline(false);
    if (!shown) localUpdateCheck(false); // no internet, or nothing newer online: look for an update file on this PC
  }, 3500);
})();

// drag overlay text: images attach, zips update
window.addEventListener("dragenter", (e) => {
  const zip = [...(e.dataTransfer?.items || [])].some((i) => /zip/.test(i.type));
  if (zip) { $("drop").hidden = false; $("drop").querySelector("b").textContent = "Drop to update Orlune"; $("drop").querySelector("span").textContent = "Moku-Update zip"; }
  else { $("drop").querySelector("b").textContent = "Drop to attach"; $("drop").querySelector("span").textContent = "images are shown to the model"; }
});
window.addEventListener("drop", () => { $("drop").hidden = true; });
