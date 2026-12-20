"use strict";

// One extension for Firefox and Chromium browsers (Chrome, Edge, Yandex).
// Firefox exposes promise-based APIs as `browser`, Chromium as `chrome`.
const ext = globalThis.browser ?? globalThis.chrome;

const NEXUS_PAGES = ["https://www.nexusmods.com/*/mods/*"];
const claimedTabs = new Map();
const STORAGE_KEY = "downloadClaimsV2";
const RETRY_KEY = "oneTabRetryV3";
const REFRESH_KEY = "stalledRefreshV1";
const MAX_CLAIMS = 20000;
let claimChain = Promise.resolve();
const HANDOFF_PREFIX = "handoffV1:";
const HANDOFF_TTL = 120000;

function fileIdentity(key) {
  const match = /^https:\/\/www\.nexusmods\.com\/([a-z0-9_-]+)\/mods\/(\d+)\?file_id=(\d+)$/.exec(key || "");
  return match ? match.slice(1).join("/") : null;
}

async function handoffStatus(identity) {
  if (!identity || typeof fetch !== "function") return null;
  try {
    const response = await fetch("http://127.0.0.1:47683/v1/handoff?file=" + encodeURIComponent(identity), {
      cache: "no-store", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(1000)
    });
    if (!response.ok) return null;
    const value = await response.json();
    if (value.protocol !== "vqc-handoff-v1" || typeof value.epoch !== "string" ||
        !Number.isSafeInteger(value.cursor) || !Number.isSafeInteger(value.received)) return null;
    return value;
  } catch {
    return null;  // Desktop unavailable: download normally but leave the tab open.
  }
}

async function prepareHandoff(tabId, key, url) {
  const slot = HANDOFF_PREFIX + tabId;
  await ext.storage.session.remove(slot);
  const identity = fileIdentity(key);
  if (!identity || requestedUrl(url) !== url) return;
  const baseline = await handoffStatus(identity);
  if (baseline) {
    await ext.storage.session.set({ [slot]: {
      key, url, identity, epoch: baseline.epoch,
      cursor: Math.max(baseline.cursor, baseline.received),
      expires: Date.now() + HANDOFF_TTL, armed: false
    } });
  }
}

async function checkHandoff(tabId, key, arm = false) {
  if (!ext.storage?.session || !fileIdentity(key)) return "not-ready";
  const slot = HANDOFF_PREFIX + tabId;
  const stored = await ext.storage.session.get(slot);
  const ticket = stored[slot];
  if (!ticket || ticket.key !== key) return "not-pending";
  if (ticket.expires < Date.now()) {
    await ext.storage.session.remove(slot);
    return "expired";
  }
  const current = await ext.tabs.get(tabId);
  if (current.url !== ticket.url || (current.pendingUrl && current.pendingUrl !== ticket.url) ||
      current.pinned || current.status === "loading") return "page-changed";
  if (arm) {
    await ext.storage.session.set({ [slot]: { ...ticket, armed: true } });
    return "armed";
  }
  if (!ticket.armed) return "not-pending";
  const status = await handoffStatus(ticket.identity);
  if (!status || status.epoch !== ticket.epoch || status.received <= ticket.cursor) return "waiting";
  // A fresh link receipt followed by a matching Vortex queue event is required. Recheck the tab after the fetch.
  const latest = await ext.tabs.get(tabId);
  if (latest.url !== ticket.url || (latest.pendingUrl && latest.pendingUrl !== ticket.url) ||
      latest.pinned || latest.status === "loading") return "page-changed";
  await ext.storage.session.remove(slot);
  const finalTab = await ext.tabs.get(tabId);
  if (finalTab.url !== ticket.url || (finalTab.pendingUrl && finalTab.pendingUrl !== ticket.url) ||
      finalTab.pinned || finalTab.status === "loading") return "page-changed";
  await ext.tabs.remove(tabId);
  return "closed";
}

