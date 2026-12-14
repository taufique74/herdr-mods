const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { findLayoutNode } = require("../layout.cjs");
const { install } = require("../session-history/install-sessions.cjs");

const MOD = "sheet-side-characters";
const CHOICE = { value: "character", label: "Animated characters" };
const SOURCE_FILES = ["main.js", "spaces.js", "agents.js", "menus.js", "sidebar.js", "mod.json"];
const hash = body => createHash("sha256").update(body).digest("hex");

function read(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

function replaceOnce(source, before, after) {
  const start = source.indexOf(before);
  if (start < 0 || source.indexOf(before, start + before.length) >= 0)
    throw Error("The shipped Spaces sidebar changed. Review the patch before installing.");
  return source.slice(0, start) + after + source.slice(start + before.length);
}

function patchSpaces(source) {
  source = replaceOnce(source, 'import { div, svg } from "gpui-kit";', `import { div, svg } from "gpui-kit";
import { characterFor } from "./characters.js";

// Animated workspace marks added by herdr-mods.
const charactersOn = () => layoutOptions().space_marks === "character";
const characterMark = (space, size) => {
  const { emoji, period } = characterFor(space.id);
  return div().id(\`character-\${space.id}\`).relative().text_size(size)
    .loop("top", { from: 0, to: -2.5, period }).child(emoji);
};`);
  source = replaceOnce(source,
    'emoji ? div().text_size(13).child(emoji) : div().size(9).rounded(3).bg(fill)',
    'emoji ? div().text_size(13).child(emoji)\n              : charactersOn() ? characterMark(w, 14)\n              : div().size(9).rounded(3).bg(fill)');
  return replaceOnce(source,
    ': emoji ? div().text_size(14).child(emoji)\n        : div().size(12)',
    ': emoji ? div().text_size(14).child(emoji)\n        : charactersOn() ? characterMark(w, 15)\n        : div().size(12)');
}

function patchLayout(body) {
  const layout = JSON.parse(body);
  const sidebar = findLayoutNode(layout, "sidebar");
  const lists = sidebar?.children?.find(node => node.id === "sidebar-lists");
  const spaces = lists?.children?.find(node => node.id === "spaces");
  const option = layout.options?.space_marks ??
    layout.children?.find(node => node.options?.space_marks)?.options.space_marks;
  if (!["sheet-side", MOD].includes(spaces?.content?.mod)
      || spaces.content.props?.part !== "spaces" || !Array.isArray(option?.choices)
      || !option.choices.some(choice => choice.value === "color")
      || !option.choices.some(choice => choice.value === "letter"))
    throw Error("Expected a personal layout based on the shipped Herdr Spaces sidebar.");
  const existing = option.choices.find(choice => choice.value === CHOICE.value);
  if (existing && (existing.label !== CHOICE.label || spaces.content.mod !== MOD))
    throw Error("Unexpected local edits to the Space marks option.");
  if (!existing) {
    option.choices.push(CHOICE);
    option.default = CHOICE.value;
  }
  spaces.content.mod = MOD;
  return JSON.stringify(layout, null, 2) + "\n";
}

function plan(app, layoutName) {
  if (!/^[\w-]+$/.test(layoutName)) throw Error("Expected a personal layout name.");
  const layout = path.join(app, "layouts", layoutName + ".json");
  const currentLayout = fs.readFileSync(layout, "utf8");
  const nextLayout = patchLayout(currentLayout);

  const source = path.join(app, "mods", "sheet-side");
  const dest = path.join(app, "mods", MOD);
  const manifest = path.join(dest, ".installed.json");
  const previous = JSON.parse(read(manifest) ?? "{}");
  const files = new Map(SOURCE_FILES.map(name => [name, fs.readFileSync(path.join(source, name), "utf8")]));
  files.set("spaces.js", patchSpaces(files.get("spaces.js")));
  files.set("characters.js", fs.readFileSync(path.join(__dirname, "mods", MOD, "characters.js"), "utf8"));
  const changes = [];
  const hashes = {};
  for (const [name, body] of files) {
    const file = path.join(dest, name);
    const current = read(file);
    hashes[name] = hash(body);
    if (current === body) continue;
    if (current !== null && hash(current) !== previous[name])
      throw Error("Unexpected local edits in " + file);
    changes.push([file, body]);
  }
  const receipt = JSON.stringify(hashes) + "\n";
  if (read(manifest) !== receipt) changes.push([manifest, receipt]);
  if (currentLayout !== nextLayout) changes.push([layout, nextLayout]);
  return { files, changes };
}

if (require.main === module) {
  const [layoutName, flag] = process.argv.slice(2);
  if (!layoutName || (flag && flag !== "--dry-run"))
    throw Error("Usage: node install.cjs <personal-layout> [--dry-run]");
  const app = path.join(os.homedir(), ".config/herdr-app");
  const { files, changes } = plan(app, layoutName);
  if (flag === "--dry-run") {
    console.log(changes.length ? changes.map(([file]) => file).join("\n") : "Already installed.");
  } else if (changes.length) {
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-space-characters-"));
    try {
      for (const [name, body] of files) fs.writeFileSync(path.join(stage, name), body);
      execFileSync("herdr-app", ["check", stage], { stdio: "inherit", timeout: 30000 });
      install(changes.reverse());
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }
}

module.exports = { patchLayout, patchSpaces, plan };
