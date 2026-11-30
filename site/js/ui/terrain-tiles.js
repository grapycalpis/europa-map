// 地形細節圖磚（延後載入）。只有放大到概覽圖解析度不夠時才由 map.js 動態 import。
//
// 參考江山時序的圖磚載入：由中心往外、只載 index.json 列出的圖磚、移動中延後（由呼叫端保證只在 settle 後呼叫）。
//   Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.
//
// 圖磚 (z,x,y) 的左上角在 (frame.x + x*tileSize*kmPerPx, frame.y + y*tileSize*kmPerPx)，
// 邊長 tileSize*kmPerPx km，檔案為 <base>t/<z>/<x>/<y>.webp。

const NS = 'http://www.w3.org/2000/svg';
const MAX_ACTIVE = 6;
const MAX_CACHED = 180;
const UPSCALE_OK = 1.6; // 容許放大到 1.6 倍才換下一級

export function createTileLayer(parent, index, base) {
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('class', 'terrain-tiles');
  parent.append(g);
  const levels = index.levels.slice().sort((a, b) => b.kmPerPx - a.kmPerPx); // 粗 → 細
  const exists = new Map(levels.map((l) => [l.z, new Set((l.tiles || []).map(([x, y]) => `${x},${y}`))]));
  const levelGroups = new Map(levels.map((l) => {
    const lg = document.createElementNS(NS, 'g');
    lg.dataset.z = l.z;
    g.append(lg);
    return [l.z, lg];
  }));
  const cache = new Map(); // key → { el, z, x, y, state }
  let queue = [];
  let active = 0;
  const frame = index.frame;
  const ts = index.tileSize || 512;

  function chooseLevel(k, dpr, ovRes) {
    const need = k / dpr;
    if (ovRes <= need * UPSCALE_OK) return null;
    for (const l of levels) if (l.kmPerPx <= need * UPSCALE_OK) return l;
    return levels[levels.length - 1];
  }

  function pump() {
    while (active < MAX_ACTIVE && queue.length) {
      const t = queue.shift();
      if (cache.has(t.key)) continue;
      const entry = { ...t, state: 'loading', el: null };
      cache.set(t.key, entry);
      active++;
      const src = `${base}t/${t.z}/${t.x}/${t.y}.webp`;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        active--;
        entry.state = 'ok';
        const size = ts * t.km;
        const el = document.createElementNS(NS, 'image');
        el.setAttribute('x', String(frame.x + t.x * size));
        el.setAttribute('y', String(frame.y + t.y * size));
        // 多 0.5 px 的重疊，避免圖磚接縫出現細白線
        el.setAttribute('width', String(size + t.km * 0.5));
        el.setAttribute('height', String(size + t.km * 0.5));
        el.setAttribute('preserveAspectRatio', 'none');
        el.setAttribute('href', src);
        el.setAttribute('class', 'tile');
        entry.el = el;
        levelGroups.get(t.z)?.append(el);
        requestAnimationFrame(() => el.classList.add('is-loaded'));
        pump();
      };
      img.onerror = () => { active--; entry.state = 'error'; pump(); };
      img.src = src;
    }
  }

  function prune(keep) {
    if (cache.size <= MAX_CACHED) return;
    for (const [key, e] of cache) {
      if (cache.size <= MAX_CACHED) break;
      if (keep.has(key) || e.state === 'loading') continue;
      e.el?.remove();
      cache.delete(key);
    }
  }

  return {
    hide() { g.style.display = 'none'; queue = []; },
    /** @param {{vb:{x,y,w,h}, k:number, dpr:number, overviewKmPerPx:number}} v */
    update({ vb, k, dpr, overviewKmPerPx }) {
      const lvl = chooseLevel(k, dpr, overviewKmPerPx);
      if (!lvl) { g.style.display = 'none'; queue = []; return; }
      g.style.display = '';
      const size = ts * lvl.kmPerPx;
      const has = exists.get(lvl.z);
      const x0 = Math.max(0, Math.floor((vb.x - frame.x) / size));
      const y0 = Math.max(0, Math.floor((vb.y - frame.y) / size));
      const x1 = Math.min((lvl.cols ?? Infinity) - 1, Math.floor((vb.x + vb.w - frame.x) / size));
      const y1 = Math.min((lvl.rows ?? Infinity) - 1, Math.floor((vb.y + vb.h - frame.y) / size));
      const cx = (vb.x + vb.w / 2 - frame.x) / size - 0.5;
      const cy = (vb.y + vb.h / 2 - frame.y) / size - 0.5;
      const want = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        if (!has.has(`${x},${y}`)) continue;
        want.push({ key: `${lvl.z}/${x}/${y}`, z: lvl.z, x, y, km: lvl.kmPerPx, d: Math.hypot(x - cx, y - cy) });
      }
      want.sort((a, b) => a.d - b.d); // 由中心往外
      queue = want.filter((t) => !cache.has(t.key));
      prune(new Set(want.map((t) => t.key)));
      pump();
    },
  };
}
