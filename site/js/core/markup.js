// 富文本標記解析（不碰 DOM；lint 與前端共用）
// 只允許兩種標記：[[id]] 與 [[id|顯示文字]]。段落以 "\n\n" 分隔。
// 前端用 parseRich() 的結果以 DOM API 建立節點（不得使用 innerHTML）。

export const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOKEN_RE = /\[\[([^\[\]|]*)(?:\|([^\[\]]*))?\]\]/g;

/**
 * 解析一段富文本。
 * @returns {{ nodes: Array<{t:'text', v:string}|{t:'link', id:string, label:string|null}>, errors: string[] }}
 */
export function parseRich(text) {
  const nodes = [];
  const errors = [];
  if (typeof text !== 'string') return { nodes, errors: ['不是字串'] };
  let last = 0;
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(text))) {
    if (m.index > last) nodes.push({ t: 'text', v: text.slice(last, m.index) });
    const id = m[1].trim();
    const label = m[2] === undefined ? null : m[2];
    if (!ID_RE.test(id)) errors.push(`非法的實體 id「${m[1]}」`);
    if (label !== null && label.trim() === '') errors.push(`[[${id}|]] 的顯示文字是空的`);
    nodes.push({ t: 'link', id, label });
    last = TOKEN_RE.lastIndex;
  }
  if (last < text.length) nodes.push({ t: 'text', v: text.slice(last) });
  // 殘留的半個標記
  for (const n of nodes) {
    if (n.t === 'text' && (n.v.includes('[[') || n.v.includes(']]'))) errors.push(`不成對的 [[ ]]：「${n.v.slice(0, 30)}」`);
  }
  return { nodes, errors };
}

/** 取出所有連結的 id（依出現順序，可能重複） */
export function linksOf(text) {
  return parseRich(text).nodes.filter((n) => n.t === 'link').map((n) => n.id);
}

/** 把標記展開成純文字；nameOf(id) 回傳實體名稱（找不到時回傳 id） */
export function expandText(text, nameOf) {
  return parseRich(text).nodes.map((n) => (n.t === 'text' ? n.v : n.label ?? nameOf(n.id) ?? n.id)).join('');
}

/** 切段落 */
export const paragraphs = (text) => String(text ?? '').split(/\n{2,}/);

/** 以字元（code point）計算長度，忽略空白 */
export const charLength = (s) => Array.from(String(s).replace(/\s+/g, '')).length;
