#!/usr/bin/env node
// PostToolUse hook：把每次寫入附加到 data/ledger/writes.jsonl（{at, agent, tool, file}）。
// 出處稽核用它確認「查核者沒有寫過該實體」。帳本只能由本 hook 附加，不得手改。
import { appendFileSync, mkdirSync } from 'node:fs';
import { relative, resolve, join } from 'node:path';
import { resolveRole } from './policy.mjs';

let raw = '';
for await (const chunk of process.stdin) raw += chunk;
let input;
try { input = JSON.parse(raw); } catch { process.exit(0); }

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const ti = input.tool_input || {};
const fp = ti.file_path || ti.notebook_path;
if (!fp) process.exit(0);
const rel = relative(root, resolve(root, fp)).split('\\').join('/');
if (rel.startsWith('..') || /^(dist|reports|\.cache|node_modules|test-results)\//.test(rel) || rel.startsWith('data/ledger/')) process.exit(0);
if (!/^(data|site|scripts|tests|docs|skills)\//.test(rel)) process.exit(0);

const entry = { at: new Date().toISOString(), agent: resolveRole(input, root) || 'main', tool: input.tool_name, file: rel };
if (input.agent_id) entry.agent_id = input.agent_id;
try {
  mkdirSync(join(root, 'data/ledger'), { recursive: true });
  appendFileSync(join(root, 'data/ledger/writes.jsonl'), JSON.stringify(entry) + '\n');
} catch { /* 帳本寫入失敗不阻擋工作 */ }
process.exit(0);
