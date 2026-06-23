const { createHash } = require("node:crypto");
const { createCap4fBundle, createCap4fStore } = require("../models/cap4f");
const { safeUrl, stripUnsafeHtml } = require("./parseSachetFeed");

function asArray(value) {
  if (Array.isArray(value)) return value;
  return value === null || value === undefined ? [] : [value];
}

function text(value) {
  if (value === null || value === undefined) return null;
  const scalar = typeof value === "object" && value["#text"] !== undefined ? value["#text"] : value;
  return stripUnsafeHtml(scalar) || null;
}

function digest(parts) {
  return createHash("sha256").update(parts.map((part) => String(part || "")).join("|"), "utf8").digest("hex");
}

function normalizationOptions(sourceConfig = {}) {
  if (!sourceConfig || typeof sourceConfig !== "object") return {};
  if (sourceConfig.source || sourceConfig.sourceId || sourceConfig.sourceName) return sourceConfig;
  return { source: sourceConfig, city: sourceConfig.city || null };
}

function pairRows(value) {
  return asArray(value).map((entry) => {
    if (entry && typeof entry === "object") {
      return { valueName: text(entry.valueName), value: text(entry.value) };
    }
    return { valueName: null, value: text(entry) };
  }).filter((row) => row.valueName || row.value);
}

function cityMatchFor(city, areas) {
  if (!city) return null;
  const aliases = {
    mumbai: ["mumbai", "greater mumbai", "bombay"],
    delhi: ["delhi", "new delhi", "nct of delhi", "delhi ncr"],
    bengaluru: ["bengaluru", "bangalore", "bengaluru urban"]
  };
  const descriptions = areas.map((area) => String(area.areaDescription || "").toLowerCase()).filter(Boolean);
  if (!descriptions.length) return null;
  return (aliases[city] || [city]).some((alias) => descriptions.some((description) => description.includes(alias)));
}

