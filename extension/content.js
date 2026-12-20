"use strict";

(() => {
  if (window.__nexusClickerInstalled) {
    return;
  }
  window.__nexusClickerInstalled = true;

  // Firefox exposes promise-based APIs as `browser`, Chromium as `chrome`.
  const ext = globalThis.browser ?? globalThis.chrome;

  let clicked = false;
  let claiming = false;
  let refreshing = false;
  let refreshAsked = false;
  let noButtonSince = null;
  const roots = new Set();
  const originalTitle = document.title;

  let lastStatus = "";

  // Only touch the title when the status changes: the title is part of the
  // observed page, so rewriting it every time would trigger the observer again
  // in an endless loop.
  function report(key, fallback) {
    const status = ext.i18n?.getMessage(key) || fallback;
    if (status === lastStatus) return;
    lastStatus = status;
    document.title = `${originalTitle} [Vortex Queue Companion: ${status}]`;
  }

  function visible(element) {
    const style = getComputedStyle(element);
    const bounds = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" &&
      Number(style.opacity) !== 0 && bounds.width > 0 && bounds.height > 0;
  }

  function label(element) {
    return [
      element.innerText,
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      element.value,
      element.textContent
    ].filter(Boolean).map((text) => text.replace(/\s+/g, " ").trim().toLowerCase())
      .find((text) => /^slow download(?:$|[.\s])/.test(text)) || "";
  }

  function waiting(element) {
    return element.matches(":disabled") ||
      element.getAttribute("aria-disabled") === "true" ||
      /\bwait more\b/i.test(label(element));
  }

  function observe(root) {
    if (roots.has(root)) return;
    roots.add(root);
    observer.observe(root, { childList: true, subtree: true, attributes: true });
    for (const element of root.querySelectorAll("*")) {
      if (element.shadowRoot) observe(element.shadowRoot);
    }
  }

  // Wait for ten uninterrupted seconds without a download control. A known
  // countdown, an ambiguous set of buttons, or a sign-in form isn't a stall.
  function watchForStall(candidates) {
    if (window !== window.top || refreshAsked || clicked || claiming) return;
    if (candidates.length || document.readyState !== "complete" ||
        document.querySelector('input[type="password"], form[action*="/login" i], form[action*="/signin" i]')) {
      noButtonSince = null;
      return;
    }
    const now = performance.now();
    if (noButtonSince === null) noButtonSince = now;
    if (now - noButtonSince < 10000) return;
    refreshAsked = true;
    refreshing = true;
    ext.runtime.sendMessage({ type: "refresh-stalled-page" }).then((response) => {
      if (response?.result === "refreshed") {
        // This document is going away; don't claim a click before it unloads.
        observer.disconnect();
        clearInterval(poll);
        return;
      }
      refreshing = false;
    }).catch(() => { refreshing = false; });
  }

  async function check() {
    if (clicked || claiming || refreshing) return;
    const selector = 'button, a, [role="button"], input[type="button"], input[type="submit"], [onclick], [tabindex], [class*="btn" i]';
    const candidates = [];
    for (const root of roots) {
      for (const element of root.querySelectorAll(selector)) {
        if (visible(element) && label(element)) candidates.push(element);
      }
    }
    watchForStall(candidates);
    if (refreshing) return;
    const ready = candidates.filter((element) => !waiting(element));
    if (ready.length !== 1) {
      if (!candidates.length) report("noButton", "no download button - sign in if prompted");
      if (ready.length) report("multiple", "multiple download buttons");
      else if (candidates.length) report("wait", "wait more");
      return;
    }

    claiming = true;
    let response;
    try {
      response = await ext.runtime.sendMessage({ type: "claim-click" });
    } catch (error) {
      claiming = false;
      console.error("Could not claim click:", error);
      report("claimFailed", "claim failed");
      return;
    }
    claiming = false;
    if (response?.result === "same-tab") {
      clicked = true;
      observer.disconnect();
      clearInterval(poll);
      report("sameTab", "already claimed in this tab");
      return;
    }
    if (response?.result !== "claimed") {
      clicked = true;
      observer.disconnect();
      clearInterval(poll);
      if (response?.result === "duplicate-page") report("duplicate", "duplicate - no click");
      else report("unverified", "not verified - check manually");
      return;
    }

    clicked = true;
    observer.disconnect();
    clearInterval(poll);
    const target = ready[0];
    if (!target.isConnected || !visible(target) || waiting(target) || !label(target)) {
      report("pageChanged", "page changed - check manually");
      return;
    }
    report("sent", "browser click sent - check Vortex");
    try {
      target.click();
      ext.runtime.sendMessage({ type: "download-click-dispatched" }).catch(() => {});
    } catch (error) {
      console.error("Download click outcome unknown:", error);
      report("unknown", "outcome unknown - check Vortex before trying again");
    }
  }

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node instanceof Element) {
          if (node.shadowRoot) observe(node.shadowRoot);
          for (const element of node.querySelectorAll("*")) {
            if (element.shadowRoot) observe(element.shadowRoot);
          }
        }
      }
    }
    check();
  });
  observe(document);
  // Keep the top-level watcher alive even if the click occurred inside an iframe
  // which Nexus subsequently removes. The background validates the exact tab.
  if (window === window.top && /[?&]file_id=\d+(?:&|$)/.test(window.location?.search || "")) {
    let checking = false;
    setInterval(async () => {
      if (checking) return;
      checking = true;
      try { await ext.runtime.sendMessage({ type: "check-handoff" }); }
      catch {} finally { checking = false; }
    }, 1000);
  }
  const poll = setInterval(check, 250);
  check();
})();
