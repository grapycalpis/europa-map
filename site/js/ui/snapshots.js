// 快照控制器：依年份選快照、延遲載入並快取、預取相鄰快照。
// 選擇規則是 core/snapshots.js 的純函式；這裡只處理載入與「最新的請求才生效」。

import { sortSnapshots, selectSnapshot, neighborSnapshots } from '../core/snapshots.js';

const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 300));

/**
 * @param {{
 *   index: {snapshots:object[]},
 *   fetchJSON: (path:string) => Promise<object|null>,   // 相對於站台根目錄，例如 data/snapshots/s1815.json
 *   onSelect: (sel:{snapshot:object, exact:boolean, distance:number}|null) => void,  // 選定（立即）
 *   onLoad: (data:object, sel:object) => void,          // 快照資料到齊、應該換上時
 * }} opts
 */
export function createSnapshotController({ index, fetchJSON, onSelect, onLoad }) {
  const list = sortSnapshots(index?.snapshots);
  const cache = new Map(); // file → Promise<data|null>
  let wanted = null;  // 最近一次要求的快照 id
  let shown = null;   // 目前畫面上的快照 id
  let sel = null;

  const load = (entry) => {
    if (!cache.has(entry.file)) {
      cache.set(entry.file, fetchJSON(`data/snapshots/${entry.file}`).then((d) => {
        if (!d) cache.delete(entry.file); // 載入失敗下次再試
        return d;
      }));
    }
    return cache.get(entry.file);
  };

  function prefetch(i) {
    const save = navigator.connection?.saveData;
    if (save) return;
    idle(() => { for (const n of neighborSnapshots(list, i)) load(n); });
  }

  /** 年份改變時呼叫；回傳 Promise（快照換上後 resolve） */
  async function update(year) {
    const r = selectSnapshot(list, year);
    const prevSel = sel;
    sel = r;
    if (!prevSel || !r || prevSel.snapshot.id !== r.snapshot.id || prevSel.exact !== r.exact) onSelect(r);
    if (!r) return null;
    const id = r.snapshot.id;
    if (id === shown) return r;
    wanted = id;
    const data = await load(r.snapshot);
    if (wanted !== id || !data) return r; // 已經有更新的請求
    shown = id;
    onLoad(data, r);
    prefetch(r.index);
    return r;
  }

  return {
    update,
    list,
    current: () => sel,
    shownId: () => shown,
  };
}
