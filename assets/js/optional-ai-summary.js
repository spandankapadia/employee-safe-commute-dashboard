(function (global) {
  "use strict";

  var SECTION_SCHEMAS = {
    weatherSummary: {
      label: "Weather summary",
      fields: ["summaryText", "advisoryText", "sourceNote", "confidenceNote"],
      prompt: "Return plain text only. Summarize weather risk without HTML, links, buttons, or markup. Do not set commute risk. Do not claim any source was verified."
    },
    trafficSummary: {
      label: "Traffic summary",
      fields: ["summaryText", "advisoryText", "sourceNote", "confidenceNote"],
      prompt: "Return plain text only. Summarize traffic disruption without HTML, links, buttons, or markup. Do not set commute risk. Do not claim any source was verified."
    },
    transportSummary: {
      label: "Transport summary",
      fields: ["summaryText", "advisoryText", "sourceNote", "confidenceNote"],
      prompt: "Return plain text only. Summarize public transport without HTML, links, buttons, or markup. Do not set commute risk. Do not claim any source was verified."
    },
    emergencySummary: {
      label: "Emergency summary",
      fields: ["summaryText", "advisoryText", "sourceNote", "confidenceNote"],
      prompt: "Return plain text only. Summarize emergency alerts without HTML, links, buttons, or markup. Do not set commute risk. Do not claim any source was verified."
    },
    sourceHealthSummary: {
      label: "Source health summary",
      fields: ["summaryText", "advisoryText", "sourceNote", "confidenceNote"],
      prompt: "Return plain text only. Summarize source freshness without HTML, links, buttons, or markup. Do not set commute risk. Do not claim any source was verified."
    },
    employeeAdvisorySummary: {
      label: "Employee advisory summary",
      fields: ["summaryText", "advisoryText", "sourceNote", "confidenceNote"],
      prompt: "Return plain text only. Summarize employee guidance from validated source status and local risk. Do not change risk. Do not claim any source was verified."
    }
  };

  var AI_RESPONSE_SCHEMA = {
    type: "object",
    required: ["summaryText", "advisoryText", "sourceNote", "confidenceNote"],
    properties: {
      summaryText: { type: "string", maxLength: 220 },
      advisoryText: { type: "string", maxLength: 260 },
      sourceNote: { type: "string", maxLength: 160 },
      confidenceNote: { type: "string", maxLength: 120 }
    },
    additionalProperties: false
  };

  function isEnabled() {
    return global.ESC_CONFIG && global.ESC_CONFIG.ENABLE_AI_SUMMARY === true;
  }

  function maxPromptChars() {
    return Number(global.ESC_CONFIG && global.ESC_CONFIG.AI_SUMMARY_MAX_PROMPT_CHARS) || 700;
  }

  function maxResponseChars() {
    return Number(global.ESC_CONFIG && global.ESC_CONFIG.AI_SUMMARY_MAX_RESPONSE_CHARS) || 280;
  }

  function maxRawResponseChars() {
    return Number(global.ESC_CONFIG && global.ESC_CONFIG.AI_MAX_RESPONSE_CHARS) || 12000;
  }

  function timeoutMs() {
    return Number(global.ESC_CONFIG && global.ESC_CONFIG.AI_TIMEOUT_MS) || 8000;
  }

  function maxTokens() {
    return Number(global.ESC_CONFIG && global.ESC_CONFIG.AI_MAX_TOKENS) || 2048;
  }

  function truncate(value, limit) {
    var text = String(value || "").replace(/\s+/g, " ").trim();
    return text.length > limit ? text.slice(0, Math.max(0, limit - 1)).trim() + "..." : text;
  }

  function escapeHtml(value) {
    return global.SafeRender.escapeText(value);
  }

  function compactSources(sources) {
    var verified = global.SourceVerification ? global.SourceVerification.verifySources(sources || []) : sources || [];
    return verified.map(function (source) {
      return {
        sourceId: source.sourceId || "",
        sourceName: source.sourceName || "",
        sourceType: source.sourceType,
        status: source.status,
        verificationStatus: source.verificationStatus || "unverified",
        confidenceLevel: source.confidenceLevel,
        lastSuccessfulFetch: source.lastSuccessfulFetch || "",
        errorMessage: truncate(source.errorMessage || "", 120)
      };
    });
  }

  function hasVerificationClaim(value) {
    return /\b(source verified|sources verified|verified by|officially checked|checked official|checked by ai|confirmed by ai|ai verified|claude verified|chatgpt verified)\b/i.test(String(value || ""));
  }

  function buildSectionPrompt(sectionName, context, sources, risk, assessment) {
    var schema = SECTION_SCHEMAS[sectionName];
    if (!schema) return "";
    return truncate(JSON.stringify({
      section: sectionName,
      city: context.city,
      localRisk: risk && risk.riskLevel || "unavailable",
      advisoryStatus: assessment && assessment.advisoryStatus || "unavailable",
      confidenceLevel: assessment && assessment.confidenceLevel || "low",
      sectionInstruction: schema.prompt,
      maxTokens: maxTokens(),
      maxOutputChars: maxResponseChars(),
      requiredShape: { summaryText: "short string", advisoryText: "short string", sourceNote: "short string", confidenceNote: "short string" },
      disallowedContent: ["HTML", "links", "buttons", "script tags", "inline event handlers", "style attributes"],
      registryPolicy: "Official source verification is handled only by the app source registry. AI must not create, verify, or mark official sources.",
      sourceStatuses: compactSources(sources)
    }), maxPromptChars());
  }

  function buildRetryPrompt(sectionName, context, risk, assessment) {
    var schema = SECTION_SCHEMAS[sectionName];
    if (!schema) return "";
    return truncate(JSON.stringify({
      section: sectionName,
      city: context.city,
      localRisk: risk && risk.riskLevel || "unavailable",
      advisoryStatus: assessment && assessment.advisoryStatus || "unavailable",
      instruction: schema.prompt,
      requiredShape: { summaryText: "short string", advisoryText: "short string", sourceNote: "short string", confidenceNote: "short string" },
      registryPolicy: "AI must not create, verify, or mark official sources.",
      maxOutputChars: maxResponseChars()
    }), Math.min(360, maxPromptChars()));
  }

  function hasCompleteJsonObject(raw) {
    var text = String(raw || "").trim();
    var depth = 0;
    var inString = false;
    var escaped = false;
    var started = false;
    if (!text || text[0] !== "{" || text[text.length - 1] !== "}") return false;
    for (var i = 0; i < text.length; i += 1) {
      var ch = text[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = inString;
        continue;
      }
      if (ch === "\"") {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === "{") {
        depth += 1;
        started = true;
      }
      if (ch === "}") depth -= 1;
      if (depth < 0) return false;
      if (depth === 0 && started && i < text.length - 1) return false;
    }
    return started && depth === 0 && !inString;
  }

  function parseResponse(sectionName, raw) {
    if (raw && typeof raw === "object") return validateSection(sectionName, raw);
    var text = String(raw || "").trim();
    if (text.length > maxRawResponseChars()) {
      return {
        section: sectionName,
        label: SECTION_SCHEMAS[sectionName] ? SECTION_SCHEMAS[sectionName].label : sectionName,
        status: "unavailable",
        errorMessage: "AI summary unavailable: response exceeded the configured size limit."
      };
    }
    if (!hasCompleteJsonObject(text)) {
      return {
        section: sectionName,
        label: SECTION_SCHEMAS[sectionName] ? SECTION_SCHEMAS[sectionName].label : sectionName,
        status: "unavailable",
        errorMessage: "AI summary unavailable: response was incomplete or truncated."
      };
    }
    try {
      return validateSection(sectionName, JSON.parse(text));
    } catch (error) {
      return {
        section: sectionName,
        label: SECTION_SCHEMAS[sectionName] ? SECTION_SCHEMAS[sectionName].label : sectionName,
        status: "unavailable",
        errorMessage: "AI summary unavailable: response was not valid JSON."
      };
    }
  }

  function validateSection(sectionName, value) {
    var schema = SECTION_SCHEMAS[sectionName];
    if (!schema) {
      return { section: sectionName, label: sectionName, status: "unavailable", errorMessage: "Unknown AI summary section." };
    }
    if (!value || typeof value !== "object") {
      return { section: sectionName, label: schema.label, status: "unavailable", errorMessage: "AI summary response was missing or malformed." };
    }
    if (global.ESC_CONFIG && global.ESC_CONFIG.REQUIRE_VALIDATED_SOURCES === true) {
      var extra = Object.keys(value).filter(function (key) {
        return !Object.prototype.hasOwnProperty.call(AI_RESPONSE_SCHEMA.properties, key);
      });
      if (extra.length) {
        return {
          section: sectionName,
          label: schema.label,
          status: "unavailable",
          errorMessage: "AI summary validation failed. Unexpected fields: " + extra.join(", ")
        };
      }
    }
    var missing = schema.fields.filter(function (field) {
      return typeof value[field] !== "string" || !value[field].trim();
    });
    if (missing.length) {
      return {
        section: sectionName,
        label: schema.label,
        status: "unavailable",
        errorMessage: "AI summary validation failed. Missing: " + missing.join(", ")
      };
    }
    var unsafe = schema.fields.some(function (field) {
      return !global.SafeRender.isSafeText(value[field]);
    });
    if (unsafe) {
      return {
        section: sectionName,
        label: schema.label,
        status: "unavailable",
        errorMessage: global.SafeRender.FALLBACK_TEXT
      };
    }
    var verificationClaim = schema.fields.some(function (field) {
      return hasVerificationClaim(value[field]);
    });
    if (verificationClaim) {
      return {
        section: sectionName,
        label: schema.label,
        status: "unavailable",
        errorMessage: "AI summary validation failed. Official source verification can only come from the source registry."
      };
    }
    var tooLong = schema.fields.some(function (field) {
      return value[field].length > AI_RESPONSE_SCHEMA.properties[field].maxLength;
    });
    if (tooLong) {
      return {
        section: sectionName,
        label: schema.label,
        status: "unavailable",
        errorMessage: "AI summary validation failed. Response exceeded section length limits."
      };
    }
    return {
      section: sectionName,
      label: schema.label,
      status: "available",
      summaryText: truncate(value.summaryText, AI_RESPONSE_SCHEMA.properties.summaryText.maxLength),
      advisoryText: truncate(value.advisoryText, AI_RESPONSE_SCHEMA.properties.advisoryText.maxLength),
      sourceNote: truncate(value.sourceNote, AI_RESPONSE_SCHEMA.properties.sourceNote.maxLength),
      confidenceNote: truncate(value.confidenceNote, AI_RESPONSE_SCHEMA.properties.confidenceNote.maxLength)
    };
  }

  function unavailableForTimeout(sectionName) {
    return {
      section: sectionName,
      label: SECTION_SCHEMAS[sectionName] ? SECTION_SCHEMAS[sectionName].label : sectionName,
      status: "unavailable",
      errorMessage: "AI summary unavailable: request timed out. Core dashboard remains available."
    };
  }

  async function requestAndParse(sectionName, request) {
    var provider = global.ESC_CONFIG && global.ESC_CONFIG.AI_SUMMARY_PROVIDER;
    if (!global.RequestManager || typeof global.RequestManager.runWithTimeout !== "function") {
      return {
        section: sectionName,
        label: SECTION_SCHEMAS[sectionName] ? SECTION_SCHEMAS[sectionName].label : sectionName,
        status: "unavailable",
        errorMessage: "AI summary unavailable: request manager is not loaded."
      };
    }
    var managed = await global.RequestManager.runWithTimeout(function (context) {
      return Promise.resolve(provider(Object.assign({}, request, {
        signal: context.signal,
        attempt: context.attempt
      })));
    }, {
      timeoutMs: timeoutMs(),
      critical: false,
      retry: request && request.retry === true,
      requestName: "ai-summary:" + sectionName
    });
    if (!managed.ok) {
      if (managed.status === "timeout") return unavailableForTimeout(sectionName);
      return {
        section: sectionName,
        label: SECTION_SCHEMAS[sectionName] ? SECTION_SCHEMAS[sectionName].label : sectionName,
        status: "unavailable",
        errorMessage: "AI summary failed. Core dashboard remains available."
      };
    }
    return parseResponse(sectionName, managed.value);
  }

  async function summarizeSection(sectionName, context, sources, risk, assessment) {
    if (!isEnabled()) {
      return {
        section: sectionName,
        label: SECTION_SCHEMAS[sectionName] ? SECTION_SCHEMAS[sectionName].label : sectionName,
        status: "disabled",
        errorMessage: "AI summary disabled. Core dashboard uses source adapters and rule-based risk."
      };
    }
    if (!global.ESC_CONFIG || typeof global.ESC_CONFIG.AI_SUMMARY_PROVIDER !== "function") {
      return validateSection(sectionName, null);
    }
    try {
      var result = await requestAndParse(sectionName, {
        section: sectionName,
        prompt: buildSectionPrompt(sectionName, context, sources, risk, assessment),
        maxTokens: maxTokens(),
        maxResponseChars: maxRawResponseChars(),
        responseSchema: AI_RESPONSE_SCHEMA
      });
      if (result.status === "available") return result;
      if (/incomplete|truncated|size limit|valid JSON/i.test(result.errorMessage || "")) {
        var retry = await requestAndParse(sectionName, {
          section: sectionName,
          prompt: buildRetryPrompt(sectionName, context, risk, assessment),
          maxTokens: Math.min(512, maxTokens()),
          maxResponseChars: Math.min(2000, maxRawResponseChars()),
          responseSchema: AI_RESPONSE_SCHEMA,
          retry: true
        });
        return retry.status === "available" ? retry : result;
      }
      return result;
    } catch (error) {
      console.warn("Optional AI summary failed for " + sectionName, error);
      return {
        section: sectionName,
        label: SECTION_SCHEMAS[sectionName] ? SECTION_SCHEMAS[sectionName].label : sectionName,
        status: "unavailable",
        errorMessage: "AI summary failed. Core dashboard remains available."
      };
    }
  }

  async function summarizeSections(context, sources, risk, assessment) {
    var sectionNames = Object.keys(SECTION_SCHEMAS);
    var results = await Promise.allSettled(sectionNames.map(function (name) {
      return summarizeSection(name, context, sources, risk, assessment);
    }));
    return results.map(function (result, index) {
      if (result.status === "fulfilled") return result.value;
      return {
        section: sectionNames[index],
        label: SECTION_SCHEMAS[sectionNames[index]].label,
        status: "unavailable",
        errorMessage: "AI summary section failed independently."
      };
    });
  }

  function renderSummaries(summaries) {
    if (!isEnabled()) return "";
    var rows = (summaries || []).map(function (item) {
      var text = item.status === "available"
        ? "<span>" + escapeHtml(item.summaryText) + "</span><span>" + escapeHtml(item.advisoryText) + "</span><small>" + escapeHtml(item.sourceNote) + " " + escapeHtml(item.confidenceNote) + "</small>"
        : "<span>" + escapeHtml(item.errorMessage || "Generated summary unavailable.") + "</span>";
      return "<div class=\"escd-ai-summary-row escd-ai-summary-" + escapeHtml(item.status) + "\"><strong>" + escapeHtml(item.label) + "</strong>" + text + "</div>";
    }).join("");
    return "<section class=\"escd-ai-summaries\" aria-label=\"Optional generated summaries\"><h2>Generated Summaries</h2><p>Optional generated summaries are section-level only. Core data and commute risk come from validated sources and the local rule-based engine.</p>" + rows + "</section>";
  }

  function appendText(parent, tagName, text, classValue) {
    return global.SafeRender.appendText(parent, tagName, text, classValue);
  }

  function renderSummariesElement(summaries) {
    if (!isEnabled()) return null;
    var section = document.createElement("section");
    section.className = "escd-ai-summaries";
    section.setAttribute("aria-label", "Optional generated summaries");
    appendText(section, "h2", "Generated Summaries");
    appendText(section, "p", "Optional generated summaries are section-level only. Core data and commute risk come from validated sources and the local rule-based engine.");
    (summaries || []).forEach(function (item) {
      var row = document.createElement("div");
      row.className = "escd-ai-summary-row escd-ai-summary-" + item.status;
      appendText(row, "strong", item.label);
      if (item.status === "available") {
        appendText(row, "span", item.summaryText);
        appendText(row, "span", item.advisoryText);
        appendText(row, "small", item.sourceNote);
        appendText(row, "small", item.confidenceNote);
      } else {
        appendText(row, "span", item.errorMessage || "Generated summary unavailable.");
      }
      section.appendChild(row);
    });
    return section;
  }

  async function summarize() {
    return {
      status: isEnabled() ? "section-level-only" : "disabled",
      text: isEnabled()
        ? "AI summaries are available only through bounded section-level requests."
        : "AI summary disabled. Core dashboard uses source adapters and rule-based risk."
    };
  }

  global.OptionalAISummary = {
    SECTION_SCHEMAS: SECTION_SCHEMAS,
    isEnabled: isEnabled,
    buildSectionPrompt: buildSectionPrompt,
    buildRetryPrompt: buildRetryPrompt,
    hasCompleteJsonObject: hasCompleteJsonObject,
    parseResponse: parseResponse,
    validateSection: validateSection,
    summarizeSection: summarizeSection,
    summarizeSections: summarizeSections,
    renderSummariesElement: renderSummariesElement,
    renderSummaries: renderSummaries,
    summarize: summarize
  };
}(window));
