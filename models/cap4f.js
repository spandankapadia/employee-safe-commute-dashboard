const ENTITY_FIELDS = Object.freeze({
  alertCore: [
    "alertId", "identifier", "sender", "sentAt", "status", "messageType", "scope",
    "sourceKey", "rawXmlHash", "normalizedAt"
  ],
  alertInfo: [
    "infoId", "alertId", "language", "category", "event", "responseType", "audience",
    "urgency", "severity", "certainty", "effectiveAt", "onsetAt", "expiresAt",
    "headline", "description", "instruction"
  ],
  alertAreas: ["areaId", "infoId", "alertId", "areaDescription", "altitude", "ceiling"],
  alertGeometry: ["geometryId", "areaId", "infoId", "alertId", "geometryType", "geometryValue"],
  alertGeocodes: ["geocodeId", "areaId", "infoId", "alertId", "valueName", "value"],
  alertParameters: ["parameterId", "infoId", "alertId", "valueName", "value"],
  alertResources: [
    "resourceId", "infoId", "alertId", "resourceDescription", "mimeType", "size",
    "uri", "digest"
  ],
  sourceMetadata: ["sourceKey", "rawSourceId", "sourceName", "sourceUrl", "official", "city"],
  verificationMetadata: [
    "verificationId", "infoId", "alertId", "verificationStatus", "confidence", "verifiedAt",
    "expiresAt", "cityMatch", "sourceStatus", "validationFailures"
  ],
  displayModel: [
    "displayId", "infoId", "alertId", "city", "riskScore", "riskLevel", "riskLabel", "riskReason",
    "severityWeight", "urgencyWeight", "certaintyWeight", "scoredAt", "event", "headline",
    "description", "instruction", "areaDescription", "source", "sourceName", "sourceUrl", "sentAt",
    "expiresAt", "severity", "urgency", "certainty", "official", "verificationStatus",
    "confidence"
  ]
});

function valueOrNull(value) {
  return value === undefined || value === null || value === "" ? null : value;
}

function createEntity(type, input = {}) {
  const fields = ENTITY_FIELDS[type];
  if (!fields) throw new TypeError(`Unknown CAP entity type: ${type}`);
  return fields.reduce((row, field) => {
    row[field] = valueOrNull(input[field]);
    return row;
  }, {});
}

function createCap4fBundle(input = {}) {
  return {
    alertCore: createEntity("alertCore", input.alertCore),
    alertInfo: createEntity("alertInfo", input.alertInfo),
    alertAreas: (input.alertAreas || []).map((row) => createEntity("alertAreas", row)),
    alertGeometry: (input.alertGeometry || []).map((row) => createEntity("alertGeometry", row)),
    alertGeocodes: (input.alertGeocodes || []).map((row) => createEntity("alertGeocodes", row)),
    alertParameters: (input.alertParameters || []).map((row) => createEntity("alertParameters", row)),
    alertResources: (input.alertResources || []).map((row) => createEntity("alertResources", row)),
    sourceMetadata: createEntity("sourceMetadata", input.sourceMetadata),
    verificationMetadata: createEntity("verificationMetadata", input.verificationMetadata),
    displayModel: createEntity("displayModel", input.displayModel)
  };
}

function createCap4fStore(bundles = []) {
  const store = Object.keys(ENTITY_FIELDS).reduce((result, type) => {
    result[type] = [];
    return result;
  }, {});
  const seen = Object.keys(ENTITY_FIELDS).reduce((result, type) => {
    result[type] = new Set();
    return result;
  }, {});
  const keys = {
    alertCore: "alertId", alertInfo: "infoId", alertAreas: "areaId", alertGeometry: "geometryId",
    alertGeocodes: "geocodeId", alertParameters: "parameterId", alertResources: "resourceId",
    sourceMetadata: "sourceKey", verificationMetadata: "verificationId", displayModel: "displayId"
  };

  function add(type, row) {
    const clean = createEntity(type, row);
    const key = clean[keys[type]];
    if (key && seen[type].has(key)) return;
    if (key) seen[type].add(key);
    store[type].push(clean);
  }

  (Array.isArray(bundles) ? bundles : []).forEach((input) => {
    const bundle = createCap4fBundle(input);
    add("alertCore", bundle.alertCore);
    add("alertInfo", bundle.alertInfo);
    bundle.alertAreas.forEach((row) => add("alertAreas", row));
    bundle.alertGeometry.forEach((row) => add("alertGeometry", row));
    bundle.alertGeocodes.forEach((row) => add("alertGeocodes", row));
    bundle.alertParameters.forEach((row) => add("alertParameters", row));
    bundle.alertResources.forEach((row) => add("alertResources", row));
    add("sourceMetadata", bundle.sourceMetadata);
    add("verificationMetadata", bundle.verificationMetadata);
    add("displayModel", bundle.displayModel);
  });
  return store;
}

module.exports = { ENTITY_FIELDS, createEntity, createCap4fBundle, createCap4fStore };
