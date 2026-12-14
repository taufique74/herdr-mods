// Link handlers belong to the user and coexist with any panel combination.
function preserveHandlers(file, current, template) {
  if (!current || !file.endsWith(".json")) return template;
  const installed = JSON.parse(current);
  const layout = JSON.parse(template);
  if (Array.isArray(installed.link_handlers))
    layout.link_handlers = installed.link_handlers;
  if (installed.options?.auto_name) addNames(layout);
  return JSON.stringify(layout, null, 2) + "\n";
}

function findLayoutNode(node, id) {
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findLayoutNode(child, id);
    if (found) return found;
  }
}

function addNames(layout) {
  const work = findLayoutNode(layout, "work");
  if (work?.type !== "column") throw Error("Missing work column");
  const block = {
    id: "auto-name",
    type: "block",
    content: { mod: "auto-name" },
    size: { px: 1 },
  };
  const option = {
    kind: "switch",
    label: "Auto-name agent tabs and panes",
    default: true,
  };
  layout.options ??= {};
  const existing = findLayoutNode(work, block.id);
  if (
    (existing && JSON.stringify(existing) !== JSON.stringify(block)) ||
    (layout.options.auto_name &&
      JSON.stringify(layout.options.auto_name) !== JSON.stringify(option))
  )
    throw Error("Unexpected local edits to auto-name");
  layout.options.auto_name = option;
  if (!existing) work.children.push(block);
}
function activeCustomLayout(app) {
  const { existsSync } = require("node:fs");
  const { join } = require("node:path");
  return existsSync(join(app, "layouts/herdr-files.json")) ? "layouts/herdr-files.json" : "layouts/mars-corp.json";
}
module.exports = { addNames, preserveHandlers, activeCustomLayout, findLayoutNode };
