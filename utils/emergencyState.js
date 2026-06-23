const REQUIRED_EMERGENCY_FIELDS = ["id", "message", "severity", "sourceName", "verifiedAt", "expiresAt"];

function parseTime(value) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? time : null;
}

export function validateEmergency(emergency) {
  if (!emergency || typeof emergency !== "object") {
    return { status: "inactive", active: false, warning: false, reason: "No emergency alert." };
  }

  const missing = REQUIRED_EMERGENCY_FIELDS.filter((field) => !emergency[field]);
  if (missing.length) {
    return { status: "unverified", active: false, warning: false, reason: `Missing emergency metadata: ${missing.join(", ")}` };
  }

  const verifiedAt = parseTime(emergency.verifiedAt);
  const expiresAt = parseTime(emergency.expiresAt);
  if (verifiedAt === null) {
    return { status: "unverified", active: false, warning: false, reason: "Emergency verifiedAt is invalid." };
  }
  if (expiresAt === null || Date.now() > expiresAt) {
    return { status: "expired", active: false, warning: false, reason: "Emergency alert is expired." };
  }

  const status = String(emergency.status || emergency.freshness || emergency.verificationStatus || "").toLowerCase();
  if (status === "stale") {
    return { status: "stale", active: false, warning: true, reason: "Emergency source is stale." };
  }
  if (["fresh", "live", "verified", "active"].includes(status)) {
    return { status: "active", active: true, warning: false, reason: "" };
  }
  return { status: "unverified", active: false, warning: false, reason: "Emergency source is not verified." };
}

export function isActiveEmergency(emergency) {
  return validateEmergency(emergency).active;
}
