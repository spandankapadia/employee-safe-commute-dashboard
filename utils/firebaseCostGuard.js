const DEFAULT_DAILY_READ_LIMIT = 40000;
const DEFAULT_DAILY_WRITE_LIMIT = 15000;
const DEFAULT_DAILY_REFRESH_LIMIT = 144;
const DEFAULT_THRESHOLD_RATIO = 0.85;

function env(name, fallback = "") {
  return process.env[name] || fallback;
}

function boolEnv(name, fallback = false) {
  const value = String(env(name, fallback ? "true" : "false")).trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

function numberEnv(name, fallback) {
  const value = Number(env(name, String(fallback)));
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function costGuardConfig(overrides = {}) {
  return {
    freeTierSafeMode: Object.prototype.hasOwnProperty.call(overrides, "freeTierSafeMode")
      ? overrides.freeTierSafeMode === true
      : boolEnv("FIRESTORE_COST_SAFE_MODE", boolEnv("FIREBASE_COST_SAFE_MODE", true)),
    emergencyOverride: Object.prototype.hasOwnProperty.call(overrides, "emergencyOverride")
      ? overrides.emergencyOverride === true
      : boolEnv("FIREBASE_COST_EMERGENCY_OVERRIDE", false),
    dailyReadLimit: Number(overrides.dailyReadLimit ?? numberEnv("FIREBASE_DAILY_READ_LIMIT", DEFAULT_DAILY_READ_LIMIT)),
    dailyWriteLimit: Number(overrides.dailyWriteLimit ?? numberEnv("FIREBASE_DAILY_WRITE_LIMIT", DEFAULT_DAILY_WRITE_LIMIT)),
    dailyRefreshLimit: Number(overrides.dailyRefreshLimit ?? numberEnv("FIREBASE_DAILY_REFRESH_LIMIT", DEFAULT_DAILY_REFRESH_LIMIT)),
    thresholdRatio: Number(overrides.thresholdRatio ?? numberEnv("FIREBASE_COST_THRESHOLD_RATIO", DEFAULT_THRESHOLD_RATIO))
  };
}

function usageSnapshot(input = {}) {
  return {
    dailyEstimatedReads: Number(input.dailyEstimatedReads ?? numberEnv("FIREBASE_DAILY_ESTIMATED_READS", 0)),
    dailyEstimatedWrites: Number(input.dailyEstimatedWrites ?? numberEnv("FIREBASE_DAILY_ESTIMATED_WRITES", 0)),
    dailyBackendRefreshCount: Number(input.dailyBackendRefreshCount ?? numberEnv("FIREBASE_DAILY_BACKEND_REFRESH_COUNT", 0))
  };
}

function operationEstimate(input = {}) {
  return {
    reads: Number(input.reads ?? 0),
    writes: Number(input.writes ?? 0),
    refreshes: Number(input.refreshes ?? 0),
    critical: input.critical === true,
    operationName: input.operationName || "firebase-operation"
  };
}

function projectedUsage(usage, operation) {
  return {
    dailyEstimatedReads: usage.dailyEstimatedReads + operation.reads,
    dailyEstimatedWrites: usage.dailyEstimatedWrites + operation.writes,
    dailyBackendRefreshCount: usage.dailyBackendRefreshCount + operation.refreshes
  };
}

function ratio(value, limit) {
  if (!Number.isFinite(limit) || limit <= 0) return 1;
  return value / limit;
}

function limitChecks(projected, config) {
  return [
    {
      key: "dailyEstimatedReads",
      label: "daily estimated reads",
      value: projected.dailyEstimatedReads,
      limit: config.dailyReadLimit,
      ratio: ratio(projected.dailyEstimatedReads, config.dailyReadLimit)
    },
    {
      key: "dailyEstimatedWrites",
      label: "daily estimated writes",
      value: projected.dailyEstimatedWrites,
      limit: config.dailyWriteLimit,
      ratio: ratio(projected.dailyEstimatedWrites, config.dailyWriteLimit)
    },
    {
      key: "dailyBackendRefreshCount",
      label: "daily backend refresh count",
      value: projected.dailyBackendRefreshCount,
      limit: config.dailyRefreshLimit,
      ratio: ratio(projected.dailyBackendRefreshCount, config.dailyRefreshLimit)
    }
  ];
}

function evaluateFirebaseCostGuard(options = {}) {
  const config = costGuardConfig(options.config || {});
  const usage = usageSnapshot(options.usage || {});
  const operation = operationEstimate(options.operation || {});
  const projected = projectedUsage(usage, operation);
  const checks = limitChecks(projected, config);
  const atOrOverLimit = checks.filter((check) => check.ratio >= 1);
  const nearLimit = checks.filter((check) => check.ratio >= config.thresholdRatio);
  const shouldGuard = config.freeTierSafeMode && !config.emergencyOverride;
  const shouldBlock = shouldGuard && !operation.critical && nearLimit.length > 0;

  return {
    allowed: !shouldBlock,
    blocked: shouldBlock,
    freeTierSafeMode: config.freeTierSafeMode,
    emergencyOverride: config.emergencyOverride,
    operationName: operation.operationName,
    operationCritical: operation.critical,
    reason: shouldBlock
      ? "Firebase cost-safe mode is active and projected usage is near or over a configured safe limit."
      : "Firebase operation is within configured cost guard limits.",
    userMessage: shouldBlock
      ? "Cost-safe mode active. Verify official sources before travel."
      : "",
    usage,
    projectedUsage: projected,
    limits: {
      dailyReadLimit: config.dailyReadLimit,
      dailyWriteLimit: config.dailyWriteLimit,
      dailyRefreshLimit: config.dailyRefreshLimit,
      thresholdRatio: config.thresholdRatio
    },
    nearLimit,
    atOrOverLimit
  };
}

function assertFirebaseOperationAllowed(options = {}) {
  const result = evaluateFirebaseCostGuard(options);
  if (result.blocked) {
    const error = new Error(result.reason);
    error.code = "FIREBASE_COST_GUARD_BLOCKED";
    error.costGuard = result;
    throw error;
  }
  return result;
}

function costGuardResponse(options = {}) {
  const result = evaluateFirebaseCostGuard(options);
  return {
    ok: result.allowed,
    status: result.allowed ? "allowed" : "cost-safe-mode",
    costGuard: result,
    message: result.userMessage || result.reason
  };
}

module.exports = {
  DEFAULT_DAILY_READ_LIMIT,
  DEFAULT_DAILY_WRITE_LIMIT,
  DEFAULT_DAILY_REFRESH_LIMIT,
  DEFAULT_THRESHOLD_RATIO,
  assertFirebaseOperationAllowed,
  costGuardConfig,
  costGuardResponse,
  evaluateFirebaseCostGuard,
  operationEstimate,
  usageSnapshot
};
