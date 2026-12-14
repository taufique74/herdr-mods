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
    'import { Input, InputState } from "gpui-base";',
    'import { createItem, deleteFile, takeChoice, jobLabel, lastUpload, queue, renderMenu, work } from "./actions.js";',
  ].join("\n"));
  source = replace(source, "    this.saved = new Map();", `    if (props()?.menu) return;
    if (props()?.transferWorker) {
      if (!checking()) cx.timer.every(150, cx => work(cx, key));
      return;
    }
    this.saved = new Map();
    this.search = InputState.new({ placeholder: "Search loaded paths…" });
    this.search.on("change", (_e, cx) => cx.notify());
    this.name = InputState.new({ placeholder: "Name" });
    this.name.on("submit", (_e, cx) => this.submitFileAction(cx));
    if (!checking()) cx.timer.every(150, cx => {
      const choice = takeChoice(this.context?.menuToken);
      if (choice && choice.focus === focusKey() && this.current(this.context) && !this.form?.busy) {
        if (choice.kind === "open") {
          this.form = null;
          this.show(choice.relative, cx);
        } else {
          this.form = { choice, context: this.context };
          if (choice.kind !== "delete") {
            this.name.set_value("");
            this.name.focus();
          }
        }
        cx.notify();
      }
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
  source = replace(source, "export default class Files extends View {", `function focusKey() {
  const f = focused();
  return JSON.stringify([f?.space, f?.tab, f?.pane, f?.terminal]);
}

export default class Files extends View {`);
  source = replace(source, "    cx.timer.every(500,", "    if (!checking()) cx.timer.every(500,");
  source = replace(source, "    if (visiting) {", `    if (visiting) {
      this.form = null;`);
  // A listing started before creation must not overwrite the new listing.
  source = replace(source, "    const entries = await directory", `    const revision = context.revisions?.get(path);
    const entries = await directory`);
  source = replace(source, "    const used = [...this.entries.entries()]", `    if (revision !== context.revisions?.get(path)) return;
    const used = [...this.entries.entries()]`);
  source = replace(source, "  rows(prefix, depth, out, t) {", `  submitFileAction(cx) {
    const form = this.form;
    if (!form || form.busy || checking()) return;
    const { choice, context } = form;
    const deleting = choice.kind === "delete";
    const name = this.name.value();
    const current = () => this.form === form && this.current(context) && choice.focus === focusKey();
    if (!current()) return;
    const windows = !choice.on && window()?.platform === "windows" && !settings()?.wsl;
    form.busy = true;
    form.error = null;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const changed = deleting
          ? await deleteFile(choice, windows, current)
          : await createItem(choice, name, windows, current);
        if (!changed || !current()) return;
        this.form = null;
        const slash = choice.relative.lastIndexOf("/");
        const path = deleting ? choice.relative.slice(0, Math.max(0, slash)) : choice.relative;
        (context.revisions ??= new Map()).set(path, {});
        if (path) this.folders.add(path);
        await this.loadFolder(path, context);
      } catch (error) {
        if (current()) form.error = String(error);
        else if (this.current(context) && choice.focus === focusKey() && !this.form)
          this.error = (deleting ? "Deleted file" : "Created item") + ", but refresh failed. " + error;
      } finally {
        form.busy = false;
        if (this.current(context)) cx.notify();
      }
    });
  }

  fileActionForm(t) {
    const { choice, busy, error } = this.form;
    const deleting = choice.kind === "delete";
    const cancel = (_e, cx) => { this.form = null; cx.notify(); };
    const button = (label, click, color = t.accent) =>
      div().id(label).cursor_pointer().text_color(color).on_click(click).child(label);
    return v_flex().flex_none().gap(5).p(8)
      .child(div().when(!deleting, title => title.truncate()).child(
        (deleting ? "Permanently delete on " : "New " + choice.kind + " in ") +
        (choice.on || "this computer") + " · " + choice.path))
      .child(busy ? div().child(deleting ? "Deleting…" : "Creating…") : h_flex().h(30).gap(8).items_center()
        .when(!deleting, row => row.child(Input.new(this.name).flex_1().min_w(0).h_full().bg(t.background)))
        .child(button(deleting ? "Delete file" : "Create", (_e, cx) => this.submitFileAction(cx), deleting ? t.ansi1 : t.accent))
        .child(button("Cancel", cancel)))
      .when(Boolean(error), row => row.child(div().text_size(12).text_color(t.ansi1).child(error)));
  }

  transferRequest(kind, path) {
    if (!checking() && (this.on || kind === "download") &&
        this.root && this.current(this.context) && window()?.platform === "macos")
      return { kind, path, on: this.on, key: this.context.key };
    return null;
  }

  transferMenu(kind, relative, context, cx) {
    if (checking() || !context.cwd || !this.current(context)) return;
    const path = relative ? under(context.cwd, relative) : context.cwd;
    const request = this.transferRequest(kind, path);
    const token = context.menuToken = Math.random().toString(36);
    const menu = {
      kind: kind === "download" ? "file" : "create",
      path, on: context.on, key: context.key, ...request, relative, token, focus: focusKey(),
    };
    cx.stop_propagation();
    const height = menu.kind === "download" ? 128 : (request || menu.kind === "file") ? 98 : 68;
    openOverlay({ mod: "files-transfer", kind: "popup", width: 170, height, props: { menu } });
  }

  drop(paths, dir, cx) {
    const request = this.transferRequest("upload", dir);
    if (!request || !paths.length) return;
    cx.stop_propagation();
    queue({ ...request, paths });
  }

  tree(t) {
    const query = this.search.value().toLowerCase();
    const rows = this.rows("", 0, [], t, Boolean(this.transferRequest("upload", this.root)), query);
    if (query) {
      const label = rows.length > 150 ? "First 150 matches in loaded paths" :
        rows.length ? "Matches in loaded paths" : "No matches in loaded paths";
      rows.length = Math.min(rows.length, 150);
      rows.unshift(div().p(6).text_size(11).text_color(t.dim).child(label));
    }
    return rows;
  }

  rows(prefix, depth, out, t, canTransfer, query) {
    const context = this.context;`);
  source = replace(source, "      if (out.length >= TOTAL) break;", "      if (out.length >= (query ? 151 : TOTAL)) break;");
  source = replace(source, "      out.push(h_flex()", "      if (!query || path.toLowerCase().includes(query)) out.push(h_flex()");
  source = replace(source, "8 + depth * 18", "query ? 8 : 8 + depth * 18");
  source = replace(source, ".truncate().child(entry.name)", ".truncate().child(query ? path : entry.name)");
  source = replace(source,
    "        .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.show(path, cx))",
    `        .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.show(path, cx))
        .on_mouse_down("right", (_e, cx) => this.transferMenu(entry.dir ? "upload" : "download", path, context, cx))
        .when(entry.dir && canTransfer, row => row.on_drop((e, cx) => this.drop(e.paths, under(this.root, path), cx)))`);
  source = replace(source, "this.rows(path, depth + 1, out, t)", "this.rows(path, depth + 1, out, t, canTransfer, query)");
  source = replace(source, "  render(cx) {\n    if (key()", `  render(cx) {
    const config = props();
    if (config?.menu) return renderMenu(config.menu, key);
    if (config?.transferWorker) return div();
    if (key()`);
  // The native 500 ms timer and watcher already handle due refreshes.
  source = replace(source, "    else this.refreshIfDue(cx);", `    const context = this.context;
    if (this.form && this.form.choice.focus !== focusKey()) this.form = null;`);
  source = replace(source,
    '      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()',
    `      .child(h_flex().id("files-header").h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(Boolean(this.transferRequest("upload", this.root)), el => el
          .on_mouse_down("right", (_e, cx) => this.transferMenu("upload", "", context, cx))
          .on_drop((e, cx) => this.drop(e.paths, this.root, cx)))`);
  source = replace(source, '.child("Files"))', `.child("Files"))
        .when(Boolean(this.root), el => el.child(div().id("files-new").w(20).cursor_pointer().text_size(18)
          .on_click((_e, cx) => this.transferMenu("create", "", context, cx)).child("+")))`);
  source = replace(source, '      .when(!this.file, el => el.child(v_flex().id("files-tree")',
    `      .when(Boolean(this.form), el => el.child(this.fileActionForm(t)))
      .when(!this.file, el => el.child(Input.new(this.search).h(30).flex_none().px(10).bg(t.background).text_color(t.foreground)))
      .when(!this.file, el => el.child(v_flex().id("files-tree")`);
  source = replace(source,
    '.p(6).children(this.rows("", 0, [], t))',
    `.p(6).children(this.tree(t))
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
