// Adapted from Mars Corp's MIT-licensed file-transfer branch (282600a).
import { exec, home } from "herdr";

const MIB = 1024 * 1024;
const TIMEOUT = 600000;
const sh = (script, args, on) => exec("sh", ["-c", script, "transfer", ...args], { on, timeout: TIMEOUT });
const pipe = (script, args) => exec("/bin/bash", ["-o", "pipefail", "-c", script, "transfer", ...args], { timeout: TIMEOUT });

export const basename = path => path.replace(/\/+$/, "").split("/").pop();
const join = (dir, name) => dir.replace(/\/+$/, "") + "/" + name;

function checked(result, action) {
  if (result.code !== 0) throw new Error(result.stderr.trim() || action + " failed");
  return result.stdout;
}

async function sizeOf(path, on) {
  const value = checked(await sh('[ -f "$1" ] && wc -c < "$1"', [path], on), "Read file size").trim();
  const size = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(size)) throw new Error("Invalid file size");
  return size;
}

async function publish(part, dir, name, on) {
  const dot = name.lastIndexOf(".");
  for (let i = 0; i < 1000; i++) {
    const suffix = " (" + i + ")";
    const candidate = !i ? name : dot > 0 ? name.slice(0, dot) + suffix + name.slice(dot) : name + suffix;
    const dest = join(dir, candidate);
    const staged = join(part.slice(0, part.lastIndexOf("/")), candidate);
    // Move from a private directory on the same volume. Supplying the parent
    // directory keeps an existing destination directory from receiving the file.
    const result = await sh(
      `[ ! -e "$3" ] && [ ! -L "$3" ] || exit 3
      [ "$1" = "$4" ] || mv -- "$1" "$4" || exit 1
      mv -n -- "$4" "$2/" && [ ! -e "$4" ] && exit 0
      [ "$1" = "$4" ] || mv -- "$4" "$1" || exit 1
      if [ -e "$3" ] || [ -L "$3" ]; then exit 3; fi; exit 1`,
      [part, dir, dest, staged], on,
    );
    if (result.code === 3) continue;
    checked(result, "Save file");
    return dest;
  }
  throw new Error("No available filename for " + name);
}

async function transfer(source, sourceMachine, dir, destinationMachine, progress, copy) {
  const size = await sizeOf(source, sourceMachine);
  progress(0, size);
  const stage = checked(await sh('mktemp -d "$1/.herdr-transfer.XXXXXXXX"', [dir], destinationMachine), "Create temporary folder").trimEnd();
  const part = join(stage, "payload");
  try {
    if (size === 0) {
      checked(await sh(': > "$1"', [part], destinationMachine), "Create empty file");
    } else {
      await copy(stage, part, size);
    }
    const written = await sizeOf(part, destinationMachine);
    if (written !== size) throw new Error("Transferred " + written + " of " + size + " bytes");
    return await publish(part, dir, basename(source), destinationMachine);
  } finally {
    await sh('rm -rf -- "$1"', [stage], destinationMachine).catch(() => {});
  }
}

export async function download(on, remote, progress) {
  const dir = join(home(), "Downloads");
  checked(await sh('mkdir -p -- "$1"', [dir]), "Open Downloads");
  return transfer(remote, on, dir, null, progress, async (stage, part, size) => {
    if (!on) {
      checked(await sh('cp -- "$1" "$2"', [remote, part]), "Copy to Downloads");
      progress(size, size);
      return;
    }
    const ranges = Math.ceil(size / MIB);
    for (let start = 0; start < ranges; start += 4) {
      const pieces = Array.from({ length: Math.min(4, ranges - start) }, (_, index) => {
        const range = start + index;
        const piece = join(stage, String(range));
        const offset = range * MIB;
        return pipe(
          `hc exec --on "$1" --timeout 600 -- sh -c 'tail -c +"$2" "$1" | head -c "$3" | gzip -1' sh "$2" "$3" "$4" | gunzip > "$5"`,
          [on, remote, String(offset + 1), String(Math.min(MIB, size - offset)), piece],
        ).then(result => { checked(result, "Download"); return piece; });
      });
      // Wait for all writers before cleaning up a failed batch.
      const results = await Promise.allSettled(pieces);
      const paths = results.map(result => {
        if (result.status === "rejected") throw result.reason;
        return result.value;
      });
      checked(await sh('out="$1"; shift; cat "$@" >> "$out" && rm -f -- "$@"', [part, ...paths]), "Join download");
      progress(Math.min((start + 4) * MIB, size), size);
    }
  });
}

export function upload(on, local, dir, progress) {
  return transfer(local, null, dir, on, progress, async (_stage, part, size) => {
    const chunk = 4 * MIB;
    for (let offset = 0; offset < size; offset += chunk) {
      checked(await pipe(
        `{ tail -c +"$2" "$1" | head -c "$3"; status=(\${PIPESTATUS[@]}); (( (status[0] == 0 || status[0] == 141) && status[1] == 0 )); } | gzip -1 | base64 | hc exec --on "$4" -i --timeout 600 -- sh -c 'base64 -d | gunzip >> "$1"' sh "$5"`,
        [local, String(offset + 1), String(Math.min(chunk, size - offset)), on, part],
      ), "Upload");
      progress(Math.min(offset + chunk, size), size);
    }
  });
}
