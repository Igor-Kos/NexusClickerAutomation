"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("extension/content.js", "utf8");

function page({isTop = true, login = false, loading = false, mode = "missing"} = {}) {
  let now = 0, tick, clicks = 0, stopped = false;
  const messages = [];
  const window = {};
  window.top = isTop ? window : {};
  const button = {
    innerText: "Slow download", isConnected: true,
    getAttribute: () => null,
    getBoundingClientRect: () => ({width: 10, height: 10}),
    matches: () => mode === "countdown",
    click: () => { clicks++; },
  };
  const doc = {
    title: "Test", readyState: loading ? "loading" : "complete",
    querySelector: () => login ? {} : null,
    querySelectorAll: (selector) => selector === "*" || mode === "missing" ? [] : [button],
  };
  vm.runInNewContext(source, {
    window, document: doc, performance: { now: () => now },
    getComputedStyle: () => ({display: "block", visibility: "visible", opacity: "1"}),
    chrome: {runtime: {sendMessage: async (message) => {
      messages.push(message.type);
      return { result: message.type === "claim-click" ? "claimed" : "refreshed" };
    }}},
    MutationObserver: class { observe() {} disconnect() {} },
    setInterval: (fn) => { tick = fn; return 1; },
    clearInterval: () => { stopped = true; }, console,
  });
  return { messages, clicks: () => clicks, setMode(value) { mode = value; }, async advance(ms) {
    now = ms;
    if (!stopped) await tick();
  }};
}

(async () => {
  const lag = page();
  await lag.advance(9999);
  assert.deepEqual(lag.messages, []);
  await lag.advance(10000);
  await lag.advance(30000);
  assert.deepEqual(lag.messages, ["refresh-stalled-page"]);
  assert.equal(lag.clicks(), 0);

  const recovering = page();
  await recovering.advance(9500);
  recovering.setMode("ready");
  await recovering.advance(9750);
  await recovering.advance(12000);
  assert.deepEqual(recovering.messages, ["claim-click"]);
  assert.equal(recovering.clicks(), 1);
  for (const opts of [{isTop: false}, {login: true}, {loading: true}, {mode: "countdown"}]) {
    const blocked = page(opts);
    await blocked.advance(10000);
    await blocked.advance(20000);
    assert.deepEqual(blocked.messages, []);
  }

  console.log("Content timer passed: 10-second threshold, no repeat, and no refresh on countdown, sign-in, loading, or iframe.");
})().catch(err => { console.error(err); process.exitCode = 1; });
