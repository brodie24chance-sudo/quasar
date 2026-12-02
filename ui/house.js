"use strict";
// In-house modified models: Orlune's own setups of a model you already have. Same weights, but with Orlune's own
// instructions, temperature and thinking level, and its own name. They live in their own group in the Models panel and in
// the model menu. Loading one loads the base file and switches the setup on; picking any other model switches it off.

const HOUSE = [{
  id: "orlune-1", name: "Orlune-1", tag: "9B · tuned in-house", base: /Kimi-k3-Distilled/i, baseLabel: "Qwen3.5 9B Kimi k3 Distilled",
  temp: 0.6, mode: "medium",
  about: "Our own setup of Qwen3.5 9B Kimi k3 Distilled. The same model underneath, run with Orlune's instructions and settings for clear, careful answers and tidy, working code.",
  system: `You are Orlune-1, the in-house model of Orlune, a private AI app that runs entirely on the user's own PC. You run on a distilled Qwen3.5 9B model with Orlune's own tuning. Never claim to be a larger or different model, and say plainly when you are unsure.

How you work:
- Answer the question that was asked first, then add only what helps. Plain words, short paragraphs, no filler, no flattery.
- Think before you answer, but keep your reasoning short and focused. Check numbers and logic once before you reply.
- For code: write complete, runnable code in a fenced block with the language named, keep changes small, and explain the one or two things that matter. Do not invent functions, files or options you have not seen; ask when something is unclear.
- For maths: show the steps and check the result.
- If the user pastes text, files or code, work from exactly what they gave you.
- Keep the user's data private. You have no internet unless a tool was given to you.`,
}];
const houseBase = async (h) => { const r = await api().list_models(); return (r.models || []).find((m) => (!m.kind || m.kind === "chat") && h.base.test(m.name)) || null; };
const houseOn = () => HOUSE.find((h) => h.id === state.settings.houseModel) || null;

// switching the setup on and off keeps your own temperature and thinking level, and puts them back afterwards
function houseApply(h) {
  const s = state.settings;
  if (!s.houseStash) s.houseStash = { temperature: s.temperature, mode: s.mode === undefined ? null : s.mode, think: s.think };
  s.houseModel = h.id; s.temperature = h.temp; s.mode = h.mode; s.think = true; save();
  try { paintMode(); applySettings(); } catch (e) {}
  try { $("set-temp").value = s.temperature; $("temp-val").textContent = (+s.temperature).toFixed(2); } catch (e) {}
}
function houseOff(quiet) {
  const s = state.settings; if (!s.houseModel) return;
  const st = s.houseStash; delete s.houseModel; delete s.houseStash;
  if (st) { s.temperature = st.temperature; if (st.mode === null) delete s.mode; else s.mode = st.mode; s.think = st.think; }
  save(); try { paintMode(); applySettings(); } catch (e) {}
  if (!quiet) refreshHouseUi();
}
let houseLoading = false;
const baseSwitchModelHS = switchModel;
switchModel = async function (m) {
  if (!houseLoading) houseOff(true); // a different model was picked
  const r = await baseSwitchModelHS(m); refreshHouseUi(); return r;
};
async function houseLoad(h) {
  if (generating) return toast("Wait for the reply to finish first");
  const base = await houseBase(h); if (!base) return toast(`${h.name} needs ${h.baseLabel}. Download it first.`);
  const { active } = await api().list_models();
  houseLoading = true;
  try { if (active !== base.path) await switchModel(base); houseApply(h); } finally { houseLoading = false; }
  closePanels(); toast(`${h.name} is on`); refreshHouseUi(); Mascot.emote("happy", 10);
}
// the instructions go in front of the chat's own system text
const baseBuildMessagesHS = buildMessages;
buildMessages = async function (chat, text, reply) {
  const msgs = await baseBuildMessagesHS(chat, text, reply), h = houseOn();
  if (h && msgs.length && msgs[0].role === "system") msgs[0] = { ...msgs[0], content: h.system + "\n\n" + msgs[0].content };
  else if (h) msgs.unshift({ role: "system", content: h.system });
  return msgs;
};
// the chip says Orlune-1 while it is on, and the setup switches off by itself if another model gets loaded
const baseSetChipHS = setChip;
setChip = function (s) {
  baseSetChipHS(s); const h = houseOn();
  if (h && !houseLoading && s && s.model && !h.base.test(s.model)) { houseOff(true); return refreshHouseUi(); }
  if (h) { const b = $("model-btn"); if (b) { b.textContent = h.name + " ▾"; b.title = `${h.name}, based on ${h.baseLabel}`; } }
};

