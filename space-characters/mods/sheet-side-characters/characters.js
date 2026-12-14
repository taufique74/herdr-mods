const CHARACTERS = [
  "🐸", "🐙", "🦊", "🐝", "🐧", "👻", "🤖", "🐢",
  "🐱", "🐼", "🦉", "🐳", "🐞", "🐹", "🦀", "🐰",
  "🦋", "🦦", "🦜", "🐿️", "🦔", "🦎", "🐨", "🦩",
];

export function characterFor(spaceId) {
  // Stable across sessions, renames and changes to the row order.
  let hash = 2166136261;
  for (const char of spaceId)
    hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  const seed = hash >>> 0;
  return {
    emoji: CHARACTERS[seed % CHARACTERS.length],
    period: 1300 + ((seed >>> 8) % 900),
  };
}
