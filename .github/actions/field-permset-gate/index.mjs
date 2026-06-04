// Field permission-set governance gate.
//
// Dependency-free: uses Node core + `git` only. Parses the small, flat custom
// field / permission set metadata XML with targeted regexes (sufficient for
// these files — we are not parsing arbitrary XML).
//
// Exit code 1 (with annotations + a job summary) when any newly added custom
// field violates the configured governance rules.
//
// Pure helpers live in lib.mjs (unit-tested); this file holds the side-effecting
// orchestration: git diffs, reading files, annotations, and process.exit.

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import path from "node:path";
import {
  bool,
  parseJson,
  resolveConfig,
  tag,
  has,
  identify,
  fieldExemptFromFls,
  breakingReasons,
} from "./lib.mjs";

// ---- Config precedence: explicit input > policy file > built-in default ----
const policyFile = process.env.INPUT_POLICY_FILE || "";
let fileCfg = {};
if (policyFile && existsSync(policyFile)) {
  fileCfg = parseJson(readFileSync(policyFile, "utf8"), {});
  console.log(`Loaded policy from ${policyFile}`);
}

const cfg = resolveConfig({ env: process.env, fileCfg });

// ---- 1. Find newly added custom field files ----
function addedFieldFiles() {
  const ref = cfg.baseRef && cfg.baseRef !== "origin/" ? cfg.baseRef : "HEAD^";
  let out = "";
  try {
    out = execFileSync(
      "git",
      ["diff", "--name-only", "--diff-filter=A", `${ref}...HEAD`, "--", `${cfg.sourceDir}/**/fields/*.field-meta.xml`],
      { encoding: "utf8" }
    );
  } catch (e) {
    // Fall back to a non-triple-dot diff if the merge base can't be resolved.
    out = execFileSync(
      "git",
      ["diff", "--name-only", "--diff-filter=A", ref, "HEAD", "--", `${cfg.sourceDir}/**/fields/*.field-meta.xml`],
      { encoding: "utf8" }
    );
  }
  return out.split("\n").map((s) => s.trim()).filter(Boolean);
}

// Resolve a single base commit to compare against (the merge base when possible),
// so we can both list modified files and read their previous content.
function baseCommit() {
  const ref = cfg.baseRef && cfg.baseRef !== "origin/" ? cfg.baseRef : "HEAD^";
  try {
    return execFileSync("git", ["merge-base", ref, "HEAD"], { encoding: "utf8" }).trim() || ref;
  } catch {
    return ref;
  }
}

