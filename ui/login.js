"use strict";
// Login page extras: a rainbow thinking orb behind the logo, a sliding tab marker, show/hide password and a
// Caps Lock hint. The sign-in logic itself lives in shell.js (ensureLogin) and is unchanged.
(function () {
  const auth = $("auth"); if (!auth) return;
  const ink = auth.querySelector(".lg-ink"), tabs = [$("auth-tab-in"), $("auth-tab-up")];
  const moveInk = () => {
    const on = tabs.find((t) => t.classList.contains("on")) || tabs[0];
    if (!on || !ink || !on.offsetWidth) return;
    ink.style.width = on.offsetWidth + "px"; ink.style.transform = `translateX(${on.offsetLeft - 3}px)`;
  };
  tabs.forEach((t) => t.addEventListener("click", () => setTimeout(() => { moveInk(); $("auth-name").focus(); }, 0)));
  new MutationObserver(moveInk).observe(auth, { attributes: true, attributeFilter: ["hidden", "data-mode"] });
  addEventListener("resize", moveInk);

  // the button and the field hints follow the tab
  new MutationObserver(() => {
    const up = auth.dataset.mode === "up";
    $("auth-pw").placeholder = up ? "Choose a password (4+ characters)" : "Password";
    $("auth-name").placeholder = up ? "Pick a name" : "Name";
  }).observe(auth, { attributes: true, attributeFilter: ["data-mode"] });

  // show / hide password
  const eye = $("lg-eye"), pw = $("auth-pw");
  eye.onclick = () => {
    const show = pw.type === "password"; pw.type = show ? "text" : "password";
    eye.classList.toggle("on", show); eye.title = show ? "Hide password" : "Show password"; pw.focus();
  };
  // Caps Lock hint while typing the password
  const caps = (e) => { if (e.getModifierState) $("lg-caps").hidden = !e.getModifierState("CapsLock"); };
  pw.addEventListener("keydown", caps); pw.addEventListener("keyup", caps); pw.addEventListener("blur", () => ($("lg-caps").hidden = true));
  // the typed password never stays visible after a try
  $("auth-go").addEventListener("click", () => setTimeout(() => { pw.type = "password"; eye.classList.remove("on"); }, 0));

  // the thinking orb behind the logo (made once the orb engine has loaded)
  const orb = () => {
    if (!$("lg-orb")) return;
    if (typeof Orbs === "undefined" || !Orbs) return;
    const cv = Orbs.make("breathing", 64); cv.classList.add("lg-orbcv"); $("lg-orb").appendChild(cv);
  };
  setTimeout(orb, 0);
  setTimeout(moveInk, 50);
})();
