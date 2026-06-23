(function (global) {
  "use strict";

  global.ESC_CONFIG = Object.assign({
    USE_DEMO_DATA: false,
    ALLOW_STALE_FALLBACK: false,
    ENABLE_AI_SUMMARY: false,
    AI_MAX_TOKENS: 2048,
    AI_TIMEOUT_MS: 8000,
    AI_MAX_RESPONSE_CHARS: 12000,
    AI_SUMMARY_MAX_PROMPT_CHARS: 700,
    AI_SUMMARY_MAX_RESPONSE_CHARS: 280,
    REQUIRE_VALIDATED_SOURCES: true,
    ALLOW_AI_TO_SET_RISK: false,
    ENABLE_FIRESTORE_CACHE: false,
    FIRESTORE_CACHE_ENABLED: true,
    FIRESTORE_COST_SAFE_MODE: true,
    MAX_CAP_HISTORY_HOURS: 72,
    WRITE_ONLY_ON_CHANGE: true,
    FIREBASE_COST_SAFE_MODE: true,
    FIREBASE_COST_SAFE_MESSAGE: "Cost-safe mode active. Verify official sources before travel.",
    FIREBASE_PROJECT_ID: "",
    FIREBASE_API_KEY: "",
    FIRESTORE_DATABASE_ID: "(default)",
    FIRESTORE_COLLECTION: "advisories",
    ENVIRONMENT: "production"
  }, global.ESC_CONFIG || {});
}(window));
