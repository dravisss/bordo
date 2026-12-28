export function edgeKey(edge: { from: string; to: string; label?: string }) {
  return `${edge.from}->${edge.to}:${edge.label ?? ""}`;
}
