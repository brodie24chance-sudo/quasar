"use strict";
// Voice: talk to Orlune with the mic button (whisper.cpp, offline) and hear replies in a natural voice (Piper, offline).
// Both are optional downloads from Settings > Voice. Without Piper, "read aloud" keeps using the Windows voice.

if (!api().voice_status) { // preview mock
  let rec = false;
  Object.assign(api(), {
    voice_status: async () => ({ listen: false, speak: false, installing: {}, recording: rec, level: rec ? Math.random() : 0, sizes: { listen: 157119893, speak: 85683415 } }),
    voice_install: async () => ({ ok: true }), voice_record_start: async () => ((rec = true), { ok: true }),
    voice_record_stop: async () => ((rec = false), { ok: true, text: "this is what you said" }),
    voice_speak: async () => ({ ok: false, error: "No voice in the preview" }), voice_stop: async () => true,
    voice_inputs: async () => ({ ok: true, devices: [{ id: 0, name: "Microphone (Voicemod)" }, { id: 1, name: "Microphone (fifine SC3)" }, { id: 2, name: "Headset (2- MOMENTUM 4)" }] }),
    voice_mic_test: async () => { await new Promise((r) => setTimeout(r, 2600)); return { ok: true, results: [{ id: 1, name: "Microphone (fifine SC3)", peak: 0.64 }, { id: 2, name: "Headset (2- MOMENTUM 4)", peak: 0.02 }, { id: 0, name: "Microphone (Voicemod)", peak: 0 }] }; },
  });
}

const VOICE = { listen: false, speak: false, recording: false, busy: false, speaking: false, timer: 0 };
const mb = (n) => Math.round(n / 1048576) + " MB";

async function voiceRefresh() {
  let s; try { s = await api().voice_status(); } catch (e) { return; }
  VOICE.listen = s.listen; VOICE.speak = s.speak; VOICE.sizes = s.sizes;
  paintVoice(s);
  return s;
}

// ---------- mic button ----------
const micBtn = (() => {
  const b = document.createElement("button"); b.id = "mic-btn"; b.className = "pill icon"; b.title = "Talk to Orlune (Ctrl+Shift+M)";
  b.innerHTML = svgI('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', 15) + '<span class="mic-lvl"></span>';
  b.onclick = () => toggleMic();
  ($("screen-btn") || $("files-btn") || $("attach-btn")).after(b);
  return b;
})();

