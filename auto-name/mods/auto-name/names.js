// Only use the agent's title. Terminal output and status messages can contain prompts.
export function shortName(raw, folder) {
  if (typeof raw !== "string") return "";
  const title = raw
    .replace(/[\x00-\x20\x7f-\x9f\u202a-\u202e\u2066-\u2069]+/g, " ")
    .replace(/^(?:\[ [!.] \]|[⠁-⣿✦✳✋⏳●•✻✽✢✶✺✓✔\ufe0f\s-])+/u, "")
    .replace(/^OC \| /i, "")
    .split(" | ")[0]
    .trim();
  if (
    !title ||
    title === folder?.split("/").pop() ||
    /[@/\\]|^~|^[\w-]+:\s|^[a-f0-9-]{32,}$/i.test(title) ||
    /^(?:(?:openai )?codex|claude(?: code)?|antigravity(?: cli)?|agy|opencode|oc|new (?:chat|session|conversation|thread)|untitled|idle|done|ready|working|thinking|waiting(?: for .*)?|loading|starting|bash|zsh|terminal)[.… ]*$/i.test(
      title,
    )
  )
    return "";
  const words = title.split(/\s+/).slice(0, 4);
  while (
    words.length > 1 &&
    /^(and|or|the|a|to|in|on|of|for|with|from|an)$/i.test(words.at(-1))
  )
    words.pop();
  const chars = Array.from(words.join(" "));
  return chars.length > 32 ? chars.slice(0, 31).join("") + "…" : chars.join("");
}

export function candidates(spaces, agents, terminals) {
  const tabs = new Map();
  for (const space of spaces)
    for (const tab of space.tabs) tabs.set(tab.id, tab);
  const live = new Map(terminals.map((t) => [t.address, t]));
  const rows = [];
  for (const agent of agents) {
    const tab = tabs.get(agent.tab),
      term = live.get(agent.address);
    if (
      !tab ||
      !term ||
      (!term.turn && agent.status !== "working") ||
      !["codex", "claude-code", "antigravity", "opencode"].includes(agent.app)
    )
      continue;
    const pane = agent.pane_name ? null : agent.pane;
    const id = !tab.named && tab.panes === 1 ? tab.id : null;
    if (!pane && !id) continue;
    const pid = term.foreground?.pid;
    const key = JSON.stringify([
      agent.address,
      agent.tab,
      agent.pane,
      agent.app,
      term.created_ms,
      pid,
    ]);
    const agy = agent.app === "antigravity";
    const name = agy ? "" : shortName(agent.title, term.cwd);
    const argv = term.foreground?.argv || [];
    const i = argv.indexOf("--conversation");
    const resumed =
      agy && i >= 0 && /^[a-f0-9-]{36}$/i.test(argv[i + 1]) ? argv[i + 1] : "-";
    rows.push({
      resumed,
      key,
      pane,
      id,
      name,
      agy,
      pid,
      address: agent.address,
      turn: term.turn,
    });
  }
  return rows;
}
