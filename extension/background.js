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
