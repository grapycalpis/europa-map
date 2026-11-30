// 簡體字偵測：OpenCC STCharacters 中「不轉回自己」的字，扣掉 Big5 常用與次常用字集（繁體合法字）。
// 例：「国」「这」「历」→ 簡體；「后」「里」「干」「台」都在 Big5 中，不算。
// OpenCC 字表為 Apache-2.0（經由 opencc-js，MIT），只在建置／lint 時使用。
let cache = null;

export async function simplifiedOnlySet() {
  if (cache) return cache;
  const st = (await import('opencc-js/dict/STCharacters')).default;
  const dec = new TextDecoder('big5');
  const big5 = new Set();
  const trails = [];
  for (let t = 0x40; t <= 0x7e; t++) trails.push(t);
  for (let t = 0xa1; t <= 0xfe; t++) trails.push(t);
  for (let lead = 0xa4; lead <= 0xf9; lead++) {
    if (lead === 0xc7 || lead === 0xc8) continue; // 非標準區
    for (const t of trails) {
      if (lead === 0xc6 && t >= 0xa1) continue;
      const ch = dec.decode(new Uint8Array([lead, t]));
      if (ch.length === 1 && ch !== '�') big5.add(ch);
    }
  }
  cache = new Set();
  for (const entry of st.split('|')) {
    const [k, ...v] = entry.split(' ');
    if (k && !v.includes(k) && !big5.has(k)) cache.add(k);
  }
  return cache;
}

/** OpenCC TWPhrases：中國大陸詞（繁體字形）→ 台灣詞，用來給出建議 */
export async function twPhraseMap() {
  const tw = (await import('opencc-js/dict/TWPhrases')).default;
  return new Map(tw.split('|').map((e) => { const [k, ...v] = e.split(' '); return [k, v.join('／')]; }));
}
