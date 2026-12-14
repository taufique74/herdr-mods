const mod = "over9k-usage";
const footerId = "over9k-usage-footer";

function findWork(layout) {
  return layout.children?.find((node) => node.id === "work");
}

function closeGap(layout) {
  const work = findWork(layout);
  const bottom = work?.children?.find((node) => node.id === "work-bottom");
  if (bottom?.type !== "row" || bottom.children?.length || bottom.content) return;

  const workers = work.children.filter((node) =>
    ["auto-name", "file-transfer-worker"].includes(node.id) &&
    node.size?.px === 1 && node.type === "block" &&
    node.content?.mod === (node.id === "auto-name" ? "auto-name" : "files-transfer"));
  const margin = work.children.find((node) => node.id === "work-body")
    ?.children?.find((node) => node.id === "sheet-right-margin");
  if (workers.length && margin?.type === "row" && margin.size?.px === 8 && !margin.children?.length) {
    margin.children = workers;
  } else {
    workers.length = 0;
  }
  work.children = work.children.filter((node) => node !== bottom && !workers.includes(node));
}

function addUsage(layout) {
  const slots = layout.children?.filter((node) => node.content?.mod === mod) ?? [];
  if (slots.length > 1) throw Error("More than one top-level Over9k usage block");
  const existing = slots[0];
  if (existing && layout.type !== "column") throw Error("Expected a bottom Over9k usage block");

  if (existing) {
    const workspace = layout.children.find((node) => findWork(node));
    if (workspace) {
      // Herdr's auto-docking can leave window properties on the nested row.
      for (const key of ["titlebar", "traffic_lights", "title", "preview", "cloned_from", "theme", "background", "terminal_padding"]) {
        if (layout[key] === undefined && workspace[key] !== undefined) layout[key] = workspace[key];
      }
      closeGap(workspace);
    }
    const oldId = existing.id;
    existing.id = footerId;
    existing.size = { px: 20 };
    return { layout, oldId };
  }

  if (layout.type !== "row") throw Error("Expected a row-based custom Herdr layout");
  if (JSON.stringify(layout).includes('"over9k-usage"'))
    throw Error("Over9k Usage is already embedded in this layout");
  closeGap(layout);
  const { options, floating, children, divider, gap, padding, type, id, ...root } = layout;
  const workspace = { id, type, children, divider, gap, padding };
  const footer = { id: footerId, type: "block", size: { px: 20 }, content: { mod } };
  return {
    layout: { id: "over9k-layout", type: "column", ...root, options, floating,
      divider: { width: 1, color: "border" }, children: [workspace, footer] },
  };
}

module.exports = { addUsage, footerId, mod };
