const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");

// File contents travel on stdin, never in argv. Serialize cooperating writers
// on the parent directory and compare just before replacing the original.
const replace = [
  "set -eu",
  "file=$1",
  'dir=$(dirname -- "$file")',
  'tmp=$(mktemp -- "$dir/.herdr-md.XXXXXXXX")',
  "trap 'rm -f -- \"$tmp\"' EXIT",
  'cat > "$tmp"',
  'exec 9< "$dir"',
  "flock -w 5 9",
  '[ -f "$file" ] && [ ! -L "$file" ] && [ -w "$file" ] || exit 2',
  'chmod --reference="$file" -- "$tmp"',
  'sum=$(sha256sum < "$file")',
  '[ "$sum" = "$2  -" ] || { echo "File changed on disk. Copy your draft before reloading." >&2; exit 3; }',
  'mv -fT -- "$tmp" "$file"',
].join("\n");

function save({ machine, file, expected, text }) {
  if (!machine || !file.startsWith("/") || !/\.(md|markdown)$/i.test(file))
    throw Error("Invalid Markdown destination");
  const hash = createHash("sha256").update(expected).digest("hex");
  execFileSync(
    "hc",
    [
      "exec",
      "--on",
      machine,
      "-i",
      "--",
      "sh",
      "-c",
      replace,
      "save",
      file,
      hash,
    ],
    { input: text, stdio: "pipe", timeout: 25000 },
  );
}

if (require.main === module) {
  const [action, dir] = process.argv.slice(2);
  const prefix = path.join(os.tmpdir(), "herdr-md-");
  if (action === "prepare") console.log(fs.mkdtempSync(prefix));
  else {
    if (
      action !== "save" ||
      !dir.startsWith(prefix) ||
      !/^[a-zA-Z0-9]{6}$/.test(dir.slice(prefix.length))
    )
      throw Error("Invalid staging folder");
    const payload = path.join(dir, "draft");
    try {
      const data = JSON.parse(fs.readFileSync(payload, "utf8"));
      fs.unlinkSync(payload);
      save(data);
    } catch (error) {
      console.error(
        error.stderr?.toString().trim() ||
          "Cannot save remote Markdown. Check hc and the file permissions.",
      );
      process.exitCode = 1;
    } finally {
      fs.rmSync(payload, { force: true });
      fs.rmdirSync(dir);
    }
  }
}
module.exports = { replace, save };