async function toggleMic() {
  if (VOICE.busy) return;
  if (!VOICE.recording) {
    if (!VOICE.listen) {
      await voiceRefresh();
      if (!VOICE.listen) { openPanel("settings"); setTimeout(() => $("voice-card")?.scrollIntoView({ block: "center" }), 200); return toast("Install voice input first (one download, about " + mb(VOICE.sizes?.listen || 157e6) + ")"); }
    }
    if (generating) return toast("Wait for the reply to finish first");
    stopSpeaking(); VOICE.peak = 0;
    const r = await api().voice_record_start(state.settings.voiceDevice || "");
    if (!r.ok) return toast(r.error || "Could not open the microphone");
    VOICE.recording = true; micBtn.classList.add("rec"); micBtn.title = "Stop and turn it into text (Ctrl+Shift+M, Esc cancels)";
    showLive(true);
    VOICE.timer = setInterval(async () => {
      const s = await api().voice_status().catch(() => null); if (!s) return;
      const target = Math.min(1, s.level * 2.2);
      VOICE.lvl = VOICE.lvl == null ? target : VOICE.lvl + (target - VOICE.lvl) * (target > VOICE.lvl ? 0.6 : 0.25);
      micBtn.style.setProperty("--lvl", (0.15 + 0.85 * VOICE.lvl).toFixed(2));
      if (VOICE.orb) VOICE.orb._orb.gain = 0.72 + 0.4 * VOICE.lvl;
      VOICE.hist.push(VOICE.lvl); if (VOICE.hist.length > 40) VOICE.hist.shift(); drawWave();
      VOICE.peak = Math.max(VOICE.peak || 0, VOICE.lvl || 0);
      const t = Math.floor((Date.now() - VOICE.t0) / 1000), tm = $("voice-time"); if (tm) tm.textContent = Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
    }, 90);
    return;
  }
  await finishMic(true);
}
// a waveform made of the orbs' rainbow dots: one column per 90 ms, newest on the right
const WAVE_RAIN = [[191, 219, 254], [147, 197, 253], [96, 165, 250], [74, 163, 255], [59, 130, 246], [47, 107, 255], [37, 99, 235]];
function drawWave() {
  const cv = $("voice-wave"); if (!cv) return;
  const W = 96, H = 20, dpr = Math.min(2, window.devicePixelRatio || 1), ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  const n = 24, step = W / n, h = VOICE.hist.slice(-n);
  while (h.length < n) h.unshift(0);
  h.forEach((v, i) => {
    const x = i * step + step / 2, dots = 1 + Math.round(v * 4), age = (i + 1) / n;
    const [r, g, b] = WAVE_RAIN[Math.floor((i / n) * WAVE_RAIN.length)];
    ctx.fillStyle = `rgba(${r},${g},${b},${0.25 + 0.75 * age})`;
    for (let k = -dots + 1; k < dots; k++) { ctx.beginPath(); ctx.arc(x, H / 2 + k * 2.6, k ? 0.95 : 1.15, 0, Math.PI * 2); ctx.fill(); }
  });
}
// the "listening" strip: the orb pulses with your voice, the dot waveform scrolls beside it
function showLive(on, label) {
  let el = $("voice-live");
  micBtn.parentElement.classList.toggle("voice-on", !!on);
  if (!on) { el && el.remove(); VOICE.orb = null; VOICE.lvl = null; return; }
  if (!el) {
    el = document.createElement("div"); el.id = "voice-live";
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    el.innerHTML = `<span class="vl-orb"></span><canvas id="voice-wave" width="${96 * dpr}" height="${20 * dpr}" style="width:96px;height:20px"></canvas><span id="voice-time" class="vl-time">0:00</span><span class="vl-hint">Ctrl+Shift+M to finish · Esc to cancel</span>`;
    micBtn.after(el); VOICE.t0 = Date.now(); VOICE.hist = []; drawWave();
    if (typeof Orbs !== "undefined" && Orbs) { VOICE.orb = Orbs.make("listening", 20); VOICE.orb._orb.gain = 0.72; el.querySelector(".vl-orb").appendChild(VOICE.orb); }
  }
  if (label) { el.querySelector("#voice-wave")?.remove(); el.querySelector(".vl-time").textContent = label; el.querySelector(".vl-hint").textContent = ""; el.classList.add("working"); if (VOICE.orb) { VOICE.orb._orb.gain = null; VOICE.orb._orb.state = "working"; } }
}
async function finishMic(transcribe) {
  clearInterval(VOICE.timer); VOICE.recording = false;
  if (transcribe) showLive(true, "Turning it into text"); else showLive(false);
  micBtn.classList.remove("rec"); micBtn.style.removeProperty("--lvl"); micBtn.title = "Talk to Orlune (Ctrl+Shift+M)";
  if (!transcribe) { await api().voice_record_stop(false); return toast("Cancelled"); }
  VOICE.busy = true; micBtn.classList.add("busy");
  try {
    const r = await api().voice_record_stop(true);
    if (!r.ok) return toast(r.error || "Could not understand that");
    const text = (r.text || "").trim();
    if (!text || /^\(?(silence|blank_audio|music)\)?$/i.test(text.replace(/[\[\]]/g, ""))) {
      if ((VOICE.peak || 0) < 0.03) { toast("No sound reached Orlune from " + (state.settings.voiceDevice || "your default microphone") + ". Pick the right microphone in Settings > Voice."); setTimeout(() => { openPanel("settings"); setTimeout(() => $("voice-card")?.scrollIntoView({ block: "center" }), 250); }, 900); return; }
      return toast("I didn't catch that. Try again a little closer to the microphone.");
    }
    const i = $("input");
    const pre = i.value.trim() ? i.value.replace(/\s*$/, " ") : ""; if (typeof orlStream === "function") await orlStream(i, pre, text);
    i.value = pre + text; autosize(); i.focus(); i.setSelectionRange(i.value.length, i.value.length);
    if (state.settings.voiceSend && !generating) send();
  } finally { VOICE.busy = false; micBtn.classList.remove("busy"); showLive(false); }
}
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey && !e.altKey && e.shiftKey && (e.key === "m" || e.key === "M")) { e.preventDefault(); e.stopImmediatePropagation(); toggleMic(); }
  else if (e.key === "Escape" && VOICE.recording) { e.preventDefault(); finishMic(false); }
}, true); // capture: runs before Ctrl+M (Models) so Ctrl+Shift+M never also opens Models

