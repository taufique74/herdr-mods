// Link handlers belong to the user and coexist with any panel combination.
function preserveHandlers(file, current, template) {
  if (!current || !file.endsWith(".json")) return template;
  const { link_handlers } = JSON.parse(current);
  if (!Array.isArray(link_handlers)) return template;
  return (
    JSON.stringify({ ...JSON.parse(template), link_handlers }, null, 2) + "\n"
  );
}
module.exports = { preserveHandlers };
