// 地圖標籤：在螢幕空間做貪婪式碰撞避讓，再以地圖座標寫回 #grp-labels。
// 只在相機 settle（移動停止 120 ms）之後呼叫，移動中標籤跟著 viewBox 縮放。
//
// 候選標籤 cand：
//   { id, x, y（地圖座標）, text, size（px）, priority（越小越優先）, angle?（度）, oy?（沿法線的位移，px）,
//     cls?（CSS class）, spacing?（字距，em） }

const NS = 'http://www.w3.org/2000/svg';
const D2R = Math.PI / 180;

/** 估計文字寬度（px）：CJK 一字一 em，拉丁字母約 0.55 em */
export function textWidth(text, size, spacing = 0) {
  let w = 0, n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    w += c >= 0x2e80 ? 1 : ch === ' ' ? 0.28 : ch >= 'A' && ch <= 'Z' ? 0.66 : 0.52;
    n++;
  }
  return (w + spacing * Math.max(0, n - 1)) * size;
}

/**
 * 依優先順序放置標籤，回傳被接受的候選（附上螢幕位置）。
 * @param {object[]} cands
 * @param {{vb:{x,y,w,h}, k:number, vp:{w,h}, pad?:number, edge?:number, edgeBottom?:number}} view
 */
export function placeLabels(cands, { vb, k, vp, pad = 3, edge = 4, edgeBottom = edge }) {
  const sorted = cands.slice().sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : 1));
  const boxes = [];
  const out = [];
  for (const c of sorted) {
    const a = (c.angle || 0) * D2R;
    const oy = c.oy || 0;
    const sx = (c.x - vb.x) / k - oy * Math.sin(a);
    const sy = (c.y - vb.y) / k + oy * Math.cos(a);
    const w = textWidth(c.text, c.size, c.spacing || 0);
    const h = c.size * 1.2;
    const hw = (Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2 + pad;
    const hh = (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2 + pad;
    const box = [sx - hw, sy - hh, sx + hw, sy + hh];
    if (box[0] < edge || box[1] < edge || box[2] > vp.w - edge || box[3] > vp.h - edgeBottom) continue;
    if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    boxes.push(box);
    out.push({ ...c, sx, sy });
  }
  return out;
}

/** 把放置好的標籤寫進群組（字級換算成地圖單位，所以 viewBox 縮放時會跟著縮放，直到下一次排版） */
export function renderLabels(g, placed, k) {
  const frag = document.createDocumentFragment();
  for (const p of placed) {
    const t = document.createElementNS(NS, 'text');
    t.setAttribute('class', `lbl ${p.cls || ''}`.trim());
    t.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})${p.angle ? ` rotate(${p.angle.toFixed(1)})` : ''}`);
    if (p.oy) t.setAttribute('y', (p.oy * k).toFixed(2));
    t.setAttribute('font-size', (p.size * k).toFixed(2));
    // 字暈寬度也換算成地圖單位（CSS 不設定 stroke-width，讓這個屬性生效）
    t.setAttribute('stroke-width', ((p.halo ?? 3) * k).toFixed(2));
    if (p.spacing) t.setAttribute('letter-spacing', (p.spacing * p.size * k).toFixed(2));
    if (p.lang) t.setAttribute('lang', p.lang);
    if (p.id) t.dataset.label = p.id;
    t.textContent = p.text;
    frag.append(t);
  }
  g.replaceChildren(frag);
}
