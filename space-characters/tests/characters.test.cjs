const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { patchLayout, patchSpaces, plan } = require("../install.cjs");

const nativeMarks = `import { div, svg } from "gpui-kit";
emoji ? div().text_size(13).child(emoji) : div().size(9).rounded(3).bg(fill)
: emoji ? div().text_size(14).child(emoji)
        : div().size(12)`;

function layoutFixture() {
  return {
    options: {
      space_marks: {
        default: "color",
        choices: [{ value: "color", label: "Color" }, { value: "letter", label: "Letter" }],
      },
    },
    children: [{ id: "sidebar", children: [
      { id: "sidebar-top", content: { mod: "sheet-side", props: { part: "top" } } },
      { id: "sidebar-lists", children: [
        { id: "spaces", content: { mod: "sheet-side", props: { part: "spaces" } } },
        { id: "agents", content: { mod: "sheet-side", props: { part: "agents" } } },
      ] },
    ] }],
    link_handlers: [{ mod: "markdown" }],
  };
}

test("gives a workspace a stable character and varied native animation period", async () => {
  const { characterFor } = await import("../mods/sheet-side-characters/characters.js");
  const first = characterFor("space-a");
  assert.deepEqual(characterFor("space-a"), first);
  const sample = Array.from({ length: 20 }, (_, i) => characterFor("space-" + i));
  assert.ok(new Set(sample.map(mark => mark.emoji)).size > 8);
  assert.ok(new Set(sample.map(mark => mark.period)).size > 8);
  assert.ok(sample.every(mark => mark.period >= 1300 && mark.period < 2200));
});

test("patches the two dot fallbacks and leaves existing emoji first", () => {
  const patched = patchSpaces(nativeMarks);
  assert.match(patched, /text_size\(13\)\.child\(emoji\)\s+: charactersOn\(\) \? characterMark\(w, 14\)/);
  assert.match(patched, /text_size\(14\)\.child\(emoji\)\s+: charactersOn\(\) \? characterMark\(w, 15\)/);
  assert.match(patched, /\.loop\("top", \{ from: 0, to: -2.5, period \}\)/);
  assert.throws(() => patchSpaces("different sidebar"), /shipped Spaces sidebar changed/);
});

test("adds a Look choice and changes only the Spaces block", () => {
  const fixture = layoutFixture();
  const patched = patchLayout(JSON.stringify(fixture));
  const next = JSON.parse(patched);
  assert.equal(next.options.space_marks.default, "character");
  assert.deepEqual(next.options.space_marks.choices.slice(0, 2), fixture.options.space_marks.choices);
  assert.equal(patchLayout(patched), patched);
  delete next.options;
  delete fixture.options;
  fixture.children[0].children[1].children[0].content.mod = "sheet-side-characters";
  assert.deepEqual(next, fixture);
});

test("supports the workspace row wrapped by Over9k Usage", () => {
  const { addUsage } = require("../../over9k-usage/layout.cjs");
  const original = layoutFixture();
  original.type = "row";
  const { layout } = addUsage(original);
  const patched = JSON.parse(patchLayout(JSON.stringify(layout)));
  assert.equal(patched.options.space_marks.default, "character");
  assert.equal(patched.children[0].children[0].children[1].children[0].content.mod,
    "sheet-side-characters");
  assert.deepEqual(patched.children[1],layout.children[1]);
});

test("installs into a temporary app home and refuses edits to installed mod files", t => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), "space-characters-test-"));
  t.after(() => fs.rmSync(app, { recursive: true, force: true }));
  const source = path.join(app, "mods", "sheet-side");
  const layouts = path.join(app, "layouts");
  fs.mkdirSync(source, { recursive: true });
  fs.mkdirSync(layouts);
  fs.writeFileSync(path.join(layouts, "personal.json"), JSON.stringify(layoutFixture()));
  for (const filename of ["main.js", "agents.js", "menus.js", "sidebar.js", "mod.json"])
    fs.writeFileSync(path.join(source, filename), filename);
  fs.writeFileSync(path.join(source, "spaces.js"), nativeMarks);
  const { changes } = plan(app, "personal");
  assert.equal(path.basename(changes.at(-1)[0]), "personal.json");
  for (const [file, body] of changes) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
  assert.deepEqual(plan(app, "personal").changes, []);
  const custom = path.join(app, "mods", "sheet-side-characters", "spaces.js");
  fs.appendFileSync(custom, "// user edit");
  assert.throws(() => plan(app, "personal"), /Unexpected local edits/);
});
