import { run, exec, home, spaces } from "herdr";

export async function handleLink({ link, source }) {
  if (link.kind !== "file" || !source.space) return "pass";
  const machine = source.machine ?? null;
  let path = machine ? null : link.path;
  if (!path) {
    path = link.raw;
    if (/^file:/i.test(path)) {
      if (!/^file:\/\/(localhost)?\//i.test(path)) return "pass";
      try {
        path = decodeURIComponent(path.replace(/^file:\/\/(localhost)?/i, ""));
      } catch {
        return "pass";
      }
    } else {
      if (link.line)
        path = path.replace(/(:\d+(:\d+|-\d+)?|#L\d+(-L?\d+)?)$/, "");
      if (path.startsWith("~/")) {
        const base = machine
          ? (await exec("printenv", ["HOME"], { on: machine })).stdout.trim()
          : home();
        if (!base.startsWith("/")) throw Error("Cannot determine home folder");
        path = base + path.slice(1);
      } else if (!path.startsWith("/")) {
        if (!source.cwd?.startsWith("/") || /^[\w+.-]+:/.test(path))
          return "pass";
        path = source.cwd.replace(/\/$/, "") + "/" + path;
      }
    }
  }
  if (!/\.(md|markdown)$/i.test(path) || /[\x00-\x1f]/.test(path))
    return "pass";
  if (!spaces().some((s) => s.id === source.space && s.machine === machine))
    throw Error("The original space is no longer available");
  run("tab.new", {
    space: source.space,
    name: path.split("/").pop(),
    mod: "markdown",
    props: {
      path,
      machine,
      line: link.line || null,
      column: link.column || null,
    },
  });
  return "handled";
}
