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

// Route popup choices to the originating Files view through its existing timer.
export function takeChoice(token) {
  if (!token || state.choice?.token !== token) return;
  const choice = state.choice;
  state.choice = null;
  return choice;
}

export function renderMenu(request, current) {
  const t = theme();
  const item = (label, action) => div().id(label).h(30).px(8)
    .flex().items_center().rounded(5).cursor_pointer().text_color(t.foreground)
    .hover(s => s.bg(t.hover)).on_click((_e, cx) => {
      closeOverlay(props().overlay);
      if (request.key === current()) action(cx);
    }).child(label);
  const menu = v_flex().size_full().p(4);
  if (request.kind === "file" || request.kind === "download") {
    menu.child(item("Open", () => { state.choice = { ...request, kind: "open" }; }));
    menu.child(item("Copy path", cx => cx.write_to_clipboard(request.path)));
    if (request.kind === "download")
      menu.child(item(request.on ? "Download to Mac" : "Copy to Downloads", () => queue(request)));
    menu.child(item("Delete…", () => { state.choice = { ...request, kind: "delete" }; }));
  } else {
    for (const kind of ["File", "Folder"])
      menu.child(item("New " + kind, () => { state.choice = { ...request, kind }; }));
    if (request.kind === "upload") menu.child(item("Upload here…", () => queue(request)));
  }
  return menu;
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

// Publish the empty file with link(2). Passing the parent to ln makes the
// destination exactly parent/name even if that name is itself a directory.
const createScript = `CDPATH='' cd "$1" || exit 1
if [ "$3" = Folder ]; then mkdir "./$2"; exit $?; fi
stage=$(mktemp -d .herdr-new.XXXXXXXX) || exit 1
trap 'rm -f "./$stage/$2"; rmdir "./$stage"' EXIT
: > "./$stage/$2" && ln "./$stage/$2" .`;

// PowerShell joins -Command arguments as source. Only pass a hex token,
// with the parent supplied separately as the process working directory.
const windowsScript = `$ErrorActionPreference='Stop'
function New-Child($kind,$hex) {
  $name = -join (0..(($hex.Length/4)-1) | ForEach-Object { [char][Convert]::ToInt32($hex.Substring($_*4,4),16) })
  $path = [IO.Path]::Combine([Environment]::CurrentDirectory,$name)
  if ($kind -eq 'Folder') { (New-Object -ComObject Scripting.FileSystemObject).CreateFolder($path) | Out-Null }
  else { [IO.File]::Open($path,[IO.FileMode]::CreateNew).Dispose() }
}
New-Child`;

export async function createItem({ kind, path, on }, name, windows, current) {
  if (!["File", "Folder"].includes(kind) || !name || name === "." || name === ".." || /[\/\0\r\n]/.test(name))
    throw Error("Enter one file or folder name.");
  const createWindows = () => {
    if (/[\\:*?"<>|]|[. ]$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name))
      throw Error("Invalid Windows name.");
    if (!current()) return;
    return exec("powershell", ["-NoProfile", "-Command", windowsScript, kind, windowsHex(name)], { cwd: path, on });
  };
  if (!current()) return;
  let result;
  if (windows) result = await createWindows();
  else {
    try { result = await exec("sh", ["-c", createScript, "files", path, name, kind], { on }); }
    catch (error) {
      if (!on || !String(error).includes("cannot start sh: program not found")) throw error;
      result = await createWindows();
    }
  }
  if (!result) return false;
  if (result.code !== 0) throw Error(result.stderr.trim() || "Cannot create item. Check the name and folder permissions.");
  return true;
}

function windowsHex(value) {
  let hex = "";
  for (let i = 0; i < value.length; i++) hex += value.charCodeAt(i).toString(16).padStart(4, "0");
  return "'" + hex + "'";
}

const windowsDelete = `$ErrorActionPreference='Stop'
function Remove-OneFile($hex) {
  $path = -join (0..(($hex.Length/4)-1) | ForEach-Object { [char][Convert]::ToInt32($hex.Substring($_*4,4),16) })
  [IO.File]::Delete($path)
}
Remove-OneFile`;

export async function deleteFile({ path, on }, windows, current) {
  if (!path || !current()) return false;
  const removeWindows = () => {
    if (current())
      return exec("powershell", ["-NoProfile", "-Command", windowsDelete, windowsHex(path)], { on });
  };
  let result;
  if (windows) result = await removeWindows();
  else {
    try { result = await exec("sh", ["-c", 'rm -- "$1"', "files", path], { on }); }
    catch (error) {
      if (!on || !String(error).includes("cannot start sh: program not found")) throw error;
      result = await removeWindows();
    }
  }
  if (!result) return false;
  if (result.code !== 0) throw Error(result.stderr.trim() || "Cannot delete this file.");
  return true;
}
