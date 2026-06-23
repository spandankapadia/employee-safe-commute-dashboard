(function (global) {
  "use strict";

  // Centralized app event handling keeps HTML presentational and easier to migrate.
  function callIfAvailable(name, args) {
    if (typeof global[name] === "function") {
      global[name].apply(global, args || []);
      return true;
    }
    return false;
  }

  function scrollFallback(targetId) {
    var target = document.getElementById(targetId);
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleAppClick(event) {
    var trigger = event.target && event.target.closest && event.target.closest("[data-action]");
    if (!trigger) return;

    var action = trigger.getAttribute("data-action");
    var target = trigger.getAttribute("data-target");
    var tab = trigger.getAttribute("data-tab");

    if (action === "dismiss-emergency") {
      event.preventDefault();
      callIfAvailable("resetEmergencyBanner");
      return;
    }

    if (action === "goto") {
      event.preventDefault();
      if (!callIfAvailable("goto", [target])) scrollFallback(target);
      return;
    }

    if (action === "scroll-to") {
      event.preventDefault();
      if (!callIfAvailable("scrollTo2", [target])) scrollFallback(target);
      return;
    }

    if (action === "switch-tab") {
      event.preventDefault();
      callIfAvailable("switchTab", [tab]);
      return;
    }

    if (action === "check-journey") {
      event.preventDefault();
      callIfAvailable("checkJourney");
    }
  }

  function init() {
    document.addEventListener("click", handleAppClick);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }

  global.AppEvents = { handleAppClick: handleAppClick };
}(window));
