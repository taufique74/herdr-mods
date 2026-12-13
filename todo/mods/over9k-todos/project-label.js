export function projectLabel(machine, project, folder) {
  const host = machine || "Local";
  return { text: `${host} · ${project}`, detail: `${host} · ${folder}` };
}