function requestedUrl(url) {
  if (typeof url === "string" && url.startsWith("about:neterror")) {
    try {
      return new URLSearchParams(url.slice(url.indexOf("?") + 1)).get("u");
    } catch {
      return null;
    }
  }
  return url;
}

function pageKey(url) {
  try {
    const parsed = new URL(requestedUrl(url));
    if (parsed.origin !== "https://www.nexusmods.com" ||
        !/^\/[^/]+\/mods\/\d+\/?$/i.test(parsed.pathname)) {
      return null;
    }
    const file = parsed.searchParams.get("file_id");
    const path = (parsed.origin + parsed.pathname.replace(/\/+$/, "")).toLowerCase();
    return file && /^\d+$/.test(file) ? path + "?file_id=" + file : path;
  } catch {
    return null;
  }
}

// Reserve before replying: even a crash after a browser click must not retry it.
// Session storage also survives the MV3 background worker being suspended.
async function claimClick(tabId, key) {
  if (!ext.storage?.session) return "claim-error";
  const current = await ext.tabs.get(tabId);
  if (pageKey(current.url) !== key) return "invalid";
  const stored = await ext.storage.session.get([STORAGE_KEY, RETRY_KEY]);
  const claims = stored[STORAGE_KEY] ?? [];
  const retry = stored[RETRY_KEY];
  if (!Array.isArray(claims) || claims.length >= MAX_CLAIMS) return "claim-error";
  if (claims.includes(key)) {
    if (retry?.tabId !== tabId || retry?.key !== key || retry.until < Date.now()) {
      return claimedTabs.get(tabId) === key ? "same-tab" : "duplicate-page";
    }
    await ext.storage.session.remove(RETRY_KEY);
  } else {
    await ext.storage.session.set({ [STORAGE_KEY]: [...claims, key] });
  }
  claimedTabs.set(tabId, key);
  try {
    await prepareHandoff(tabId, key, current.url);
  } catch (error) {
    console.warn("Could not prepare tab confirmation:", error);
  }
  return "claimed";
}

async function hasNexusAccess() {
  if (!ext.permissions?.contains) {
    return true;
  }
  return ext.permissions.contains({ origins: NEXUS_PAGES });
}

async function monitorExistingTabs() {
  const tabs = await ext.tabs.query({});
  for (const tab of tabs) {
    const url = requestedUrl(tab.url);
    if (!Number.isInteger(tab.id) || !pageKey(url)) {
      continue;
    }
    if (url !== tab.url) continue;  // leave failed pages for manual review
    try {
      await ext.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        files: ["content.js"]
      });
    } catch (error) {
      console.warn("Could not attach to an existing tab:", error);
    }
  }
}

// Firefox may not grant site access to a newly loaded add-on. Ask once with a
// small page, because the permission prompt needs a click from the user.
async function start() {
  if (await hasNexusAccess()) {
    await monitorExistingTabs();
    return;
  }
  const setupUrl = ext.runtime.getURL("setup.html");
  const open = await ext.tabs.query({ url: setupUrl }).catch(() => []);
  if (!open.length) {
    await ext.tabs.create({ url: setupUrl, active: true });
  }
}

ext.runtime.onInstalled.addListener(() => {
  start().catch((error) => console.error("Could not start Vortex Queue Companion:", error));
});

ext.runtime.onStartup.addListener(() => {
  start().catch((error) => console.error("Could not start Vortex Queue Companion:", error));
});

ext.permissions?.onAdded?.addListener(() => {
  monitorExistingTabs().catch((error) => console.error("Could not scan existing tabs:", error));
});

ext.tabs.onRemoved.addListener((tabId) => {
  claimedTabs.delete(tabId);
  ext.storage?.session?.remove(HANDOFF_PREFIX + tabId).catch(() => {});
});

