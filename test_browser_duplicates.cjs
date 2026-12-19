"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const code = fs.readFileSync("extension/background.js", "utf8");

const base = "https://www.nexusmods.com/example/mods/100?tab=files&file_id=";
const state = {};
const openTabs = new Map([[1, base + "10"], [2, base + "10"], [3, base + "11"], [4, base + "10"]]);
let created = 0;
const removed = [];
const reloaded = [];
let refuseWrites = false;

function loadBackground() {
  let inbox;
  let onInstall;
  const noop = {addListener() {}};
  const ext = {
    runtime: {
      onMessage: {addListener(fn) {inbox = fn;}},
      onInstalled: {addListener(fn) {onInstall = fn;}},
      onStartup: noop,
      getURL: (path) => "moz-extension://test/" + path,
    },
    tabs: {
      query: async () => [],
      get: async (id) => ({url: openTabs.get(id)}),
      onRemoved: noop,
      create: async () => {created++;},
      remove: async (id) => {removed.push(id);},
      reload: async (id) => {reloaded.push(id);},
    },
    storage: {session: {
      get: async (k) => Object.fromEntries([k].flat().map((key) => [key, state[key]])),
      remove: async (key) => {delete state[key];},
      set: async (data) => {
        if (refuseWrites) throw new Error("storage unavailable");
        Object.assign(state, data);
      },
    }},
    scripting: {executeScript: async () => {}},
  };
  vm.runInNewContext(code, {chrome: ext, URL, URLSearchParams, console: {error() {}, warn() {}}, setTimeout});
  return {
    onInstall,
    retry(id, fromPopup = true) {
      return new Promise((resolve) => {
        const keep = inbox(
          {type: "allow-one-retry", tabId: id},
          {url: fromPopup ? "moz-extension://test/setup.html" : "https://www.nexusmods.com"},
          (reply) => resolve(reply.result),
        );
        if (!keep) resolve(undefined);
      });
    },
    refresh(id, override = {}) {
      return new Promise((resolve) => {
        const keep = inbox(
          {type: "refresh-stalled-page"},
          {tab: {id, url: openTabs.get(id)}, url: openTabs.get(id), frameId: 0, ...override},
          (reply) => resolve(reply.result),
        );
        if (!keep) resolve(undefined);
      });
    },
    send(id, type = "claim-click") {
      return new Promise((resolve) => {
        const keep = inbox({type}, {tab: {id, url: openTabs.get(id)}}, (reply) => resolve(reply.result));
        if (!keep) resolve(undefined);
      });
    },
  };
}

(async () => {
  const bg = loadBackground();
  assert.deepEqual(await Promise.all([bg.send(1), bg.send(2), bg.send(3)]), ["claimed", "duplicate-page", "claimed"]);
  assert.equal(await bg.send(1), "same-tab");
  const afterWorkerRestart = loadBackground();
  assert.equal(await afterWorkerRestart.send(4), "duplicate-page");
  openTabs.set(5, base + "12");
  refuseWrites = true;
  assert.equal(await afterWorkerRestart.send(5), "claim-error");
  assert.equal(await afterWorkerRestart.send(5, "close-duplicate"), undefined);
  refuseWrites = false;
  assert.equal(await bg.retry(1, false), undefined);
  assert.equal(await bg.retry(1), "retry-armed");
  assert.deepEqual(reloaded, [1]);
  assert.equal(await bg.send(2), "duplicate-page");
  assert.equal(await bg.send(1), "claimed");
  assert.equal(await bg.send(1), "same-tab");
  assert.equal(await bg.send(1, "slow-download-clicked"), undefined);
  openTabs.set(6, base + "13");
  openTabs.set(7, base + "13");
  openTabs.set(8, base + "14");
  openTabs.set(9, "https://www.nexusmods.com/example/mods/100");
  assert.equal(await bg.refresh(1), "already-claimed");
  assert.equal(await bg.refresh(6, {frameId: 1}), undefined);
  assert.equal(await bg.refresh(6, {url: base + "54321"}), undefined);
  assert.equal(await bg.refresh(9), "not-ready");
  assert.deepEqual(await Promise.all([bg.refresh(6), bg.refresh(7)]), ["refreshed", "already-refreshed"]);
  assert.equal(await loadBackground().refresh(6), "already-refreshed");
  assert.equal(await bg.send(6), "claimed");
  assert.equal(await bg.refresh(6), "already-claimed");
  assert.equal(await bg.send(7), "duplicate-page");
  assert.deepEqual(await Promise.all([bg.send(8), bg.refresh(8)]), ["claimed", "already-claimed"]);
  openTabs.set(10, base + "15");
  refuseWrites = true;
  assert.equal(await bg.refresh(10), "not-ready");
  refuseWrites = false;
  assert.deepEqual(reloaded, [1, 6]);
  assert.equal(created, 0);
  assert.deepEqual(removed, []);
  assert.doesNotMatch(code, /scheduleRetry|tabs\.update/);
  console.log("Browser guards passed: simultaneous duplicate, independent files, worker restart, storage failure, one pre-claim refresh, and no retry reopen.");
})().catch(err => {console.error(err); process.exitCode = 1;});
