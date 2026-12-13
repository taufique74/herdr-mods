import assert from "node:assert/strict";
import test from "node:test";
import { projectLabel } from "../mods/over9k-todos/project-label.js";

test("identifies local and remote checkouts with the same name", () => {
  assert.equal(projectLabel(null, "demo", "/Users/example/demo").text, "Local · demo");
  assert.equal(projectLabel("devbox", "demo", "/home/example/demo").text, "devbox · demo");
});

test("preserves the full path when projects on the same host share a name", () => {
  assert.equal(projectLabel("dlbox", "demo", "/work/demo").detail, "dlbox · /work/demo");
  assert.equal(projectLabel("dlbox", "demo", "/play/demo").detail, "dlbox · /play/demo");
});
