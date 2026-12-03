"use strict";
// The cloud mascot is switched off (its engine lives in mascot-cloud.js). This stub keeps every Mascot.* call working.
// The little blue agent is not driven from here: mascot.css shows him above an answer while the model is working on it.
const Mascot = (() => {
  const nop = () => {};
  return { set: nop, emote: nop, happy: nop, goTo: nop, perch: nop, home: nop, fetch: nop, enable: nop };
})();
