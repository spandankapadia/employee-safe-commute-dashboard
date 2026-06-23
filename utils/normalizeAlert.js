const DEFAULT_WINDOW_MINUTES = 15;
const { applySeverityModel } = require("./severityModel");

const EVENT_TYPE_ALIASES = new Map([
  ["flood", "waterlogging"],
  ["flooding", "waterlogging"],
  ["water logging", "waterlogging"],
  ["water-logging", "waterlogging"],
  ["waterlogged", "waterlogging"],
  ["traffic jam", "traffic"],
  ["congestion", "traffic"],
  ["road traffic", "traffic"],
  ["rail delay", "rail-delay"],
  ["rail-delay", "rail-delay"],
  ["train delay", "rail-delay"],
  ["train-delay", "rail-delay"],
  ["local train delay", "rail-delay"],
  ["metro delay", "metro-delay"],
  ["metro-delay", "metro-delay"],
  ["subway delay", "metro-delay"],
  ["thunderstorm", "storm"],
  ["storm", "storm"],
  ["heavy rain", "storm"],
  ["rain alert", "storm"],
  ["road closure", "closure"],
  ["closure", "closure"],
  ["closed", "closure"],
  ["route closed", "closure"]
]);

const ALERT_COLLECTION_TYPES = {
  weather_alerts: "weather",
  traffic_alerts: "traffic",
  transport_alerts: "transport",
  train_alerts: "transport",
  metro_alerts: "transport",
  ticker_alerts: "ticker",
  social_updates: "social",
  safety_tips: "safety",
  route_alerts: "route",
  ai_alerts: "ai",
  ai_summaries: "ai",
  waterlogging: "waterlogging"
};

const LOCATION_ALIASES = new Map([
  ["cst", "csmt"],
  ["c s m t", "csmt"],
  ["chhatrapati shivaji maharaj terminus", "csmt"],
  ["vt", "csmt"],
  ["elphinstone road", "prabhadevi"],
  ["elphinstone rd", "prabhadevi"],
  ["lower parel station", "lower parel"],
  ["hindmata junction", "hindmata"],
  ["andheri subway", "andheri subway"],
  ["milan subway", "milan subway"],
  ["minto road underpass", "minto road"],
  ["minto bridge", "minto road"],
  ["airport express line", "airport express"],
  ["namma metro purple line", "purple line"],
  ["purple metro line", "purple line"],
  ["orr", "outer ring road"],
  ["outer ring rd", "outer ring road"],
  ["silk board junction", "silk board"],
  ["bellandur lake overflow zone", "bellandur"]
]);

const SEVERITY_RANK = {
  green: 1,
  amber: 2,
  red: 3
};

