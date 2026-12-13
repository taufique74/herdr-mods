function withPorts(file, source) {
  if (file.endsWith(".js"))
    return source
      .replace(', "sessions"];', ', "sessions", "ports"];')
      .replace(
        /^( +)\.child\(panelButton\("sessions".*$/m,
        '$&\n$1.child(panelButton("ports", "Ports", "mods/mars-chrome/server.svg"))',
      );
  const layout = JSON.parse(source);
  const stack = layout.children[1].children[1].children[1].children[0];
  if (stack.id !== "panel-body") throw Error("Unsupported panel stack");
  stack.children.push({
    id: "ports",
    type: "block",
    content: { mod: "ports" },
  });
  return JSON.stringify(layout, null, 2) + "\n";
}
module.exports = { withPorts };
