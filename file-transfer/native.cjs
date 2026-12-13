const ID = "files-transfer";
const TABS = "transfer-tabs";
const LAYOUT = "herdr-files";

function replace(source, before, after) {
  if (source.split(before).length !== 2)
    throw Error("Unsupported Herdr module version near " + before);
  return source.replace(before, () => after);
}

// Keep Herdr's directory listing, preview, git marks and navigation from the installed release.
function patchFiles(source) {
  source = replace(source, 'import { View, div, svg } from "gpui-kit";', [
    'import { View, div, svg } from "gpui-kit";',
    'import { checking, openOverlay } from "herdr";',
    'import { jobLabel, lastUpload, queue, renderMenu, work } from "./actions.js";',
  ].join("\n"));
  source = replace(source, "    this.saved = new Map();", `    if (props()?.menu) return;
    if (props()?.transferWorker) {
      if (!checking()) cx.timer.every(150, cx => work(cx, key));
      return;
    }
    this.saved = new Map();
    if (!checking()) cx.timer.every(150, cx => {
      const label = jobLabel(), uploaded = lastUpload();
      if (label !== this.transferLabel) {
        this.transferLabel = label;
        cx.notify();
      }
      if (uploaded && uploaded !== this.lastUpload && uploaded.key === key() && !this.loading) {
        this.lastUpload = uploaded;
        this.refresh(cx);
      }
    });`);
  source = replace(source, "  rows(prefix, depth, out, t) {", `  transferRequest(kind, path) {
    if (!checking() && this.on && this.root && this.current(this.context) && window()?.platform === "macos")
      return { kind, path, on: this.on, key: this.context.key };
    return null;
  }

  transferMenu(kind, path, cx) {
    const menu = this.transferRequest(kind, path);
    if (!menu) return;
    cx.stop_propagation();
    openOverlay({ mod: "files-transfer", kind: "popup", width: 170, height: 38, props: { menu } });
  }

  drop(paths, dir, cx) {
    const request = this.transferRequest("upload", dir);
    if (!request || !paths.length) return;
    cx.stop_propagation();
    queue({ ...request, paths });
  }

  rows(prefix, depth, out, t, canTransfer) {`);
  source = replace(source,
    "        .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.show(path, cx))",
    `        .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.show(path, cx))
        .when(canTransfer, el => el
          .on_mouse_down("right", (_e, cx) => this.transferMenu(entry.dir ? "upload" : "download", under(this.root, path), cx))
          .when(entry.dir, row => row.on_drop((e, cx) => this.drop(e.paths, under(this.root, path), cx))))`);
  source = replace(source, "this.rows(path, depth + 1, out, t)", "this.rows(path, depth + 1, out, t, canTransfer)");
  source = replace(source, "  render(cx) {\n    if (key()", `  render(cx) {
    const config = props();
    if (config?.menu) return renderMenu(config.menu, key);
    if (config?.transferWorker) return div();
    if (key()`);
  source = replace(source,
    '      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()',
    `      .child(h_flex().id("files-header").h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(Boolean(this.transferRequest("upload", this.root)), el => el
          .on_mouse_down("right", (_e, cx) => this.transferMenu("upload", this.root, cx))
          .on_drop((e, cx) => this.drop(e.paths, this.root, cx)))`);
  source = replace(source,
    '.p(6).children(this.rows("", 0, [], t))',
    `.p(6).children(this.rows("", 0, [], t, Boolean(this.transferRequest("upload", this.root))))
        .when(Boolean(this.transferRequest("upload", this.root)), row => row
          .on_drop((e, cx) => this.drop(e.paths, this.root, cx)))`);
  return replace(source, '      .when(Boolean(this.file), el => el.child(this.code',
    `      .when(Boolean(this.transferLabel), el => el.child(div().px(14).py(6).text_size(12).truncate().text_color(t.muted).child(this.transferLabel)))
      .when(Boolean(this.file), el => el.child(this.code`);
}

function patchTabs(source) {
  source = replace(source, '    const enabled = shared("workspace.panels") ?? ["files", "changes"];',
    '    const enabled = [...new Set([...(shared("workspace.panels") ?? ["files", "changes"]), "sessions", "ports"])];');
  source = replace(source, '(enabled.includes("changes") ? 86 : 0);', '(enabled.includes("changes") ? 86 : 0) + 146;');
  source = replace(source, '    const iconWidths = enabled.filter(panel => panel === "files" || panel === "changes").length * 32;',
    '    const iconWidths = enabled.filter(panel => ["files", "changes", "sessions", "ports"].includes(panel)).length * 32;');
  const changes = '        .when(panelIcons && enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))';
  source = replace(source, changes, changes + '\n' + [
    '        .when(panelIcons, el => el.child(panelButton("sessions", "Sessions", "mods/session-history/history.svg")))',
    '        .when(panelIcons, el => el.child(panelButton("ports", "Ports", "mods/workspace-chrome/server.svg")))',
  ].join("\n"));
  return replace(source, 'mod: "sheet-tabs", kind: "popup"', 'mod: "transfer-tabs", kind: "popup"');
}

function nativeLayout(base, handlers) {
  const layout = JSON.parse(base);
  const work = layout.children.find(child => child.id === "work");
  const tabs = work.children.find(child => child.id === "tabs");
  const panel = work.children.find(child => child.id === "work-body").children
    .find(child => child.id === "sheet").children.find(child => child.id === "panel")
    .children.find(child => child.id === "panel-body");
  const files = panel.children.find(child => child.id === "files");
  if (files.content.mod !== "files" || tabs.content.mod !== "sheet-tabs")
    throw Error("Unsupported base layout");
  files.content.mod = ID;
  tabs.content.mod = TABS;
  for (const [id, mod] of [["sessions", "session-history"], ["ports", "ports"]])
    panel.children.push({ id, type: "block", content: { mod } });
  work.children.push({
    id: "file-transfer-worker", type: "block",
    content: { mod: ID, props: { transferWorker: true } }, size: { px: 1 },
  });
  require("../layout.cjs").addNames(layout);
  layout.link_handlers = [...new Set(["markdown", ...handlers])];
  layout.title = "Herdr + Transfers";
  layout.cloned_from = { name: "main", version: "0.1.21" };
  return JSON.stringify(layout, null, 2) + "\n";
}

module.exports = { ID, TABS, LAYOUT, patchFiles, patchTabs, nativeLayout };
