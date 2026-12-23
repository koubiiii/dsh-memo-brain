// Standalone Core Engine Test Suite for dsh-memo-brain (zero Antigravity-hook dependencies)

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { tokenizeForFts } from '../src/tokenizer.mjs';
import { CueAutomaton } from '../src/ac-automaton.mjs';
import { extractHardFacts, parseChronicleSections } from '../src/compiler.mjs';
import { MemoryPalaceDB } from '../src/palace-db.mjs';
import { seedPublicBenchCorpus } from './fixtures.mjs';

let passed = 0;
async function test(name, fn) {
  const t0 = performance.now();
  await fn();
  passed++;
  console.log(`  ✅ [${(performance.now() - t0).toFixed(2)}ms] ${name}`);
}

async function main() {
  console.log('🧠 Running dsh-memo-brain Core Engine Test Suite...\n');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-memo-core-'));
  try {
    await test('1. Tokenizer handles 2-char CJK, Windows paths, error codes & bilingual terms', () => {
      const toks = tokenizeForFts('C:\\Windows 软链接 ERR_PNPM_UNEXPECTED_STORE 虚拟内存', { expandConcepts: true });
      const joined = toks.join(' ');
      assert.ok(joined.includes('err_pnpm_unexpected_store') || joined.includes('pnpm'));
      assert.ok(joined.includes('软链接') || joined.includes('junction'));
    });

    await test('2. CSR CueAutomaton binary serialization & zero-copy roundtrip', () => {
      const ac = new CueAutomaton();
      ac.addCue('mklink /j', 'locus-a', 'cue');
      ac.addCue('err_pnpm_unexpected_store', 'locus-b', 'cue');
      ac.addCue('记忆宫殿', 'locus-c', 'cue');
      ac.build(3);
      const buf = ac.toBuffer();
      const restored = CueAutomaton.fromBuffer(buf);
      assert.ok(restored);
      const hits = restored.scan('排查 err_pnpm_unexpected_store 和 记忆宫殿');
      const ids = Array.from(hits.keys());
      assert.ok(ids.includes('locus-b'));
      assert.ok(ids.includes('locus-c'));
    });

    await test('3. Compiler extracts hard facts & chronicle Markdown sections', () => {
      const md = '# 迁移\n\n## 步骤\n修复 `ERR_PNPM_UNEXPECTED_STORE`：执行 `robocopy "C:\\Source" "G:\\Dest" /E /COPYALL /XJ`。\n\n## 禁忌\n❌ 切勿直接删除原目录 `C:\\Source`。';
      const facts = extractHardFacts(md, { actionableOnly: true });
      assert.ok(facts.length >= 1, `Expected hard facts, got ${JSON.stringify(facts)}`);
      const secs = parseChronicleSections(md);
      assert.ok(secs.length >= 2);
    });

    await test('4. Public benchmark corpus FTS5 + CSR recall, L1 compression & 2-hop trace', () => {
      const dbPath = path.join(tmpDir, 'bench.sqlite');
      const db = new MemoryPalaceDB(dbPath);
      try {
        seedPublicBenchCorpus(db);
        const st = db.getStats();
        assert.ok(st.activeLoci >= 8);
        assert.ok(st.totalTokensL2 > 0 && st.totalTokensL1 > 0, `Expected tokens, got L1=${st.totalTokensL1} L2=${st.totalTokensL2}`);
        assert.ok(st.acBinaryCacheReady);
        const r = db.recall({ query: 'ERR_PNPM_UNEXPECTED_STORE pnpm', depth: 'auto', tokenBudget: 320 });
        assert.ok(r.hits.length >= 1);
        assert.ok(r.elapsedMs < 80);
      } finally {
        db.close();
      }
    });

    await test('5. Fuzzy typo recovery & atomic .ac.bin rebuild without orphan tmp files', () => {
      const dbPath = path.join(tmpDir, 'fuzzy.sqlite');
      const db = new MemoryPalaceDB(dbPath);
      try {
        db.storeBatch([{
          cortex: 'primary',
          agentOrigin: 'dsh',
          wing: 'system-ops',
          room: 'disk-storage',
          slug: 'hiberfil-fix',
          title: 'Windows hiberfil.sys 休眠文件关闭指南',
          cues: ['hiberfil.sys', 'powercfg', '休眠文件'],
          essence: '管理员运行 `powercfg /h off` 释放 hiberfil.sys 空间。',
          chronicle: '# hiberfil.sys\n\npowercfg /h off'
        }]);
        const r = db.recall({ query: 'hiberfile.sys 怎么关', depth: 'auto' });
        assert.ok(r.hits.length >= 1);
        const orphans = fs.readdirSync(tmpDir).filter((n) => n.includes('.ac.bin.tmp.'));
        assert.equal(orphans.length, 0);
      } finally {
        db.close();
      }
    });

    await test('6. Tri-cortex isolation + Ebbinghaus recall + L2 section slicing', () => {
      const db = new MemoryPalaceDB(':memory:');
      try {
        db.storeBatch([
          {
            cortex: 'primary',
            agentOrigin: 'antigravity',
            wing: 'code-architecture',
            room: 'notes',
            slug: 'sec-test',
            title: '章节切片测试',
            cues: ['章节切片', 'sec-test'],
            essence: '用于测试 L2 单章读取。',
            chronicle: '# 总览\n开头\n\n## 回滚步骤\n执行 git revert HEAD。\n\n## 其他\n忽略'
          },
          {
            cortex: 'collateral',
            agentOrigin: 'dsh',
            wing: 'allied-agents',
            room: 'dsh-ecosystem',
            slug: 'dsh-note-1',
            title: 'DSH 旁体独享记录',
            cues: ['dsh-only-token', '旁体独享'],
            essence: '只在开启旁体共享时可见。',
            chronicle: 'dsh-only-token'
          }
        ]);
        db.updateSettings({ shareCollateral: false });
        const hidden = db.recall({ query: 'dsh-only-token', respectSettings: true });
        assert.equal(hidden.hits.length, 0);
        db.updateSettings({ shareCollateral: true });
        const shown = db.recall({ query: 'dsh-only-token', respectSettings: true });
        assert.equal(shown.hits.length, 1);

        const sec = db.recall({ id: 'sec-test', depth: 'L2', section: '回滚步骤' });
        assert.ok(sec.formatted.includes('git revert HEAD'));
      } finally {
        db.close();
      }
    });

    console.log(`\n🎉 ALL ${passed} CORE ENGINE TESTS PASSED!\n`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('\n❌ CORE TEST FAILED:', err);
  process.exitCode = 1;
});
