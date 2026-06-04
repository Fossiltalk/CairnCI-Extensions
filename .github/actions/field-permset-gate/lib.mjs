// Field permission-set governance gate — pure, side-effect-free helpers.
//
// These functions never touch git, the filesystem, or process state, so they
// can be unit-tested directly (see lib.test.mjs). The orchestration that does
// have side effects (git diffs, reading files, annotations, process.exit) lives
// in index.mjs, which imports from here.

export const bool = (v) => v === true || String(v).toLowerCase() === "true";

// Treat empty/unset inputs as "not provided" so the precedence chain works.
export const inBool = (v) => (v === undefined || v === "" ? undefined : bool(v));
export const inStr = (v) => (v === undefined || v === "" ? undefined : v);
export const inJson = (v) => (v === undefined || String(v).trim() === "" ? undefined : parseJson(v, undefined));

export function parseJson(raw, fallback) {
  if (!raw || !String(raw).trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch (e) {
    console.log(`::warning::Could not parse JSON config: ${e.message}`);
    return fallback;
  }
}

// ---- Config precedence: explicit input > policy file > built-in default ----
export const builtin = {
  sourceDir: "force-app",
  baseRef: "",
  requirePermissionSet: true,
  requiredPermissionSets: [],
  requireDescription: false,
  requireHelpText: false,
  requireDataOwner: false,
  requireFieldUsage: false,
  requireDataSensitivity: false,
  requireCompliance: false,
  forbidBreakingFieldChanges: false,
};

// Resolve the effective config from the action's INPUT_* environment variables
// and an already-parsed policy file object. Precedence per key:
//   explicit input (non-empty) > policy-file value (non-empty) > built-in default.
export function resolveConfig({ env = {}, fileCfg = {} } = {}) {
  const pick = (key, inputVal) => {
    if (inputVal !== undefined) return inputVal;
    if (fileCfg[key] !== undefined && fileCfg[key] !== "") return fileCfg[key];
    return builtin[key];
  };
  return {
    sourceDir: pick("sourceDir", inStr(env.INPUT_SOURCE_DIR)),
    baseRef: pick("baseRef", inStr(env.INPUT_BASE_REF)),
    requirePermissionSet: pick("requirePermissionSet", inBool(env.INPUT_REQUIRE_PERMISSION_SET)),
    requiredPermissionSets: pick("requiredPermissionSets", inJson(env.INPUT_REQUIRED_PERMISSION_SETS)),
    requireDescription: pick("requireDescription", inBool(env.INPUT_REQUIRE_DESCRIPTION)),
    requireHelpText: pick("requireHelpText", inBool(env.INPUT_REQUIRE_HELP_TEXT)),
    requireDataOwner: pick("requireDataOwner", inBool(env.INPUT_REQUIRE_DATA_OWNER)),
    requireFieldUsage: pick("requireFieldUsage", inBool(env.INPUT_REQUIRE_FIELD_USAGE)),
    requireDataSensitivity: pick("requireDataSensitivity", inBool(env.INPUT_REQUIRE_DATA_SENSITIVITY)),
    requireCompliance: pick("requireCompliance", inBool(env.INPUT_REQUIRE_COMPLIANCE)),
    forbidBreakingFieldChanges: pick("forbidBreakingFieldChanges", inBool(env.INPUT_FORBID_BREAKING_FIELD_CHANGES)),
  };
}

// ---- Tiny XML helpers (single-level tag text) ----
export const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1].trim() : "";
};
export const has = (xml, name) => tag(xml, name).length > 0;

// Object API name and field API name from the file path.
export function identify(file) {
  const field = path_basename(file).replace(/\.field-meta\.xml$/i, "");
  const parts = file.split(/[\\/]/);
  const fieldsIdx = parts.lastIndexOf("fields");
  const object = fieldsIdx > 0 ? parts[fieldsIdx - 1] : "UNKNOWN";
  return { object, field, qualified: `${object}.${field}` };
}

// Basename that works for both posix and windows separators (so identify() is
// platform-independent and doesn't need node:path).
function path_basename(file) {
  const parts = file.split(/[\\/]/);
  return parts[parts.length - 1] || "";
}

// Fields that cannot carry field-level security and are legitimately absent
// from permission sets.
export function fieldExemptFromFls(xml) {
  const type = tag(xml, "type");
  if (/^MasterDetail$/i.test(type)) return true;
  if (bool(tag(xml, "required"))) return true;
  return false;
}

// Compare an old/new field definition and return human-readable breaking reasons.
export function breakingReasons(oldXml, newXml) {
  const reasons = [];
  const oType = tag(oldXml, "type");
  const nType = tag(newXml, "type");
  if (oType && nType && oType !== nType) reasons.push(`type changed (${oType} → ${nType})`);

  const num = (xml, name) => {
    const v = parseInt(tag(xml, name), 10);
    return Number.isNaN(v) ? null : v;
  };
  const shrink = (name, label) => {
    const o = num(oldXml, name);
    const n = num(newXml, name);
    if (o !== null && n !== null && n < o) reasons.push(`${label} reduced (${o} → ${n})`);
  };
  shrink("length", "text length");
  shrink("precision", "precision");
  shrink("scale", "scale");

  if (!bool(tag(oldXml, "required")) && bool(tag(newXml, "required"))) {
    reasons.push("field became required");
  }
  return reasons;
}
