// 極簡事件發送器（不碰 DOM）
export function createEmitter() {
  const map = new Map();
  return {
    on(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
      return () => map.get(type)?.delete(fn);
    },
    emit(type, detail) {
      for (const fn of map.get(type) ?? []) {
        try { fn(detail); } catch (err) { console.error(err); }
      }
    },
  };
}
