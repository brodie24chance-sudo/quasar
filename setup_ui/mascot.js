"use strict";
// The cloud mascot is switched off for now (its engine lives in mascot-cloud.js). This stub keeps every Mascot.* call working.
const Mascot = (() => {
  const nop = () => {};
  return { set: nop, emote: nop, happy: nop, goTo: nop, perch: nop, home: nop, fetch: nop, enable: nop };
})();
