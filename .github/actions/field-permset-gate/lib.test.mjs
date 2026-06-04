// Unit tests for the pure helpers in lib.mjs. Run with: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bool,
  inBool,
  inStr,
  inJson,
  parseJson,
  resolveConfig,
  builtin,
  tag,
  has,
  identify,
  fieldExemptFromFls,
  breakingReasons,
} from "./lib.mjs";

test("bool coerces truthy strings/values", () => {
  assert.equal(bool(true), true);
  assert.equal(bool("true"), true);
  assert.equal(bool("TRUE"), true);
  assert.equal(bool("false"), false);
  assert.equal(bool(""), false);
  assert.equal(bool(undefined), false);
});

test("inBool / inStr / inJson treat empty + unset as undefined", () => {
  assert.equal(inBool(""), undefined);
  assert.equal(inBool(undefined), undefined);
  assert.equal(inBool("true"), true);
  assert.equal(inBool("false"), false);

  assert.equal(inStr(""), undefined);
  assert.equal(inStr(undefined), undefined);
  assert.equal(inStr("force-app"), "force-app");

  assert.equal(inJson(""), undefined);
  assert.equal(inJson("   "), undefined);
  assert.deepEqual(inJson('[{"permissionSet":"PS"}]'), [{ permissionSet: "PS" }]);
});

test("parseJson returns fallback on invalid input without throwing", () => {
  assert.deepEqual(parseJson('{"a":1}', {}), { a: 1 });
  assert.deepEqual(parseJson("not json", { fallback: true }), { fallback: true });
  assert.deepEqual(parseJson("", "default"), "default");
  assert.deepEqual(parseJson(undefined, null), null);
});

test("tag extracts single-level tag text, case-insensitive + multiline", () => {
  assert.equal(tag("<type>Text</type>", "type"), "Text");
  assert.equal(tag("<TYPE>Text</TYPE>", "type"), "Text");
  assert.equal(tag("<description>\n  hi\n</description>", "description"), "hi");
  assert.equal(tag("<other>x</other>", "type"), "");
});

test("has reports presence of non-empty tag text", () => {
  assert.equal(has("<description>x</description>", "description"), true);
  assert.equal(has("<description></description>", "description"), false);
  assert.equal(has("<other>x</other>", "description"), false);
});

test("identify parses object + field from posix and windows paths", () => {
  assert.deepEqual(
    identify("force-app/main/default/objects/Account/fields/Foo__c.field-meta.xml"),
    { object: "Account", field: "Foo__c", qualified: "Account.Foo__c" }
  );
  assert.deepEqual(
    identify("force-app\\main\\default\\objects\\Opportunity\\fields\\Bar__c.field-meta.xml"),
    { object: "Opportunity", field: "Bar__c", qualified: "Opportunity.Bar__c" }
  );
});

test("fieldExemptFromFls exempts MasterDetail + required fields only", () => {
  assert.equal(fieldExemptFromFls("<type>MasterDetail</type>"), true);
  assert.equal(fieldExemptFromFls("<type>masterdetail</type>"), true);
  assert.equal(fieldExemptFromFls("<type>Text</type><required>true</required>"), true);
  assert.equal(fieldExemptFromFls("<type>Text</type>"), false);
  assert.equal(fieldExemptFromFls("<type>Text</type><required>false</required>"), false);
});

test("breakingReasons flags type change", () => {
  const reasons = breakingReasons("<type>Text</type>", "<type>Number</type>");
  assert.deepEqual(reasons, ["type changed (Text → Number)"]);
});

test("breakingReasons flags reduced length/precision/scale", () => {
  assert.deepEqual(breakingReasons("<length>255</length>", "<length>100</length>"), [
    "text length reduced (255 → 100)",
  ]);
  assert.deepEqual(breakingReasons("<precision>18</precision>", "<precision>10</precision>"), [
    "precision reduced (18 → 10)",
  ]);
  assert.deepEqual(breakingReasons("<scale>4</scale>", "<scale>2</scale>"), [
    "scale reduced (4 → 2)",
  ]);
});

test("breakingReasons flags field becoming required", () => {
  assert.deepEqual(breakingReasons("<required>false</required>", "<required>true</required>"), [
    "field became required",
  ]);
});

test("breakingReasons allows widening and reports nothing for no-op changes", () => {
  assert.deepEqual(breakingReasons("<length>100</length>", "<length>255</length>"), []);
  assert.deepEqual(breakingReasons("<type>Text</type>", "<type>Text</type>"), []);
  assert.deepEqual(breakingReasons("<required>true</required>", "<required>true</required>"), []);
});

test("breakingReasons can report multiple reasons at once", () => {
  const reasons = breakingReasons(
    "<type>Text</type><length>255</length>",
    "<type>LongTextArea</type><length>100</length>"
  );
  assert.deepEqual(reasons, [
    "type changed (Text → LongTextArea)",
    "text length reduced (255 → 100)",
  ]);
});

test("resolveConfig: built-in defaults when nothing supplied", () => {
  const cfg = resolveConfig({ env: {}, fileCfg: {} });
  assert.equal(cfg.sourceDir, builtin.sourceDir);
  assert.equal(cfg.requirePermissionSet, true);
  assert.equal(cfg.forbidBreakingFieldChanges, false);
  assert.deepEqual(cfg.requiredPermissionSets, []);
});

test("resolveConfig: policy file overrides built-in default", () => {
  const cfg = resolveConfig({
    env: {},
    fileCfg: { sourceDir: "src", requirePermissionSet: false, forbidBreakingFieldChanges: true },
  });
  assert.equal(cfg.sourceDir, "src");
  assert.equal(cfg.requirePermissionSet, false);
  assert.equal(cfg.forbidBreakingFieldChanges, true);
});

test("resolveConfig: explicit input overrides policy file", () => {
  const cfg = resolveConfig({
    env: { INPUT_SOURCE_DIR: "from-input", INPUT_REQUIRE_PERMISSION_SET: "false" },
    fileCfg: { sourceDir: "from-file", requirePermissionSet: true },
  });
  assert.equal(cfg.sourceDir, "from-input");
  assert.equal(cfg.requirePermissionSet, false);
});

test("resolveConfig: empty-string input falls through to file then default", () => {
  const cfg = resolveConfig({
    env: { INPUT_SOURCE_DIR: "", INPUT_REQUIRE_DESCRIPTION: "" },
    fileCfg: { sourceDir: "from-file" },
  });
  assert.equal(cfg.sourceDir, "from-file"); // input empty -> file wins
  assert.equal(cfg.requireDescription, false); // input empty, no file key -> default
});

test("resolveConfig: JSON + bool coercion of inputs", () => {
  const cfg = resolveConfig({
    env: {
      INPUT_REQUIRED_PERMISSION_SETS: '[{"permissionSet":"Sales_PS","access":"edit"}]',
      INPUT_REQUIRE_DATA_OWNER: "true",
    },
    fileCfg: {},
  });
  assert.deepEqual(cfg.requiredPermissionSets, [{ permissionSet: "Sales_PS", access: "edit" }]);
  assert.equal(cfg.requireDataOwner, true);
});
