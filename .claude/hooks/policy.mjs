// 各 subagent 可寫入的路徑（相對於 repo 根目錄）。主 session（沒有 agent_type）不受限制。
// 規則：路徑以任一前綴開頭即允許；`deny` 優先於 `allow`。未列出的 agent 類型不受限制。

const ERA_YEARS = {
  'historian-classical': [-509, 475],
  'historian-medieval': [476, 1491],
  'historian-early-modern': [1492, 1788],
  'historian-modern': [1789, 9999],
};

const HISTORIAN = (name) => ({
  allow: [
    'data/entities/',
    'data/snapshots/maps/',
    'data/snapshots/meta/',
    `data/inbox/${name}/`,
    'data/sources/works/',
  ],
  // 快照的 maps/meta 只能寫自己時代的年份（檔名 s<year>.json，例如 s-500.json、s1815.json）
  snapshotEra: ERA_YEARS[name],
});

export const POLICY = {
  'reference-analyst': { allow: [] },
  'geodata-engineer': {
    allow: [
      'data/snapshots/geo/',
      'data/snapshots/names/',
      'data/snapshots/topology-baseline.json',
      'data/basemap/',
      'data/sources/downloads.lock.json',
      'scripts/geo/',
      'scripts/build/basemap.mjs',
      'scripts/build/snapshots.mjs',
      'site/assets/terrain/',
      'tests/unit/geo-',
    ],
  },
  'historian-classical': HISTORIAN('historian-classical'),
  'historian-medieval': HISTORIAN('historian-medieval'),
  'historian-early-modern': HISTORIAN('historian-early-modern'),
  'historian-modern': HISTORIAN('historian-modern'),
  'fact-checker': { allow: ['data/checks/'] },
  'final-auditor': { allow: ['docs/audit/'] },
  'zh-tw-editor': {
    allow: ['data/glossary/', 'data/entities/', 'data/snapshots/meta/', 'reports/'],
  },
  'entity-linker': {
    allow: ['data/entities/', 'data/cache/', 'data/inbox/', 'scripts/wikidata/', 'reports/'],
  },
  'frontend-engineer': {
    allow: ['site/js/', 'site/css/', 'site/index.html', 'site/i18n/', 'site/assets/icons/', 'scripts/build/importmap.mjs', 'tests/unit/'],
  },
  'qa-tester': { allow: ['tests/e2e/', 'playwright.config.js', 'reports/'] },
};

// 尚未登錄角色的通用 agent（general-purpose／claude）：只能寫 .cache/，等主 session 登錄後再寫
POLICY['unregistered'] = { allow: [] };

// 角色定義中的工具限制（以通用 agent 承擔角色時，由 hook 代為強制）
export const DENY_TOOLS = {
  'reference-analyst': ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'],
  'fact-checker': ['Bash', 'NotebookEdit'],
  'final-auditor': ['Bash', 'Edit', 'MultiEdit', 'NotebookEdit'],
};

// 所有具名 agent 一律禁止寫入的路徑
export const GLOBAL_DENY = ['data/ledger/', '.claude/', '.github/', 'LICENSE', 'CLAUDE.md'];

// 查核檔只有查核 agent 能寫
export const CHECK_WRITERS = new Set(['fact-checker']);

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const GENERIC = new Set(['general-purpose', 'claude']);

/**
 * 解析這次工具呼叫屬於哪個角色。
 * - 原生自訂 agent：agent_type 就是角色名。
 * - 通用 agent 承擔角色：主 session 派工後把 agent_id → 角色寫進 .cache/agent-roles.json。
 * - 主 session：回傳 null（不受限制）。
 */
export function resolveRole(input, root) {
  const t = input.agent_type;
  if (!t) return null;
  if (POLICY[t]) return t;
  if (GENERIC.has(t)) {
    try {
      const reg = JSON.parse(readFileSync(join(root, '.cache/agent-roles.json'), 'utf8'));
      if (input.agent_id && reg[input.agent_id]) return reg[input.agent_id];
    } catch { /* 尚無登錄表 */ }
    return 'unregistered';
  }
  return t; // Explore、Plan 等內建唯讀 agent：不在 POLICY 中，不受限制
}

export function snapshotYear(rel) {
  const m = /^data\/snapshots\/(?:maps|meta)\/s(-?\d+)\.json$/.exec(rel);
  return m ? Number(m[1]) : null;
}

/** 回傳 null 表示允許，否則回傳拒絕理由 */
export function checkWrite(agent, rel) {
  const p = POLICY[agent];
  if (!p) return null;
  if (GLOBAL_DENY.some((d) => rel === d || rel.startsWith(d))) return `${agent} 不得寫入 ${rel}（全域禁止）`;
  if (rel.startsWith('data/checks/') && !CHECK_WRITERS.has(agent)) return `只有 fact-checker 能寫入查核檔：${rel}`;
  // 私有暫存與私有建置目錄：除查核者外都可寫（.cache/ 被 gitignore）
  if (rel.startsWith('.cache/') && !['fact-checker', 'final-auditor'].includes(agent)) return null;
  if (agent === 'unregistered') return `尚未登錄角色（主 session 會在派工後立即登錄），請等候約 10 秒後重試同一個寫入`;
  if (!p.allow.some((a) => rel === a || rel.startsWith(a))) {
    return `${agent} 只能寫入：${p.allow.join('、') || '（無）'}；拒絕 ${rel}`;
  }
  if (p.snapshotEra) {
    const y = snapshotYear(rel);
    if (y !== null && (y < p.snapshotEra[0] || y > p.snapshotEra[1])) {
      return `${agent} 只負責 ${p.snapshotEra[0]}–${p.snapshotEra[1]} 年的快照；拒絕 ${rel}`;
    }
  }
  return null;
}

const GIT_WRITE = /\bgit\s+(commit|push|reset|checkout|switch|rebase|merge|stash|tag|rm|mv|restore|clean|cherry-pick|revert|am|apply)\b/;

/** Bash 指令的粗略守衛：禁止 git 寫入、禁止 build、禁止用 shell 寫入不屬於自己的關鍵目錄 */
export function checkBash(agent, cmd) {
  if (!POLICY[agent]) return null;
  if (GIT_WRITE.test(cmd)) return `subagent 不得執行 git 寫入指令（只有主 session 會 commit）`;
  if (/\bnpm\s+run\s+(build|ci)\b/.test(cmd)) return `subagent 不得執行 npm run build / ci（會寫入 dist/）；請用 npm run check，或 node scripts/build/build.mjs --out .cache/build-${agent}`;
  if (/scripts\/build\/build\.mjs/.test(cmd) && !/--check\b/.test(cmd) && !/--out\s+\.?\/?\.cache\//.test(cmd)) {
    return `subagent 建置時必須加 --out .cache/build-${agent}（dist/ 只由主 session 寫入）`;
  }
  const writesInto = (dir) => new RegExp(`(>|\\btee\\b|\\bcp\\b|\\bmv\\b|\\brm\\b|\\bsed\\s+-i)[^|;&]*${dir.replace(/[/.]/g, '\\$&')}`).test(cmd);
  if (!CHECK_WRITERS.has(agent) && writesInto('data/checks/')) return `只有 fact-checker 能寫入 data/checks/`;
  if (writesInto('data/ledger/')) return `寫入帳本只能由 hook 自動附加`;
  return null;
}