function normalizeInfo(cap, info, item, options, infoIndex) {
  const source = options.source || {};
  const sourceKey = source.sourceId || source.id || options.sourceId || null;
  const identifier = text(cap.identifier || cap.id);
  const alertId = digest([sourceKey, identifier || item.rawXmlHash || item.link || "missing-alert-id"]);
  const language = text(info.language) || null;
  const infoId = digest([alertId, infoIndex, language, text(info.event), text(info.effective), text(info.expires)]);
  const normalizedAt = options.normalizedAt || new Date().toISOString();
  const areas = asArray(info.area).map((area, areaIndex) => {
    const areaId = digest([infoId, areaIndex, text(area && area.areaDesc)]);
    return {
      row: { areaId, infoId, alertId, areaDescription: text(area && area.areaDesc), altitude: text(area && area.altitude), ceiling: text(area && area.ceiling) },
      source: area || {}
    };
  });
  const alertAreas = areas.map((area) => area.row);
  const alertGeometry = areas.flatMap(({ row, source: area }) => [
    ...asArray(area.polygon).map((value) => ({ geometryType: "polygon", geometryValue: text(value) })),
    ...asArray(area.circle).map((value) => ({ geometryType: "circle", geometryValue: text(value) }))
  ].filter((geometry) => geometry.geometryValue).map((geometry, index) => ({
    geometryId: digest([row.areaId, geometry.geometryType, index, geometry.geometryValue]),
    areaId: row.areaId, infoId, alertId, geometryType: geometry.geometryType, geometryValue: geometry.geometryValue
  })));
  const alertGeocodes = areas.flatMap(({ row, source: area }) => pairRows(area.geocode).map((geocode, index) => ({
    geocodeId: digest([row.areaId, "geocode", index, geocode.valueName, geocode.value]),
    areaId: row.areaId, infoId, alertId, valueName: geocode.valueName, value: geocode.value
  })));
  const alertParameters = pairRows(info.parameter).map((parameter, index) => ({
    parameterId: digest([infoId, "parameter", index, parameter.valueName, parameter.value]),
    infoId, alertId, valueName: parameter.valueName, value: parameter.value
  }));
  const alertResources = asArray(info.resource).map((resource, index) => ({
    resourceId: digest([infoId, "resource", index, text(resource && resource.uri), text(resource && resource.resourceDesc)]),
    infoId,
    alertId,
    resourceDescription: text(resource && resource.resourceDesc),
    mimeType: text(resource && resource.mimeType),
    size: text(resource && resource.size),
    uri: safeUrl(resource && (resource.uri || resource.derefUri)),
    digest: text(resource && resource.digest)
  }));
  const headline = text(info.headline) || text(item.title);
  const description = text(info.description) || text(item.description);
  const instruction = text(info.instruction);
  const areaDescription = alertAreas.map((area) => area.areaDescription).filter(Boolean).join("; ") || null;
  const sourceUrl = safeUrl(cap.web || item.link || source.officialUrl || source.url || source.capFeedUrl);
  const official = source.official === true;
  const city = options.city || null;
  const cityMatch = cityMatchFor(city, alertAreas);

  return createCap4fBundle({
    alertCore: {
      alertId, identifier, sender: text(cap.sender), sentAt: text(cap.sent), status: text(cap.status),
      messageType: text(cap.msgType || cap.messageType), scope: text(cap.scope), sourceKey,
      rawXmlHash: item.rawXmlHash || null, normalizedAt
    },
    alertInfo: {
      infoId, alertId, language, category: text(asArray(info.category)[0]), event: text(info.event),
      responseType: text(asArray(info.responseType)[0]), audience: text(info.audience), urgency: text(info.urgency),
      severity: text(info.severity), certainty: text(info.certainty), effectiveAt: text(info.effective),
      onsetAt: text(info.onset), expiresAt: text(info.expires), headline, description, instruction
    },
    alertAreas,
    alertGeometry,
    alertGeocodes,
    alertParameters,
    alertResources,
    sourceMetadata: {
      sourceKey, rawSourceId: sourceKey, sourceName: source.sourceName || source.name || null,
      sourceUrl, official, city
    },
    verificationMetadata: {
      verificationId: digest([infoId, "verification"]), infoId, alertId, verificationStatus: "unverified",
      confidence: null, verifiedAt: null, expiresAt: text(info.expires), cityMatch,
      sourceStatus: official ? "official-unverified" : "unofficial", validationFailures: null
    },
    displayModel: {
      displayId: infoId, infoId, alertId, city, riskScore: null, riskLabel: null, event: text(info.event), headline, description,
      instruction, areaDescription, source: sourceKey, sourceName: source.sourceName || source.name || null, sourceUrl,
      sentAt: text(cap.sent), expiresAt: text(info.expires), severity: text(info.severity),
      urgency: text(info.urgency), certainty: text(info.certainty), official,
      verificationStatus: "unverified", confidence: null
    }
  });
}

function normalizeFeedItem(item, options) {
  const cap = item && item.cap;
  if (!cap || typeof cap !== "object") return [];
  const infos = asArray(cap.info);
  return (infos.length ? infos : [{}]).map((info, index) => normalizeInfo(cap, info || {}, item, options, index));
}

function normalizeCapAlerts(input, sourceConfig = {}) {
  if (input === null || input === undefined) return [];
  const options = normalizationOptions(sourceConfig);
  if (Array.isArray(input.items)) return input.items.flatMap((item) => normalizeFeedItem(item, options));
  if (Array.isArray(input)) return input.flatMap((item) => normalizeFeedItem(item && item.cap !== undefined ? item : { cap: item }, options));
  return normalizeFeedItem(input.cap !== undefined ? input : { cap: input }, options);
}

function normalizeCapAlert(input, sourceConfig = {}) {
  return normalizeCapAlerts(input, sourceConfig)[0] || createCap4fBundle();
}

module.exports = {
  cityMatchFor,
  normalizeCapAlert,
  normalizeCapAlerts,
  normalizationOptions,
  toCap4fStore: createCap4fStore
};