// Field files modified (not added/deleted) between the base and HEAD.
function modifiedFieldFiles(base) {
  try {
    const out = execFileSync(
      "git",
      ["diff", "--name-only", "--diff-filter=M", base, "HEAD", "--", `${cfg.sourceDir}/**/fields/*.field-meta.xml`],
      { encoding: "utf8" }
    );
    return out.split("\n").map((s) => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

// Content of a file at the base commit (empty string if unavailable).
function fileAt(base, file) {
  try {
    return execFileSync("git", ["show", `${base}:${file}`], { encoding: "utf8" });
  } catch {
    return "";
  }
}

// ---- 2. Index field permissions across all permission sets ----
function indexPermissionSets() {
  let files = "";
  try {
    files = execFileSync(
      "git",
      ["ls-files", `${cfg.sourceDir}/**/permissionsets/*.permissionset-meta.xml`],
      { encoding: "utf8" }
    );
  } catch {
    files = "";
  }
  // Map: qualified field -> [{ permissionSet, readable, editable }]
  const grants = new Map();
  for (const f of files.split("\n").map((s) => s.trim()).filter(Boolean)) {
    const psName = path.basename(f).replace(/\.permissionset-meta\.xml$/i, "");
    const xml = readFileSync(f, "utf8");
    const blocks = xml.match(/<fieldPermissions>[\s\S]*?<\/fieldPermissions>/gi) || [];
    for (const b of blocks) {
      const field = tag(b, "field");
      if (!field) continue;
      const entry = { permissionSet: psName, readable: bool(tag(b, "readable")), editable: bool(tag(b, "editable")) };
      if (!grants.has(field)) grants.set(field, []);
      grants.get(field).push(entry);
    }
  }
  return grants;
}

// ---- 3. Evaluate ----
const violations = []; // { file, message }
const addRules = Array.isArray(cfg.requiredPermissionSets) ? cfg.requiredPermissionSets : [];

const files = addedFieldFiles();
const grants = indexPermissionSets();

const attrChecks = [
  ["requireDescription", "description", "Description"],
  ["requireHelpText", "inlineHelpText", "Help Text"],
  ["requireFieldUsage", "businessStatus", "Field Usage"],
  ["requireDataSensitivity", "securityClassification", "Data Sensitivity Level"],
  ["requireCompliance", "complianceGroup", "Compliance Categorization"],
];

for (const file of files) {
  if (!existsSync(file)) continue;
  const xml = readFileSync(file, "utf8");
  const { object, field, qualified } = identify(file);
  const exempt = fieldExemptFromFls(xml);
  const fieldGrants = grants.get(qualified) || [];

  // 3a. At least one permission set.
  if (cfg.requirePermissionSet && !exempt) {
    const granted = fieldGrants.some((g) => g.readable || g.editable);
    if (!granted) {
      violations.push({ file, message: `${qualified} is not granted in any permission set. Add it to at least one permission set (readable/editable).` });
    }
  }

  // 3b. Specific access in specific permission sets.
  for (const rule of addRules) {
    if (!rule || !rule.permissionSet) continue;
    if (Array.isArray(rule.objects) && rule.objects.length && !rule.objects.includes(object)) continue;
    if (exempt) continue;
    const g = fieldGrants.find((x) => x.permissionSet === rule.permissionSet);
    const needEdit = String(rule.access).toLowerCase() === "edit";
    const ok = g && (needEdit ? g.editable : g.readable || g.editable);
    if (!ok) {
      violations.push({ file, message: `${qualified} must be ${needEdit ? "editable" : "readable"} in permission set '${rule.permissionSet}'.` });
    }
  }

  // 3c. Attribute requirements.
  if (cfg.requireDataOwner && !(has(xml, "businessOwner") || has(xml, "businessOwnerGroup"))) {
    violations.push({ file, message: `${qualified} is missing a Data Owner (<businessOwner> or <businessOwnerGroup>).` });
  }
  for (const [flag, tagName, label] of attrChecks) {
    if (cfg[flag] && !has(xml, tagName)) {
      violations.push({ file, message: `${qualified} is missing ${label} (<${tagName}>).` });
    }
  }
}

// ---- 3d. Breaking changes to existing (modified) fields ----
let modifiedCount = 0;
if (cfg.forbidBreakingFieldChanges) {
  const base = baseCommit();
  const modified = modifiedFieldFiles(base);
  modifiedCount = modified.length;
  for (const file of modified) {
    if (!existsSync(file)) continue;
    const newXml = readFileSync(file, "utf8");
    const oldXml = fileAt(base, file);
    if (!oldXml) continue;
    const { qualified } = identify(file);
    for (const reason of breakingReasons(oldXml, newXml)) {
      violations.push({ file, message: `${qualified} has a breaking field change: ${reason}.` });
    }
  }
}

// ---- 4. Report ----
const summaryPath = process.env.GITHUB_STEP_SUMMARY;
function summary(md) {
  if (summaryPath) appendFileSync(summaryPath, md + "\n");
}

console.log(`Checked ${files.length} newly added field(s)${cfg.forbidBreakingFieldChanges ? ` and ${modifiedCount} modified field(s) for breaking changes` : ""}.`);
if (violations.length === 0) {
  summary(`### ✅ Field governance gate passed\n\nChecked ${files.length} newly added field(s); no violations.`);
  console.log("Field governance gate passed.");
  process.exit(0);
}

summary(`### ❌ Field governance gate failed\n\n${violations.length} violation(s):\n\n| Field file | Problem |\n| --- | --- |`);
for (const v of violations) {
  console.log(`::error file=${v.file},line=1::${v.message}`);
  summary(`| \`${v.file}\` | ${v.message} |`);
}
console.error(`\nField governance gate failed with ${violations.length} violation(s).`);
process.exit(1);