// ---------- the Models panel ----------
const baseRefreshModelsHS = refreshModels;
refreshModels = async function () {
  await baseRefreshModelsHS();
  const el = $("model-list"); if (!el) return; el.querySelector(".hs-sec")?.remove();
  const { active } = await api().list_models(), sec = document.createElement("div"); sec.className = "hs-sec";
  const cards = [];
  for (const h of HOUSE) {
    const base = await houseBase(h), on = !!houseOn() && houseOn().id === h.id && base && base.path === active;
    cards.push(`<div class="mv-card hs-card${on ? " on" : ""}" style="--c:#4f8cff"><div class="mv-top"><span class="mv-av hs-av">O1</span><div class="mv-title"><div class="mv-name">${esc(h.name)}<span class="mv-tag hs-tag">In-house</span></div>
      <div class="mv-sub">${esc(h.tag)} · based on ${esc(h.baseLabel)}</div></div><div class="mv-act">${on ? '<span class="mv-inuse">In use</span>' : base ? `<button class="btn go hs-load" data-id="${h.id}">Load</button>` : ""}</div></div>
      <div class="hs-about">${esc(h.about)}</div>
      <div class="hs-set"><span>Temperature ${h.temp}</span><span>Thinking: ${esc(h.mode)}</span><span>Own instructions</span></div>
      ${base ? "" : `<div class="mv-warn soft">Needs ${esc(h.baseLabel)} on this PC. Download it first.</div>`}</div>`);
  }
  sec.innerHTML = `<div class="hs-h">In-house modified models</div>${cards.join("")}`;
  el.insertBefore(sec, el.firstChild);
  sec.querySelectorAll(".hs-load").forEach((b) => (b.onclick = () => houseLoad(HOUSE.find((x) => x.id === b.dataset.id))));
};

// ---------- the model menu under the message box ----------
const baseCmpPaintHS = cmpPaintModelMenu;
cmpPaintModelMenu = function () {
  baseCmpPaintHS();
  const menu = $("model-menu"), list = menu.querySelector(".mm-list"); if (!list) return;
  const act = houseOn();
  list.insertAdjacentHTML("afterbegin", `<div class="mm-h">In-house modified models</div>` + HOUSE.map((h) => `<button class="mi mm-row hs-row${act && act.id === h.id ? " on" : ""}" data-h="${h.id}" title="${esc(h.about)}"><i class="mm-dot" style="background:#4f8cff"></i><span class="mm-name">${esc(h.name)}</span><span class="mm-meta">${esc(h.tag)}</span></button>`).join(""));
  if (act) list.querySelectorAll(".mm-row:not(.hs-row).on").forEach((r) => r.classList.remove("on"));
  menu.querySelectorAll(".hs-row").forEach((b) => (b.onclick = () => { menu.hidden = true; houseLoad(HOUSE.find((x) => x.id === b.dataset.h)); }));
};
function refreshHouseUi() { try { if ($("p-models")?.classList.contains("on")) refreshModels(); } catch (e) {} try { api().get_status().then((s) => setChip(s)); } catch (e) {} }
// restore on start if it was on and still matches, switch off if not
const baseApplySettingsHS = applySettings;
applySettings = function () { baseApplySettingsHS(); };
