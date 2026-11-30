#!/usr/bin/env node
// PreToolUse hook：依 agent_type 限制 subagent 可寫入的路徑（政策見 policy.mjs）。
// exit 2 = 拒絕這次工具呼叫，stderr 會回饋給該 agent。
import { relative, resolve } from 'node:path';
import { checkWrite, checkBash, resolveRole, DENY_TOOLS } from './policy.mjs';

let raw = '';
for await (const chunk of process.stdin) raw += chunk;
let input;
try { input = JSON.parse(raw); } catch { process.exit(0); }

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const agent = resolveRole(input, root);
if (!agent) process.exit(0); // 主 session 不受限制

const tool = input.tool_name;
const ti = input.tool_input || {};
let reason = null;

if ((DENY_TOOLS[agent] || []).includes(tool)) {
  reason = `${agent} 的角色定義不允許使用 ${tool}`;
} else if (tool === 'Bash') {
  reason = checkBash(agent, String(ti.command || ''));
} else {
  const fp = ti.file_path || ti.notebook_path;
  if (fp) {
    const rel = relative(root, resolve(root, fp)).split('\\').join('/');
    if (rel.startsWith('..')) reason = `${agent} 不得寫入專案目錄以外的路徑：${fp}`;
    else reason = checkWrite(agent, rel);
  }
}

if (reason) {
  process.stderr.write(`[guard-paths] ${reason}\n`);
  process.exit(2);
}
process.exit(0);
