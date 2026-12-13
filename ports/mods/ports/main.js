import { View, div } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, spaces, checking, exec, home } from "herdr";

export default class Ports extends View {
  init(_props, cx) {
    this.data = { machines: [], rows: [] };
    this.remote = InputState.new({ placeholder: "Remote port" });
    this.local = InputState.new({ placeholder: "Mac · same" });
    for (const input of [this.remote, this.local])
      input.on("submit", (_e, cx) => this.create(cx));
    if (!checking()) cx.timer.every(5000, (cx) => this.update(cx));
  }
  create(cx) {
    const remote = this.remote.value().trim();
    if (
      !this.name ||
      !/^[1-9]\d{0,4}$/.test(remote) ||
      !/^[1-9]\d{0,4}$/.test(this.local.value().trim() || remote)
    ) {
      this.error = "Choose a machine and enter numeric ports.";
      cx.notify();
      return;
    }
    this.update(cx, [
      "start",
      this.name,
      remote,
      this.local.value().trim() || remote,
    ]);
  }
  update(cx, args) {
    if (checking() || this.acting || (this.busy && !args)) return;
    if (args) {
      this.acting = true;
      this.generation++;
      this.error = "";
      cx.notify();
    }
    this.busy = true;
    const generation = this.generation;
    cx.spawn(async (cx) => {
      try {
        const invoke = async (args) => {
          const result = await exec(home() + "/.local/bin/herdr-ports", [
            ...args,
            "--json",
          ]);
          if (result.code !== 0) throw new Error(result.stderr.trim());
          return JSON.parse(result.stdout);
        };
        if (args) await invoke(args);
        const data = await invoke(["list"]);
        if (this.generation === generation) {
          this.data = data;
          if (!data.machines.some((m) => m.name === this.name))
            this.name = data.machines[0]?.name;
          if (args || this.loadError) this.error = "";
          this.loadError = false;
        }
      } catch (e) {
        if (this.generation === generation) {
          this.error = e.message;
          this.loadError = !args;
        }
      } finally {
        if (args) this.acting = false;
        this.busy = false;
        cx.notify();
      }
    });
  }
  render(cx) {
    const t = theme(),
      space = spaces().find((s) => s.active);
    if (!this.generation || this.space !== space?.id) {
      this.space = space?.id;
      this.name = space?.machine || this.data.machines[0]?.name;
      this.generation = (this.generation || 0) + 1;
      this.error = "";
      this.update(cx);
    }
    const button = (id, text, fn, on = false) =>
      h_flex()
        .id(id)
        .px(8)
        .py(6)
        .rounded(6)
        .bg(on ? t.selected : t.raised)
        .text_color(on ? t.foreground : t.muted)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => fn(cx))
        .child(div().truncate().child(text));
    const input = (state) =>
      h_flex()
        .flex_1()
        .min_w(0)
        .h(34)
        .px(8)
        .rounded(6)
        .bg(t.raised)
        .child(
          Input.new(state)
            .flex_1()
            .h_full()
            .text_size(13)
            .text_color(t.foreground),
        );
    const selected = this.data.machines.find((m) => m.name === this.name);
    const rows = this.data.rows;
    return v_flex()
      .size_full()
      .bg(t.chrome)
      .p(12)
      .gap(10)
      .text_color(t.foreground)
      .text_size(13)
      .child(
        h_flex()
          .items_center()
          .child(div().flex_1().font_weight(600).child("Port forwarding"))
          .child(
            button("refresh", "Refresh", (cx) => {
              this.error = "";
              this.update(cx);
            }),
          ),
      )
      .child(
        h_flex()
          .flex_wrap()
          .gap(4)
          .children(
            this.data.machines.map((m) =>
              button(
                "host-" + m.name,
                m.name,
                (cx) => {
                  this.name = m.name;
                  this.error = "";
                  cx.notify();
                },
                m === selected,
              ),
            ),
          ),
      )
      .when(!!selected, (el) =>
        el.child(
          h_flex()
            .items_center()
            .child(div().flex_1().text_color(t.muted).child(selected.state))
            .child(
              button(
                "agents",
                "Agent requests · " + (selected.allowed ? "On" : "Off"),
                (cx) =>
                  this.update(cx, [
                    selected.allowed ? "deny" : "allow",
                    selected.name,
                  ]),
                selected.allowed,
              ),
            ),
        ),
      )
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .child(input(this.remote))
          .child(input(this.local))
          .child(button("start", "Forward", (cx) => this.create(cx), true)),
      )
      .child(
        div()
          .text_color(t.muted)
          .child(
            this.error ||
              (this.acting
                ? "Updating…"
                : "Only this Mac can connect via 127.0.0.1"),
          ),
      )
      .when(!!selected?.allowed, (el) =>
        el.child(
          button("request", "Copy remote agent command", (cx) => {
            const port = this.remote.value().trim() || "8080";
            const local = this.local.value().trim() || port;
            if (!/^[1-9]\d{0,4}$/.test(port) || !/^[1-9]\d{0,4}$/.test(local))
              return;
            cx.write_to_clipboard(
              '~/.local/bin/hc label "$HC_TERMINAL_ID" ports=request forward=' +
                port +
                ":" +
                local +
                " port-result=",
            );
          }),
        ),
      )
      .child(
        div()
          .font_weight(550)
          .child("All machines · " + rows.length),
      )
      .child(
        v_flex()
          .id("tunnels")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .gap(8)
          .when(!rows.length, (el) =>
            el.child(div().text_color(t.muted).child("No active forwards")),
          )
          .children(
            rows.map((row) => {
              const url = "http://127.0.0.1:" + row.local;
              return v_flex()
                .p(10)
                .gap(6)
                .bg(t.raised)
                .rounded(8)
                .flex_none()
                .child(
                  div()
                    .font_weight(550)
                    .child(
                      "Mac :" + row.local + " → " + row.name + ":" + row.remote,
                    ),
                )
                .child(
                  div()
                    .text_color(t.muted)
                    .child(row.state + (row.agent ? " · Agent" : "")),
                )
                .child(
                  h_flex()
                    .gap(4)
                    .when(row.state === "Listening", (el) =>
                      el
                        .child(
                          button(
                            "open-" + row.local,
                            "Open",
                            (cx) => cx.open_url(url),
                            true,
                          ),
                        )
                        .child(
                          button("copy-" + row.local, "Copy URL", (cx) =>
                            cx.write_to_clipboard(url),
                          ),
                        ),
                    )
                    .child(
                      button("stop-" + row.local, "Stop", (cx) =>
                        this.update(cx, ["stop", String(row.local)]),
                      ),
                    ),
                );
            }),
          ),
      );
  }
}
