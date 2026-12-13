import { View, div } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState, TextView } from "gpui-base";
import {
  theme,
  props,
  checking,
  appHome,
  exec,
  readTextFile,
  writeTextFile,
} from "herdr";

async function write(machine, file, expected, text) {
  if (encodeURIComponent(text).replace(/%../g, "_").length > 1048576)
    throw Error("The file exceeds Herdr’s 1 MiB read limit.");
  if (!machine) return writeTextFile(file, text, expected);
  const helper = appHome() + "/mods/markdown/save.cjs";
  const prepared = await exec("node", [helper, "prepare"]);
  if (prepared.code) throw Error(prepared.stderr);
  const dir = prepared.stdout.trim();
  await writeTextFile(
    dir + "/draft",
    JSON.stringify({ machine, file, expected, text }),
    null,
  );
  const result = await exec("node", [helper, "save", dir]);
  if (result.code) throw Error(result.stderr.trim() || "Remote save failed");
}

export default class Markdown extends View {
  init(_props, cx) {
    const options = props();
    this.handle = cx.focus_handle();
    this.file = options?.path;
    this.machine = options?.machine ?? null;
    this.mode = options?.line ? "Split" : "Preview";
    this.base = null;
    this.editor = EditorState.new({
      language: "markdown",
      soft_wrap: true,
      folding: false,
    });
    this.editor.on("change", (_e, cx) => {
      this.discard = false;
      cx.notify();
    });
    if (
      checking() ||
      !this.file?.startsWith("/") ||
      !/\.(md|markdown)$/i.test(this.file)
    ) {
      this.file = null;
      this.error = "⌘-click a Markdown path in a terminal.";
      return;
    }
    this.load(cx, options);
  }

  task(cx, message, action) {
    if (this.busy) return;
    this.busy = message;
    this.error = "";
    this.discard = false;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await action();
      } catch (e) {
        this.error = String(e.message || e);
      } finally {
        this.busy = "";
        cx.notify();
      }
    });
  }

  load(cx, position) {
    if (!this.file) return;
    if (this.dirty() && !this.discard) {
      this.discard = true;
      cx.notify();
      return;
    }
    this.task(cx, "Loading…", async () => {
      const text = await readTextFile(this.file, { on: this.machine });
      if (text === null) throw Error("File not found");
      this.base = text;
      this.editor.set_value(text);
      if (position?.line) {
        const lines = text.split("\n");
        const row = Math.min(lines.length, position.line) - 1;
        const offset =
          lines.slice(0, row).join("\n").length +
          (row ? 1 : 0) +
          Math.min(lines[row].length, (position.column || 1) - 1);
        this.editor.set_selected_range({ start: offset, end: offset });
      }
    });
  }

  dirty() {
    return this.base !== null && this.editor.value() !== this.base;
  }

  save(cx) {
    if (!this.dirty() || this.busy) return;
    const text = this.editor.value();
    this.task(cx, "Saving…", async () => {
      await write(this.machine, this.file, this.base, text);
      this.base = text;
    });
  }

  copyPath(cx) {
    if (!this.file) return;
    cx.write_to_clipboard(this.file);
    const token = {};
    this.copied = token;
    cx.notify();
    cx.timer.after(1600, (cx) => {
      if (this.copied !== token) return;
      this.copied = null;
      cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    const dirty = this.dirty();
    const button = (name, action, active = false) =>
      div()
        .id(name)
        .rounded(5)
        .px(10)
        .py(6)
        .cursor_pointer()
        .bg(active ? t.selected : t.chrome)
        .hover((s) => s.bg(t.hover))
        .text_color(active ? t.foreground : t.muted)
        .on_click((_e, cx) => action(cx))
        .child(name);
    const bar = h_flex()
      .items_center()
      .gap(4)
      .px(12)
      .py(8)
      .flex_none()
      .bg(t.chrome);
    for (const mode of ["Preview", "Edit", "Split"]) {
      bar.child(
        button(
          mode,
          (cx) => {
            this.mode = mode;
            if (mode === "Preview") this.handle.focus();
            else this.editor.focus();
            cx.notify();
          },
          this.mode === mode,
        ),
      );
    }
    bar
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .px(8)
          .text_color(this.copied ? t.foreground : t.muted)
          .when(!!this.file, (el) =>
            el
              .id("markdown-path")
              .cursor_pointer()
              .tooltip("Copy full path")
              .hover((s) => s.text_color(t.foreground))
              .on_click((_event, cx) => this.copyPath(cx)),
          )
          .child(
            this.copied
              ? "✓ Path copied"
              : (this.machine || "This computer") + "   " + (this.file || ""),
          ),
      )
      .child(
        div()
          .text_color(dirty ? t.foreground : t.muted)
          .child(this.busy || (dirty ? "● Unsaved" : "")),
      )
      .child(
        button(this.discard ? "Discard & reload" : "Reload", (cx) =>
          this.load(cx),
        ),
      )
      .child(button("Save  ⌘S", (cx) => this.save(cx), dirty));
    const root = v_flex()
      .size_full()
      .min_w(0)
      .bg(t.chrome)
      .text_color(t.foreground)
      .text_size(13)
      .track_focus(this.handle)
      .on_key_down((event, cx) => {
        if (["cmd-s", "ctrl-s"].includes(event.keystroke)) {
          cx.stop_propagation();
          this.save(cx);
        }
      })
      .child(bar);
    if (this.error) root.child(div().p(12).bg(t.raised).child(this.error));
    if (this.base === null || this.busy === "Loading…") return root;
    const body = h_flex().flex_1().min_h(0).gap(1).bg(t.selected);
    if (this.mode !== "Preview")
      body.child(
        div()
          .flex_1()
          .min_w(0)
          .h_full()
          .bg(t.chrome)
          .child(Editor.new(this.editor)),
      );
    if (this.mode !== "Edit")
      body.child(
        v_flex()
          .id("preview")
          .flex_1()
          .min_w(0)
          .h_full()
          .bg(t.chrome)
          .overflow_y_scrollbar()
          .items_center()
          .px(24)
          .py(18)
          .child(
            div()
              .w_full()
              .max_w(850)
              .flex_none()
              .text_size(16)
              .child(
                TextView.markdown("document", this.editor.value())
                  .raw_html(false)
                  .selectable(true),
              ),
          ),
      );
    return root.child(body);
  }
}
