// 先修關係必須是 DAG（不可循環）
export const name = 'prereq-dag';

export async function lint({ data }) {
  const errors = [], warnings = [];
  const graph = new Map();
  for (const [id, rec] of data.entities) {
    const pre = rec.json?.detail?.lesson?.prereq;
    if (Array.isArray(pre)) graph.set(id, pre.map((p) => p?.id).filter(Boolean));
  }
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map();
  const stack = [];
  const visit = (u) => {
    color.set(u, GRAY); stack.push(u);
    for (const v of graph.get(u) ?? []) {
      if (v === u) { errors.push(`${data.entities.get(u)?.rel}: 先修項目不可是自己`); continue; }
      const c = color.get(v) ?? WHITE;
      if (c === GRAY) errors.push(`先修關係形成循環：${[...stack.slice(stack.indexOf(v)), v].join(' → ')}`);
      else if (c === WHITE) visit(v);
    }
    stack.pop(); color.set(u, BLACK);
  };
  for (const u of graph.keys()) if ((color.get(u) ?? WHITE) === WHITE) visit(u);
  return { errors, warnings };
}
