#!/usr/bin/env node
// 完整 CI（本機與 GitHub Actions 相同）：build → lint（嚴格）→ 拓撲 → 效能 → 單元測試 → 端對端測試
// 用法：node scripts/ci.mjs [--skip-e2e]
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const skipE2E = process.argv.includes('--skip-e2e');
const steps = [
  ['build', ['node', 'scripts/build/build.mjs']],
  ['lint（嚴格）', ['node', 'scripts/lint/index.mjs', '--strict', '--quiet']],
  ['拓撲稽核', ['node', 'scripts/geo/audit-topology.mjs', '--check'], 'scripts/geo/audit-topology.mjs'],
  ['效能預算', ['node', 'scripts/perf-budget.mjs']],
  ['單元測試', ['node', '--test', 'tests/unit/']],
  ['端對端測試', ['npx', 'playwright', 'test'], 'tests/e2e'],
];
const t0 = Date.now();
for (const [label, cmd, needs] of steps) {
  if (needs && !existsSync(needs)) { console.log(`\n— ${label}：略過（${needs} 尚不存在）`); continue; }
  if (label === '端對端測試' && skipE2E) { console.log(`\n— ${label}：略過（--skip-e2e）`); continue; }
  console.log(`\n▶ ${label}：${cmd.join(' ')}`);
  const r = spawnSync(cmd[0], cmd.slice(1), { stdio: 'inherit' });
  if (r.status !== 0) { console.error(`\n✗ CI 失敗於「${label}」`); process.exit(r.status ?? 1); }
}
console.log(`\n✓ CI 全部通過（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
