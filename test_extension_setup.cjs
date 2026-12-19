"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const code = fs.readFileSync("extension/setup.js", "utf8");

async function scenario(initial, grant) {
  const events = {};
  const elements = {};
  for (const id of ["allow", "done", "status", "retry-confirm", "retry-tab"]) {
    elements[id] = {hidden: false, textContent: "",
      addEventListener(event, handler) { events[id] = handler; }};
  }
  let granted = initial;
  let listener;
  const context = {
    chrome: {permissions: {
      contains: async () => granted, request: async () => (granted = grant),
      onRemoved: { addListener(fn) { listener = fn; } },
    }},
    document: {getElementById: (id) => elements[id], documentElement: {}, querySelectorAll: () => []},
  };
  vm.runInNewContext(code, context);
  await new Promise(setImmediate);
  assert.equal(elements.done.hidden, !initial);
  events.allow();
  await new Promise(setImmediate);
  assert.equal(elements.done.hidden, !grant);
  granted = false;
  listener();
  await new Promise(setImmediate);
  assert.equal(elements.done.hidden, true);
}

(async () => {
  await scenario(false, false);
  await scenario(false, true);
  await scenario(true, true);
  assert.doesNotMatch(code, /clipboard|NXCLICKER-READY/);
  console.log("Permission tests passed: not granted, granted, revoked; no code or clipboard.");
})().catch(err => {console.error(err); process.exitCode = 1;});