function asText(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function stripMarkup(value) {
  return asText(value).replace(/<[^>]*>/g, " ");
}

function removePunctuation(value) {
  return asText(value)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeLocation(value) {
  const clean = removePunctuation(value);
  return LOCATION_ALIASES.get(clean) || clean || "unknown";
}

function normalizeEventType(value) {
  const clean = removePunctuation(value);
  if (EVENT_TYPE_ALIASES.has(clean)) return EVENT_TYPE_ALIASES.get(clean);
  if (/water|flood/.test(clean)) return "waterlogging";
  if (/traffic|congestion|jam/.test(clean)) return "traffic";
  if (/rail|train|local/.test(clean) && /delay|late|disrupt/.test(clean)) return "rail-delay";
  if (/metro|subway/.test(clean) && /delay|late|disrupt/.test(clean)) return "metro-delay";
  if (/storm|rain|thunder|wind/.test(clean)) return "storm";
  if (/clos|shut|block/.test(clean)) return "closure";
  return clean.replace(/\s+/g, "-") || "advisory";
}

function normalizeSeverity(value) {
  const clean = removePunctuation(value);
  if (/red|high|severe|critical|closed|closure/.test(clean)) return "red";
  if (/amber|orange|yellow|medium|moderate|delay|caution/.test(clean)) return "amber";
  if (/green|low|normal|clear|ok/.test(clean)) return "green";
  return "amber";
}

function floodClassificationFor(alert) {
  const text = removePunctuation([
    alert.eventType,
    alert.message,
    alert.locationName,
    alert.evidenceType,
    alert.confidence,
    alert.sourceFreshness,
    alert.verificationStatus,
    alert.status
  ].join(" "));
  if (!/flood|waterlog/.test(text)) return "";
  if (/fallback|demo|mock|sample/.test(text)) return "fallback/demo estimate";
  if (/historical|hotspot|flood prone|floodprone|prone location|known flood/.test(text)) return "historical flood-prone location";
  if (/confirmed|verified|official|live|active|reported|ongoing/.test(text) && !/risk|possible|likely|may|watch/.test(text)) return "confirmed live flooding";
  if (/confirmed|verified|official|live|active|reported|ongoing/.test(text) && /(flooding|waterlogging).*(reported|active|ongoing)|(reported|active|ongoing).*(flooding|waterlogging)|active flooding|live flooding/.test(text)) return "confirmed live flooding";
  if (/rain|risk|possible|likely|may|watch|warning|signal|forecast|source/.test(text)) return "likely risk from rain/source signals";
  return "fallback/demo estimate";
}

function parseTime(value) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? time : null;
}

function roundTimestampToWindow(value, windowMinutes = DEFAULT_WINDOW_MINUTES) {
  const time = parseTime(value);
  if (time === null) return "unknown-time";
  const windowMs = Math.max(1, Number(windowMinutes) || DEFAULT_WINDOW_MINUTES) * 60 * 1000;
  return new Date(Math.floor(time / windowMs) * windowMs).toISOString();
}

function inferLocation(alert) {
  return alert.locationName || alert.location || alert.route || alert.name || alert.area || alert.station || alert.line || "";
}

function inferEventType(alert) {
  return alert.eventType || alert.category || alert.type || alert.alertType || alert.domain || "";
}

function inferMessage(alert) {
  if (typeof alert === "string") return stripMarkup(alert).replace(/\s+/g, " ").trim();
  return stripMarkup(alert.message || alert.text || alert.content || alert.note || alert.advisory || alert.title || "").replace(/\s+/g, " ").trim();
}

function dedupeKeyFor(normalizedLocation, eventType, timeWindow) {
  return [normalizedLocation, eventType, timeWindow].join("|");
}

function normalizeAlert(input = {}, options = {}) {
  const alert = typeof input === "object" && input !== null ? input : { message: input };
  const publishedAt = asText(alert.publishedAt || alert.timestamp || alert.time || options.publishedAt || "");
  const verifiedAt = asText(alert.verifiedAt || options.verifiedAt || "");
  const locationName = asText(inferLocation(alert) || options.locationName || "");
  const normalizedLocation = normalizeLocation(alert.normalizedLocation || locationName || options.locationName || options.city || "");
  const eventType = normalizeEventType(inferEventType(alert) || options.eventType || inferMessage(alert));
  const timeWindow = asText(alert.timeWindow || options.timeWindow || roundTimestampToWindow(publishedAt || verifiedAt, options.windowMinutes));
  const dedupeKey = dedupeKeyFor(normalizedLocation, eventType, timeWindow);

  return applySeverityModel({
    id: asText(alert.id || alert.alertId || dedupeKey),
    city: asText(alert.city || options.city || "Unknown"),
    locationName,
    normalizedLocation,
    eventType,
    severity: normalizeSeverity(alert.severity || alert.sev || alert.risk || alert.priority || options.severity || ""),
    sourceId: asText(alert.sourceId || options.sourceId || ""),
    sourceName: asText(alert.sourceName || alert.handle || options.sourceName || ""),
    sourceUrl: asText(alert.sourceUrl || alert.officialUrl || options.sourceUrl || ""),
    sourceType: asText(alert.sourceType || options.sourceType || ""),
    message: inferMessage(alert),
    publishedAt,
    verifiedAt,
    lastSeenAt: asText(alert.lastSeenAt || alert.seenAt || options.lastSeenAt || verifiedAt || publishedAt || ""),
    evidenceType: asText(alert.evidenceType || options.evidenceType || ""),
    confidence: asText(alert.confidence || options.confidence || ""),
    confidenceReason: asText(alert.confidenceReason || options.confidenceReason || ""),
    sourceCount: alert.sourceCount || options.sourceCount || "",
    isOfficialSource: alert.isOfficialSource === true || options.isOfficialSource === true,
    status: asText(alert.status || options.status || ""),
    sourceStatus: asText(alert.sourceStatus || options.sourceStatus || ""),
    sourceFreshness: asText(alert.sourceFreshness || options.sourceFreshness || ""),
    verificationStatus: asText(alert.verificationStatus || options.verificationStatus || ""),
    floodClassification: asText(alert.floodClassification || options.floodClassification || "")
      || floodClassificationFor({
        eventType,
        message: inferMessage(alert),
        locationName,
        evidenceType: alert.evidenceType || options.evidenceType || "",
        confidence: alert.confidence || options.confidence || "",
        sourceFreshness: alert.sourceFreshness || options.sourceFreshness || "",
        verificationStatus: alert.verificationStatus || options.verificationStatus || "",
        status: alert.status || options.status || ""
      }),
    timeWindow,
    dedupeKey
  }, options);
}

function normalizeAlerts(alerts = [], options = {}) {
  return (Array.isArray(alerts) ? alerts : []).map((alert) => normalizeAlert(alert, options));
}

function normalizeAlertCollections(data = {}, options = {}) {
  const output = Object.assign({}, data);
  Object.entries(ALERT_COLLECTION_TYPES).forEach(([key, eventType]) => {
    if (Array.isArray(output[key])) {
      output[key] = normalizeAlerts(output[key], Object.assign({}, options, { eventType }));
    }
  });
  if (output.navi_mumbai && Array.isArray(output.navi_mumbai.alerts)) {
    output.navi_mumbai = Object.assign({}, output.navi_mumbai, {
      alerts: normalizeAlerts(output.navi_mumbai.alerts, Object.assign({}, options, { eventType: "traffic" }))
    });
  }
  return output;
}

module.exports = {
  ALERT_COLLECTION_TYPES,
  DEFAULT_WINDOW_MINUTES,
  SEVERITY_RANK,
  dedupeKeyFor,
  floodClassificationFor,
  normalizeAlert,
  normalizeAlertCollections,
  normalizeAlerts,
  normalizeEventType,
  normalizeLocation,
  normalizeSeverity,
  removePunctuation,
  roundTimestampToWindow
};
