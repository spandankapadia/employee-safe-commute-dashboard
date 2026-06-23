export function summarizeSourceFreshness(sourceHealth) {
  if (!sourceHealth) {
    return {
      status: "unavailable",
      confidenceLevel: "low",
      message: "Source health is unavailable."
    };
  }

  return {
    status: sourceHealth.advisoryStatus || "unavailable",
    confidenceLevel: sourceHealth.confidenceLevel || "low",
    message: sourceHealth.warning || ""
  };
}

export function getSourceFreshness() {
  const health = window.SourceHealth || null;
  return health ? summarizeSourceFreshness(health) : summarizeSourceFreshness(null);
}
