const { XMLParser, XMLValidator } = require("fast-xml-parser");
const { createHash } = require("node:crypto");

const MAX_XML_CHARS = 2_000_000;

function asArray(value) {
  if (Array.isArray(value)) return value;
  return value === null || value === undefined ? [] : [value];
}

function scalar(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "object" && value["#text"] !== undefined) return scalar(value["#text"]);
  return "";
}

function stripUnsafeHtml(value) {
  return scalar(value)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function safeUrl(value) {
  try {
    const url = new URL(scalar(value));
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch (_error) {
    return null;
  }
}

function hash(value) {
  return createHash("sha256").update(String(value || ""), "utf8").digest("hex");
}

function rejectUnsafeXml(xml) {
  if (xml.length > MAX_XML_CHARS) throw new Error("SACHET feed exceeds the configured XML size limit.");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("DTD and entity declarations are not allowed in CAP feeds.");
}

function parser() {
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    removeNSPrefix: true,
    trimValues: true,
    parseTagValue: false,
    parseAttributeValue: false,
    processEntities: false,
    allowBooleanAttributes: false
  });
}

function parseXml(xml) {
  rejectUnsafeXml(xml);
  const valid = XMLValidator.validate(xml);
  if (valid !== true) throw new Error("Invalid XML: " + (valid.err && valid.err.msg || "validation failed"));
  return parser().parse(xml);
}

function capFromObject(value) {
  if (!value || typeof value !== "object") return null;
  if (value.alert && typeof value.alert === "object") return value.alert;
  for (const child of Object.values(value)) {
    if (child && typeof child === "object") {
      const found = capFromObject(child);
      if (found) return found;
    }
  }
  return null;
}

function embeddedCap(value) {
  const objectCap = capFromObject(value);
  if (objectCap) return objectCap;
  const text = scalar(value);
  if (!/<(?:\w+:)?alert\b/i.test(text)) return null;
  try {
    return capFromObject(parseXml(text));
  } catch (_error) {
    return null;
  }
}

function atomLink(entry) {
  const links = asArray(entry && entry.link);
  const preferred = links.find((link) => !link || typeof link !== "object" || !link["@_rel"] || link["@_rel"] === "alternate") || links[0];
  if (preferred && typeof preferred === "object") return safeUrl(preferred["@_href"] || preferred["#text"]);
  return safeUrl(preferred);
}

function rssLink(item) {
  return safeUrl(item && (item.link || item.guid && (item.guid["#text"] || item.guid)));
}

function cleanFeedItem(item, format, index, documentHash) {
  const content = item && (item.encoded || item.content || item.description || item.summary);
  const cap = embeddedCap(item) || embeddedCap(content);
  return {
    kind: cap ? "cap" : format + "-item",
    feedFormat: format,
    itemIndex: index,
    title: stripUnsafeHtml(item && item.title) || null,
    description: stripUnsafeHtml(item && (item.description || item.summary || item.content)) || null,
    link: format === "atom" ? atomLink(item) : rssLink(item),
    publishedAt: scalar(item && (item.pubDate || item.published || item.updated)) || null,
    cap,
    rawXmlHash: hash(documentHash + ":" + index + ":" + JSON.stringify(item || {}))
  };
}

function parseSachetFeed(input) {
  const xml = String(input === null || input === undefined ? "" : input).trim();
  if (!xml) return { format: "unknown", items: [], warnings: ["Empty SACHET feed response."] };
  const parsed = parseXml(xml);
  const documentHash = hash(xml);

  if (parsed.alert) {
    return {
      format: "cap",
      items: [{ kind: "cap", feedFormat: "cap", itemIndex: 0, title: null, description: null, link: null, publishedAt: null, cap: parsed.alert, rawXmlHash: documentHash }],
      warnings: []
    };
  }

  if (parsed.rss && parsed.rss.channel) {
    const items = asArray(parsed.rss.channel.item).map((item, index) => cleanFeedItem(item, "rss", index, documentHash));
    return { format: "rss", items, warnings: items.length ? [] : ["RSS feed contains no items."] };
  }

  if (parsed.feed) {
    const items = asArray(parsed.feed.entry).map((item, index) => cleanFeedItem(item, "atom", index, documentHash));
    return { format: "atom", items, warnings: items.length ? [] : ["Atom feed contains no entries."] };
  }

  return { format: "unknown", items: [], warnings: ["Unsupported SACHET feed format."] };
}

module.exports = {
  MAX_XML_CHARS,
  parseSachetFeed,
  safeUrl,
  stripUnsafeHtml
};
