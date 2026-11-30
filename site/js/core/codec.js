// 幾何編碼（不碰 DOM，建置與瀏覽器共用）
//
// 思路借用江山時序 build_atlas.js 的 delta + zigzag + 64 字元 VLQ：
//   Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.
// 差異：座標是已投影的地圖座標（km），量化單位 0.1 km；字母表用 JSON 安全的 base64url，不需跳脫。
//
// 每個值：zigzag → 每 5 位元一組，第 6 位元為「後面還有」旗標 → 對應到 ALPHABET 的一個字元。
// 一個環（ring／line）＝ [X0,Y0, dX1,dY1, ...] 串成一個字串；X、Y 皆為 0.1 km 整數。

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const LOOKUP = new Int8Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) LOOKUP[ALPHABET.charCodeAt(i)] = i;

export const Q = 10; // 1 km = 10 單位

function encodeValue(v, out) {
  let z = v < 0 ? (-v << 1) - 1 : v << 1;
  do {
    let chunk = z & 0x1f;
    z >>>= 5;
    if (z > 0) chunk |= 0x20;
    out.push(ALPHABET[chunk]);
  } while (z > 0);
}

/** 編碼一個環或線：points = [[X, Y], ...]（km，浮點）。連續重複的點會被移除。 */
export function encodeLine(points) {
  const out = [];
  let px = 0, py = 0, first = true;
  for (const [x, y] of points) {
    const qx = Math.round(x * Q), qy = Math.round(y * Q);
    if (!first && qx === px && qy === py) continue;
    encodeValue(qx - px, out);
    encodeValue(qy - py, out);
    px = qx; py = qy; first = false;
  }
  return out.join('');
}

/** 解碼成扁平陣列 [X0, Y0, X1, Y1, ...]（km） */
export function decodeLine(str) {
  const res = [];
  let i = 0, x = 0, y = 0, axis = 0;
  while (i < str.length) {
    let z = 0, shift = 0, c;
    do {
      c = LOOKUP[str.charCodeAt(i++)];
      if (c < 0) throw new Error(`codec: 非法字元於位置 ${i - 1}`);
      z |= (c & 0x1f) << shift;
      shift += 5;
    } while (c & 0x20);
    const v = z & 1 ? -((z + 1) >>> 1) : z >>> 1;
    if (axis === 0) { x += v; res.push(x / Q); } else { y += v; res.push(y / Q); }
    axis ^= 1;
  }
  return res;
}

/** 扁平座標 → SVG path 片段（M…L…），可選擇是否閉合 */
export function flatToPath(flat, close = true, digits = 1) {
  if (flat.length < 4) return '';
  let d = `M${flat[0].toFixed(digits)} ${flat[1].toFixed(digits)}`;
  for (let i = 2; i < flat.length; i += 2) d += `L${flat[i].toFixed(digits)} ${flat[i + 1].toFixed(digits)}`;
  return close ? d + 'Z' : d;
}
