const CAP_ALERT_FIELDS = Object.freeze([
  "id",
  "source",
  "sourceName",
  "sender",
  "sentAt",
  "effectiveAt",
  "expiresAt",
  "status",
  "messageType",
  "scope",
  "category",
  "event",
  "urgency",
  "severity",
  "certainty",
  "headline",
  "description",
  "instruction",
  "areaDescription",
  "polygon",
  "circle",
  "geocode",
  "sourceUrl",
  "rawXmlHash",
  "rawSourceId",
  "official",
  "city",
  "riskScore",
  "confidence",
  "verificationStatus",
  "normalizedAt",
  "displayHeadline",
  "displayDescription",
  "displayInstruction",
  "displayAreaDescription"
]);

function valueOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  return value;
}

// One normalized CAP alert contract. Missing values remain null; no alert data is inferred here.
function createCapAlert(input = {}) {
  const alert = {};
  CAP_ALERT_FIELDS.forEach((field) => {
    alert[field] = valueOrNull(input[field]);
  });
  return alert;
}

module.exports = {
  CAP_ALERT_FIELDS,
  createCapAlert
};
