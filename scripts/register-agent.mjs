#!/usr/bin/env node
// 主 session 用：把通用 agent 的 id 登錄為某個角色，讓 hooks 依角色套用寫入政策與帳本。
// 用法：node scripts/register-agent.mjs <agentId> <role> [<agentId> <role> ...]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const f = new URL('../.cache/agent-roles.json', import.meta.url);
mkdirSync(new URL('../.cache/', import.meta.url), { recursive: true });
let reg = {};
try { reg = JSON.parse(readFileSync(f, 'utf8')); } catch {}
const a = process.argv.slice(2);
for (let i = 0; i + 1 < a.length; i += 2) reg[a[i]] = a[i + 1];
writeFileSync(f, JSON.stringify(reg, null, 2) + '\n');
console.log(`registered ${a.length / 2} agent(s)`);
