(function (global) {
  "use strict";

  var FALLBACK_TEXT = "Advisory text unavailable due to safety validation.";
  var BLOCKED_PROTOCOLS = /^(javascript|data|vbscript):/i;
  var BLOCKED_TAGS = /<\/?\s*(script|iframe|object|embed|style|form)\b/i;
  var INLINE_EVENT_HANDLER = /\son[a-z]+\s*=/i;
  var STYLE_ATTRIBUTE = /\sstyle\s*=/i;
  var SUSPICIOUS_LINK = /(?:href|src)\s*=\s*["']?\s*(?:javascript|data|vbscript):/i;
  var RAW_LINK_TAG = /<\/?\s*a\b/i;

  function asText(value) {
    return String(value === null || value === undefined ? "" : value);
  }

  function isSafeText(value) {
    var text = asText(value);
    return !BLOCKED_TAGS.test(text) &&
      !INLINE_EVENT_HANDLER.test(text) &&
      !STYLE_ATTRIBUTE.test(text) &&
      !SUSPICIOUS_LINK.test(text) &&
      !RAW_LINK_TAG.test(text) &&
      !BLOCKED_PROTOCOLS.test(text.trim());
  }

  function safeText(value, fallback) {
    var text = asText(value);
    return isSafeText(text) ? text : fallback || FALLBACK_TEXT;
  }

  function escapeText(value) {
    return asText(value).replace(/[&<>"']/g, function (character) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[character];
    });
  }

  function renderText(element, value, fallback) {
    if (!element) return null;
    element.textContent = safeText(value, fallback);
    return element;
  }

  function appendText(parent, tagName, value, className, fallback) {
    var element = document.createElement(tagName);
    if (className) element.className = className;
    renderText(element, value, fallback);
    if (parent) parent.appendChild(element);
    return element;
  }

  function renderList(container, items, renderer) {
    if (!container) return container;
    container.replaceChildren();
    (Array.isArray(items) ? items : []).forEach(function (item, index) {
      var rendered = renderer(item, index);
      if (rendered instanceof Node) container.appendChild(rendered);
    });
    return container;
  }

  function sanitizeUrl(url, options) {
    var config = options || {};
    var raw = asText(url).trim();
    var allowed = config.allowedProtocols || ["http:", "https:", "mailto:", "tel:"];
    if (!raw || BLOCKED_PROTOCOLS.test(raw)) return "";
    try {
      var parsed = new URL(raw, global.location && global.location.href || "https://example.invalid/");
      if (allowed.indexOf(parsed.protocol) === -1) return "";
      if ((parsed.protocol === "http:" || parsed.protocol === "https:") && config.requireAbsolute !== false && !/^https?:\/\//i.test(raw)) return "";
      return parsed.href;
    } catch (error) {
      return "";
    }
  }

  function isExternalUrl(href) {
    try {
      var target = new URL(href, global.location && global.location.href || "https://example.invalid/");
      var current = new URL(global.location && global.location.href || "https://example.invalid/");
      return target.origin !== current.origin;
    } catch (error) {
      return true;
    }
  }

  function createSafeLink(label, url, options) {
    var config = options || {};
    var href = sanitizeUrl(url, config);
    if (!href) {
      var fallback = document.createElement("span");
      fallback.textContent = config.fallbackText || FALLBACK_TEXT;
      return fallback;
    }
    var link = document.createElement("a");
    link.href = href;
    link.textContent = safeText(label || href, config.fallbackText || FALLBACK_TEXT);
    if (config.external !== false || isExternalUrl(href)) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    return link;
  }

  function appendStrongParagraph(parent, label, value) {
    var paragraph = document.createElement("p");
    var strong = document.createElement("strong");
    strong.textContent = safeText(label, FALLBACK_TEXT);
    paragraph.appendChild(strong);
    paragraph.appendChild(document.createTextNode(" " + safeText(value, FALLBACK_TEXT)));
    if (parent) parent.appendChild(paragraph);
    return paragraph;
  }

  function renderAdvisoryText(container, advisory) {
    if (!container) return container;
    var data = advisory || {};
    var fields = [data.headline, data.summary, data.action, data.confidenceLevel, data.lastUpdated];
    if (fields.some(function (field) { return !isSafeText(field); })) {
      container.replaceChildren();
      appendText(container, "p", FALLBACK_TEXT, "escd-data-warning");
      return container;
    }
    container.replaceChildren();
    appendText(container, "h2", data.headline || "Commute advisory");
    appendText(container, "p", data.summary || FALLBACK_TEXT);
    if (data.action) appendStrongParagraph(container, "Recommended action:", data.action);
    if (data.confidenceLevel) appendStrongParagraph(container, "Data confidence:", data.confidenceLevel);
    if (data.sourceWarning) appendStrongParagraph(container, "Source warning:", "Official source freshness is stale or uncertain. Verify before travel.");
    if (data.emergencyWarning) appendStrongParagraph(container, "Emergency:", "Follow official emergency instructions and avoid affected areas.");
    if (data.lastUpdated) appendText(container, "p", "Rule-based advisory updated: " + data.lastUpdated, "escd-rule-updated");
    return container;
  }

  global.SafeRender = {
    FALLBACK_TEXT: FALLBACK_TEXT,
    appendStrongParagraph: appendStrongParagraph,
    appendText: appendText,
    createSafeLink: createSafeLink,
    escapeText: escapeText,
    isSafeText: isSafeText,
    renderAdvisoryText: renderAdvisoryText,
    renderList: renderList,
    renderText: renderText,
    safeText: safeText,
    sanitizeUrl: sanitizeUrl
  };
}(window));