async function refreshStalledPage(tabId, key, senderUrl) {
  // A file-specific tab is required. Never reload login or ordinary mod pages.
  if (!key?.includes("?file_id=") || requestedUrl(senderUrl) !== senderUrl ||
      !ext.storage?.session || !(await hasNexusAccess())) return "not-ready";
  const current = await ext.tabs.get(tabId);
  if (current.url !== senderUrl || current.pendingUrl && current.pendingUrl !== senderUrl ||
      pageKey(current.url) !== key || current.status === "loading") return "page-changed";
  const stored = await ext.storage.session.get([STORAGE_KEY, REFRESH_KEY]);
  const claims = stored[STORAGE_KEY] ?? [];
  const refreshed = stored[REFRESH_KEY] ?? [];
  if (!Array.isArray(claims) || !Array.isArray(refreshed) || refreshed.length >= MAX_CLAIMS) return "not-ready";
  if (claims.includes(key)) return "already-claimed";
  if (refreshed.includes(key)) return "already-refreshed";
  // Serialize with click claims, and record the reload before attempting it.
  await ext.storage.session.set({ [REFRESH_KEY]: [...refreshed, key] });
  const latest = await ext.tabs.get(tabId);
  if (latest.url !== senderUrl || latest.pendingUrl && latest.pendingUrl !== senderUrl ||
      latest.status === "loading") return "page-changed";
  await ext.tabs.reload(tabId);
  return "refreshed";
}

async function allowOneRetry(tabId) {
  if (!Number.isInteger(tabId) || !ext.storage?.session) return "not-ready";
  if (!(await hasNexusAccess())) return "not-ready";
  const current = await ext.tabs.get(tabId);
  const key = pageKey(current.url);
  if (!key) return "not-mod-page";
  const stored = await ext.storage.session.get(STORAGE_KEY);
  if (!Array.isArray(stored[STORAGE_KEY]) || !stored[STORAGE_KEY].includes(key)) return "not-attempted";
  await ext.storage.session.set({ [RETRY_KEY]: { tabId, key, until: Date.now() + 120000 } });
  try {
    await ext.tabs.reload(tabId);
  } catch (error) {
    await ext.storage.session.remove(RETRY_KEY);
    throw error;
  }
  return "retry-armed";
}

ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  const key = pageKey(sender.tab?.url);

  if ((message?.type === "download-click-dispatched" || message?.type === "check-handoff") &&
      Number.isInteger(tabId) && key &&
      (message.type !== "check-handoff" || (sender.frameId === 0 && sender.url === sender.tab?.url))) {
    const pending = claimChain.then(() => checkHandoff(tabId, key, message.type === "download-click-dispatched"));
    claimChain = pending.catch(() => {});
    pending.then((result) => sendResponse({ result })).catch(() => sendResponse({ result: "not-ready" }));
    return true;
  }

  if (message?.type === "refresh-stalled-page" && sender.frameId === 0 &&
      Number.isInteger(tabId) && sender.url === sender.tab?.url && key) {
    const pending = claimChain.then(() => refreshStalledPage(tabId, key, sender.url));
    claimChain = pending.catch(() => {});
    pending.then((result) => sendResponse({ result })).catch(() => sendResponse({ result: "not-ready" }));
    return true;
  }

  if (message?.type === "claim-click") {
    if (!Number.isInteger(tabId) || !key) {
      sendResponse({ result: "invalid" });
      return false;
    }
    const pending = claimChain.then(() => claimClick(tabId, key));
    claimChain = pending.catch(() => {});
    pending.then((result) => sendResponse({ result })).catch((error) => {
      console.error("Could not save the click claim:", error);
      sendResponse({ result: "claim-error" });
    });
    return true;
  }

  if (message?.type === "allow-one-retry" && sender.url === ext.runtime.getURL("setup.html")) {
    const pending = claimChain.then(() => allowOneRetry(message.tabId));
    claimChain = pending.catch(() => {});
    pending.then((result) => sendResponse({ result })).catch(() => sendResponse({ result: "not-ready" }));
    return true;
  }
  return false;
});
