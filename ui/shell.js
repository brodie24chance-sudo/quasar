"use strict";
// App shell: login, sidebar, account, and red/green highlights in replies.

// ---------- preview mock ----------
if (!api().auth_state) {
  let user = sessionStorage.getItem("mockUser");
  Object.assign(api(), {
    auth_state: async () => ({ user, users: user ? [user] : ["Brodie"] }),
    auth_signup: async (n, p) => (p.length < 4 ? { ok: false, error: "Password must be at least 4 characters." } : ((user = n), sessionStorage.setItem("mockUser", n), { ok: true, user: n })),
    auth_login: async (n, p) => (p.length < 4 ? { ok: false, error: "Wrong name or password." } : ((user = n), sessionStorage.setItem("mockUser", n), { ok: true, user: n })),
    auth_logout: async () => ((user = null), sessionStorage.removeItem("mockUser"), { ok: true }),
  });
}

// ---------- login ----------
let userName = "";
function setUser(name) {
  userName = name; window.userName = name;
  $("acct-name").textContent = name; $("acct-av").textContent = (name[0] || "?").toUpperCase();
}
function ensureLogin() {
  return new Promise(async (resolve) => {
    const st = await api().auth_state();
    if (st.user) { setUser(st.user); return resolve(); }
    let mode = st.users.length ? "in" : "up";
    const auth = $("auth"), err = $("auth-err");
    const paint = () => {
      $("auth-tab-in").classList.toggle("on", mode === "in"); $("auth-tab-up").classList.toggle("on", mode === "up");
      $("auth-go").textContent = mode === "in" ? "Log in" : "Create account";
      $("auth-sub").textContent = mode === "in" ? "Log in to pick up where you left off." : "Make an account to keep your chats and training.";
      $("auth-users").hidden = mode !== "in" || !st.users.length; err.textContent = "";
    };
    $("auth-users").innerHTML = "";
    st.users.forEach((u) => { const b = document.createElement("button"); b.className = "chipbtn"; b.textContent = u; b.onclick = () => { $("auth-name").value = u; $("auth-pw").focus(); }; $("auth-users").appendChild(b); });
    $("auth-tab-in").onclick = () => { mode = "in"; paint(); };
    $("auth-tab-up").onclick = () => { mode = "up"; paint(); };
    const go = async () => {
      const name = $("auth-name").value.trim(), pw = $("auth-pw").value, keep = $("auth-remember").checked;
      if (!name || !pw) { err.textContent = "Enter a name and a password."; return; }
      $("auth-go").disabled = true;
      const r = mode === "in" ? await api().auth_login(name, pw, keep) : await api().auth_signup(name, pw, keep);
      $("auth-go").disabled = false; $("auth-pw").value = "";
      if (!r.ok) { err.textContent = r.error; Mascot.emote(mode === "in" ? "confused" : "sad", 16); return; }
      setUser(r.user); auth.hidden = true; Mascot.happy(); resolve();
    };
    $("auth-go").onclick = go;
    [$("auth-name"), $("auth-pw")].forEach((i) => i.addEventListener("keydown", (e) => e.key === "Enter" && go()));
    paint(); auth.hidden = false;
    if (st.users.length === 1) { $("auth-name").value = st.users[0]; $("auth-pw").focus(); } else $("auth-name").focus();
  });
}
$("logout").onclick = async () => {
  if (generating) return toast("Wait for the reply to finish");
  await api().auth_logout(); location.reload();
};

// ---------- sidebar ----------
function toggleSidebar() { document.body.classList.toggle("nosb"); }
$("sb-toggle").onclick = toggleSidebar; $("sb-open").onclick = toggleSidebar;

// ---------- red / green highlights ----------
const HL_RULE = "Formatting: mark the few words that matter most. Wrap a short phrase in <r>...</r> when it is a warning, a danger, a mistake, a failure, or something the user must not miss. Wrap a short phrase in <g>...</g> when something succeeded, is safe, is correct, or a hard task was completed. Example: <r>this cannot be undone</r>, <g>all tests pass</g>. Use each at most a few times per reply, on a few words only, never on whole sentences and never inside code blocks.";
const HL_SRC = {
  y: "critical points?|inflection points?|local (?:maxim|minim)\\w+|maxim(?:um|a)|minim(?:um|a)|asymptotes?|intercepts?|derivatives?|integrals?|roots?|slopes?|domain|theorem|formula",
  r: "warning|danger(?:ous)?|critical|errors?|failed|failure|fatal|irreversible|permanently|unsafe|risky|broken|corrupted|cannot be undone|do not|don't|never|important",
  g: "success(?:ful|fully)?|succeeded|fixed|solved|completed|passed|recovered|restored|safe|correct|works|working|recommended|done",
  b: "notes?|tips?|hints?|examples?|results?|answers?|solutions?|therefore|thus|summary|because",
};
const HL_ANY = new RegExp("\\b(" + Object.values(HL_SRC).join("|") + ")\\b", "gi");
const HL_KIND = Object.entries(HL_SRC).map(([k, v]) => [k, new RegExp("^(?:" + v + ")$", "i")]);
// colour signal words in plain text: never inside tags, code or rendered maths
function hlPlain(seg) {
  let depth = 0;
  return seg.split(/(<[^>]+>)/).map((part, j) => {
    if (j % 2) {
      if (depth) { if (/^<span\b/i.test(part)) depth++; else if (/^<\/span>/i.test(part)) depth--; }
      else if (/^<span class="katex/i.test(part)) depth = 1;
      return part;
    }
    if (depth) return part;
    return part.replace(HL_ANY, (w) => { const k = (HL_KIND.find(([, re]) => re.test(w)) || [])[0]; return k ? '<span class="hl-' + k + '">' + w + "</span>" : w; });
  }).join("");
}
function colorize(html) {
  if (state.settings.hl === false) return html.replace(/&lt;\/?(r|g)&gt;/g, "");
  return html.split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>)/).map((seg, i) => {
    if (i % 2) return seg;
    // 1. words the model marked itself
    let marked = false;
    seg = seg.replace(/&lt;(r|g)&gt;([\s\S]*?)&lt;\/\1&gt;/g, (m, k, body) => { marked = true; return '<span class="hl-' + k + '">' + body + "</span>"; });
    seg = seg.replace(/&lt;\/?(r|g)&gt;/g, "");
    // 2. well-known signal words get a colour too
    return hlPlain(seg);
  }).join("");
}
const baseApply = applySettings;
applySettings = function () { baseApply(); $("set-hl").checked = state.settings.hl !== false; };
$("set-hl").onchange = (e) => { state.settings.hl = e.target.checked; save(); renderMessages(); };
