"use strict";

const ext = globalThis.browser ?? globalThis.chrome;
const NEXUS_PAGES = ["https://www.nexusmods.com/*/mods/*"];
const byId = (id) => document.getElementById(id);
const msg = (key, fallback = "") => ext.i18n?.getMessage(key) || fallback;
const allow = byId("allow");
const done = byId("done");
const status = byId("status");
const retryConfirm = byId("retry-confirm");
const retryTab = byId("retry-tab");

document.documentElement.lang = (ext.i18n?.getUILanguage() || "en").replaceAll("_", "-");
for (const el of document.querySelectorAll("[data-i18n]")) {
  el.textContent = msg(el.dataset.i18n, el.textContent);
}
document.title = msg("popupTitle", document.title);

async function refresh() {
  const granted = await ext.permissions.contains({ origins: NEXUS_PAGES });
  allow.hidden = granted;
  done.hidden = !granted;
}
function showError() {
  status.textContent = msg("accessError", "Could not check site access.");
}
allow.addEventListener("click", async () => {
  try {
    await ext.permissions.request({ origins: NEXUS_PAGES });
    await refresh();
  } catch {
    showError();
  }
});
ext.permissions.onRemoved?.addListener(() => refresh().catch(showError));
refresh().catch(showError);

retryConfirm.addEventListener("change", () => { retryTab.disabled = !retryConfirm.checked; });
retryTab.addEventListener("click", async () => {
  if (!retryConfirm.checked) return;
  retryConfirm.checked = false;
  retryTab.disabled = true;
  try {
    const [active] = await ext.tabs.query({ active: true, currentWindow: true });
    const answer = await ext.runtime.sendMessage({ type: "allow-one-retry", tabId: active?.id });
    const responses = {
      "retry-armed": ["retryArmed", "One retry armed for this tab."],
      "not-attempted": ["notAttempted", "No previous click for this tab."],
      "not-mod-page": ["notModPage", "Open the Nexus Mods download tab first."],
    };
    status.textContent = msg(...(responses[answer?.result] ?? ["retryManual", "Check Vortex before trying manually."]));
  } catch {
    status.textContent = msg("retryError", "Could not arm the retry.");
  }
});