// ---------- natural read aloud ----------
function plainForSpeech(md) {
  return String(md || "").replace(/```[\s\S]*?```/g, " (code block) ").replace(/\$\$[\s\S]*?\$\$|\$[^$\n]+\$/g, " formula ")
    .replace(/<\/?[a-z][^>]*>/gi, " ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_#>`|~]/g, "").replace(/\s+/g, " ").trim();
}
function stopSpeaking() {
  if (VOICE.speaking) { api().voice_stop(); VOICE.speaking = false; clearTimeout(VOICE.speakEnd); }
  window.speechSynthesis && window.speechSynthesis.cancel();
}
const baseSpeakText = speakText;
speakText = async function (md) {
  if (!VOICE.speak) return baseSpeakText(md);
  if (VOICE.speaking) return stopSpeaking();
  const plain = plainForSpeech(md); if (!plain) return;
  VOICE.speaking = true; toast("Reading aloud… press again to stop");
  const r = await api().voice_speak(plain.slice(0, 4000));
  if (!r.ok) { VOICE.speaking = false; toast(r.error || "Could not read it"); return baseSpeakText(md); }
  clearTimeout(VOICE.speakEnd); VOICE.speakEnd = setTimeout(() => (VOICE.speaking = false), r.seconds * 1000 + 300);
};
// speak each reply when it finishes, if turned on
const baseSetGenVoice = setGenerating;
setGenerating = function (g) {
  const was = generating; baseSetGenVoice(g);
  if (was && !g && state.settings.voiceAuto) {
    const c = cur(), m = c && c.messages.at(-1);
    if (m && m.role === "assistant" && !m.kind && (m.content || "").trim()) setTimeout(() => speakText(m.content), 150);
  }
};
window.addEventListener("beforeunload", () => { if (VOICE.recording) api().voice_record_stop(false); stopSpeaking(); });

// ---------- settings: Voice ----------
function paintVoice(s) {
  const el = $("voice-parts"); if (!el) return;
  const row = (kind, title, note) => {
    const ready = s[kind], inst = s.installing[kind];
    let right;
    if (ready) right = '<span class="mcp-st ready">Installed</span>';
    else if (inst && inst.active) right = `<span class="dim small">${Math.floor((inst.done / Math.max(1, inst.total)) * 100)}% of ${mb(inst.total)}</span>`;
    else if (inst && !inst.error && inst.done >= inst.total) right = '<span class="dim small">Unpacking…</span>';
    else right = `<button class="btn" data-k="${kind}">${inst && inst.error ? "Try again" : "Install"} (${mb(s.sizes[kind])})</button>`;
    return `<div class="mem-i"><span><b>${title}</b><span class="dim small" style="display:block">${note}</span>${inst && inst.error ? `<span class="mcp-err">${esc(inst.error)}</span>` : ""}</span><span class="sch-acts">${right}</span></div>`;
  };
  el.innerHTML = row("listen", "Voice input", "Talk instead of typing. Uses whisper.cpp, runs on this PC.") +
    row("speak", "Natural voice", "A clear, human-sounding voice for read aloud. Uses Piper, runs on this PC.");
  el.querySelectorAll("button[data-k]").forEach((b) => (b.onclick = async () => { b.disabled = true; b.textContent = "Starting…"; await api().voice_install(b.dataset.k); voiceRefresh(); }));
  const busy = Object.entries(s.installing).some(([k, x]) => !s[k] && (x.active || (!x.error && x.done >= x.total)));
  clearTimeout(VOICE.poll); if (busy) VOICE.poll = setTimeout(voiceRefresh, 800);
}
(function () {
  const card = settingsGroup("Voice", "Both parts are optional downloads from GitHub and Hugging Face, checked before use. After that, everything you say and hear stays on this PC.");
  card.id = "voice-card";
  card.innerHTML = `<div id="voice-parts" class="mem-list"></div>
    <div class="mem-i" id="voice-mic"><span><b>Microphone</b><span class="dim small" style="display:block">Windows' default microphone can be a virtual one (Voicemod, Elgato) that hears nothing. Pick the one you really talk into.</span><span id="voice-mic-msg" class="dim small" style="display:block;margin-top:4px"></span></span><span class="sch-acts"><select id="set-voice-dev" class="upd-src" style="max-width:230px"></select><button class="btn" id="voice-find" type="button">Find my microphone</button></span></div>
    <label class="row"><input id="set-voice-send" type="checkbox"><span>Send right after I speak<small>Skip checking the text. Press Esc while listening to cancel.</small></span></label>
    <label class="row"><input id="set-voice-auto" type="checkbox"><span>Read every reply aloud<small>Uses the natural voice when it's installed, otherwise the Windows voice.</small></span></label>`;
  $("set-voice-send").checked = !!state.settings.voiceSend; $("set-voice-auto").checked = !!state.settings.voiceAuto;
  $("set-voice-send").onchange = (e) => { state.settings.voiceSend = e.target.checked; save(); };
  $("set-voice-auto").onchange = (e) => { state.settings.voiceAuto = e.target.checked; save(); };
  setTimeout(voiceRefresh, 1200);
  const sel = $("set-voice-dev"), msg = $("voice-mic-msg");
  async function fillMics() {
    let r; try { r = await api().voice_inputs(); } catch (e) { return; }
    const list = (r && r.devices) || [];
    sel.innerHTML = `<option value="">Windows default</option>` + list.map((d) => `<option value="${esc(d.name)}">${esc(d.name)}</option>`).join("");
    sel.value = state.settings.voiceDevice && list.some((d) => d.name === state.settings.voiceDevice) ? state.settings.voiceDevice : "";
  }
  sel.onchange = () => { state.settings.voiceDevice = sel.value; save(); msg.textContent = sel.value ? "Using " + sel.value + "." : "Using the Windows default."; };
  $("voice-find").onclick = async (e) => {
    const b = e.currentTarget; if (VOICE.recording) return toast("Stop recording first");
    b.disabled = true; msg.textContent = "Speak now for a few seconds…"; b.textContent = "Listening…";
    try {
      const r = await api().voice_mic_test();
      if (!r || !r.ok) { msg.textContent = (r && r.error) || "Could not test the microphones."; return; }
      const best = r.results[0];
      if (!best || best.peak < 0.03) { msg.textContent = "None of your microphones heard anything. Check that the microphone is plugged in and that Windows allows desktop apps to use it (Settings > Privacy & security > Microphone)."; return; }
      state.settings.voiceDevice = best.name; save(); await fillMics(); sel.value = best.name;
      msg.textContent = `Found it: ${best.name}. Orlune will use it.`; toast("Microphone set to " + best.name);
    } finally { b.disabled = false; b.textContent = "Find my microphone"; }
  };
  fillMics();
})();
const basePaletteActionsVoice = paletteActions;
paletteActions = function () {
  const A = basePaletteActionsVoice(), act = (label, hint, fn) => A.push({ label, hint, run: fn, kind: "action" });
  act("Talk to Orlune", "Ctrl+Shift+M", () => toggleMic());
  act(state.settings.voiceAuto ? "Stop reading replies aloud" : "Read every reply aloud", "", () => { state.settings.voiceAuto = !state.settings.voiceAuto; save(); const c = $("set-voice-auto"); if (c) c.checked = state.settings.voiceAuto; toast(state.settings.voiceAuto ? "Replies will be read aloud" : "Replies won't be read aloud"); });
  act("Stop reading aloud", "", () => stopSpeaking());
  return A;
};
