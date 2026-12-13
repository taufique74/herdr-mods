import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { closeOverlay, exec, notify, pickFiles, props, theme } from "herdr";
import { basename, download, upload } from "./transfer.js";

// The always-mounted worker keeps transfers alive when the Files panel closes.
const state = globalThis[Symbol.for("herdr.files-transfer")] ??= { job: null };

export function queue(request) {
  if (state.job) {
    notify({ title: "A file transfer is already running" });
    return;
  }
  state.job = { request, label: "Preparing transfer…" };
}

export function jobLabel() {
  return state.job?.label ?? "";
}

export function renderMenu(request, current) {
  const t = theme();
  const label = request.kind === "download" ? "Download to Mac" : "Upload here…";
  return v_flex().size_full().p(4).child(div().id("file-transfer-action").h(30).px(8)
    .flex().items_center().rounded(5).cursor_pointer().text_color(t.foreground)
    .hover(s => s.bg(t.hover)).on_click(() => {
      closeOverlay(props().overlay);
      if (request.key === current()) queue(request);
    }).child(label));
}

export function work(cx, current) {
  const job = state.job;
  if (!job || job.running) return;
  job.running = true;
  const { kind, on, path, key, paths: dropped } = job.request;
  cx.spawn(async () => {
    try {
      if (key !== current()) return;
      if (kind === "download") {
        const name = basename(path);
        const dest = await download(on, path, progress(job, "Downloading " + name));
        notify({ title: "Downloaded " + name, body: dest, level: "success" });
        await exec("/usr/bin/open", ["-R", dest]).catch(() => {});
      } else {
        const paths = dropped ?? await pickFiles({ prompt: "Upload", multiple: true });
        if (!paths?.length) return;
        if (key !== current()) throw new Error("The active file browser changed. Choose the destination again.");
        let sent = 0;
        for (const file of paths) {
          try {
            await upload(on, file, path, progress(job, "Uploading " + basename(file)));
            sent++;
          } catch (error) {
            notify({ title: "Could not upload " + basename(file), body: String(error), level: "error" });
          }
        }
        if (sent) {
          state.uploaded = { key };
          notify({ title: "Uploaded " + sent + (sent === 1 ? " file" : " files"), body: path, level: "success" });
        }
      }
    } catch (error) {
      notify({ title: "File transfer failed", body: String(error), level: "error" });
    } finally {
      state.job = null;
    }
  });
}

export function lastUpload() {
  return state.uploaded;
}

function progress(job, label) {
  job.label = label;
  return (done, total) => {
    job.label = total ? label + " · " + Math.floor(100 * done / total) + "%" : label;
  };
}
