// Multi-round verification test suite for dsh-memo-brain v1.0.0
// Tests:
//   1. Headless 5-tool MCP surface (no ui:// resources, no palace_panel / ui_* tools)
//   2. Strict Shared-Mode Tri-Cortex Read/Write Isolation (blocks reflection leak & primary overwrite)
//   3. DSH Session Adapter (.jsonl + multi-frame .jsonl.zstd + idempotency + noise filter)
//   4. adapt-dsh.mjs install / idempotency / backup / uninstall preserving unrelated YAML
//   5. Dual-process concurrent read/write stress test (Antigravity + DSH on same WAL DB + .ac.bin)
//   6. Real DSH bundled node.exe v24.21.0 stdio MCP handshake (if present)

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MemoryPalaceDB } from '../src/palace-db.mjs';
import { syncDshSessionsToPalace, readDshSessionFile } from '../src/dsh-session-adapter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MCP_SCRIPT = path.join(ROOT, 'src', 'mcp-server.mjs');
const ADAPT_SCRIPT = path.join(ROOT, 'scripts', 'adapt-dsh.mjs');

class McpClient {
  constructor(nodeBin, env = {}) {
    this.child = spawn(nodeBin, [MCP_SCRIPT], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...env },
      windowsHide: true
    });
    this.buf = '';
    this.stderr = '';
    this.nextId = 1;
    this.pending = new Map();
    this.child.stderr.on('data', (d) => { this.stderr += d.toString('utf8'); });
    this.child.stdout.on('data', (d) => {
      this.buf += d.toString('utf8');
      let nl;
      while ((nl = this.buf.indexOf('\n')) !== -1) {
        const line = this.buf.slice(0, nl).trim();
        this.buf = this.buf.slice(nl + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          const cb = this.pending.get(msg.id);
          if (cb) {
            this.pending.delete(msg.id);
            cb.resolve(msg);
          }
        } catch {}
      }
    });
  }

  request(method, params = {}, timeoutMs = 8000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`RPC timeout on ${method}: ${this.stderr}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (msg) => { clearTimeout(timer); resolve(msg); }
      });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  async callTool(name, args = {}) {
    const msg = await this.request('tools/call', { name, arguments: args });
    assert.ok(msg.result, `Expected result for ${name}, got ${JSON.stringify(msg)}`);
    return msg.result;
  }

  close() {
    try { this.child.kill(); } catch {}
  }
}

function runCmd(nodeBin, args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(nodeBin, args, { env: { ...process.env, ...env }, windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('close', (code) => {
      if (code === 0) resolve({ out, err, code });
      else reject(new Error(`cmd failed (${code}): ${err || out}`));
    });
  });
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✅ ${name}`);
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-memo-test-'));
  console.log(`🧪 Running dsh-memo-brain adapter tests in ${tmpDir}\n`);

  try {
    // 1. Seed a realistic shared tri-cortex DB (primary + reflection + collateral)
    const sharedDbPath = path.join(tmpDir, 'shared.sqlite');
    {
      const db = new MemoryPalaceDB(sharedDbPath);
      db.storeBatch([
        {
          cortex: 'primary',
          agentOrigin: 'antigravity',
          wing: 'system-ops',
          room: 'disk-storage',
          slug: 'primary-mklink-guide',
          title: 'C盘目录联接迁移规范 mklink',
          cues: ['mklink', 'robocopy', 'c盘迁移'],
          essence: '使用 robocopy /E /COPYALL /XJ 复制后用 cmd /c mklink /J 创建联接。',
          chronicle: '# mklink 规范\n\n完整步骤。'
        },
        {
          cortex: 'reflection',
          agentOrigin: 'antigravity',
          wing: 'meta-reflection',
          room: 'owner-understanding',
          slug: 'secret-owner-reflection',
          title: '主人偏好极密感悟 ZQX-9991',
          cues: ['zqx-9991', '极密感悟', 'owner-secret'],
          essence: '绝密反重力感悟 token=ZQX-9991。',
          chronicle: '# 绝密感悟\n\nZQX-9991 不应被 DSH 读到。'
        }
      ]);
      db.close();
    }

    // Test 1: Headless 5-tool MCP surface
    await test('1. Headless MCP exposes exact 5 tools and omits ui:// resources', async () => {
      const cli = new McpClient(process.execPath, {
        DSH_MEMO_DB: sharedDbPath,
        DSH_MEMO_AGENT: 'dsh',
        DSH_MEMO_DEFAULT_CORTEX: 'collateral',
        DSH_MEMO_ALLOWED_CORTICES: 'primary,collateral',
        DSH_MEMO_WRITE_CORTICES: 'collateral',
        DSH_MEMO_HEADLESS: '1',
        DSH_MEMO_NO_SEED: '1'
      });
      try {
        const init = await cli.request('initialize', { protocolVersion: '2025-11-25' });
        assert.equal(init.result.serverInfo.name, 'dsh-memo-brain');
        assert.equal(init.result.capabilities.resources, undefined);
        const list = await cli.request('tools/list');
        const names = list.result.tools.map((t) => t.name).sort();
        assert.deepEqual(names, ['palace_consolidate', 'palace_evolve', 'palace_navigate', 'palace_recall', 'palace_store']);
      } finally {
        cli.close();
      }
    });

    // Test 2: Strict Shared-Mode Read/Write Isolation
    await test('2. Shared-mode strictly blocks reflection leaks & primary/reflection overwrites', async () => {
      const cli = new McpClient(process.execPath, {
        DSH_MEMO_DB: sharedDbPath,
        DSH_MEMO_AGENT: 'dsh',
        DSH_MEMO_DEFAULT_CORTEX: 'collateral',
        DSH_MEMO_ALLOWED_CORTICES: 'primary,collateral',
        DSH_MEMO_WRITE_CORTICES: 'collateral',
        DSH_MEMO_HEADLESS: '1',
        DSH_MEMO_NO_SEED: '1'
      });
      try {
        // Read primary OK
        const rPrim = await cli.callTool('palace_recall', { query: 'mklink robocopy' });
        assert.ok(rPrim.content[0].text.includes('primary-mklink-guide'));

        // Read reflection MUST be blocked across all paths!
        const rRef1 = await cli.callTool('palace_recall', { query: 'ZQX-9991 极密感悟' });
        assert.ok(!rRef1.content[0].text.includes('ZQX-9991'));
        const rRef2 = await cli.callTool('palace_recall', { query: 'ZQX-9991', cortex: 'all' });
        assert.ok(!rRef2.content[0].text.includes('ZQX-9991'));
        const rRef3 = await cli.callTool('palace_recall', { cortex: 'reflection', query: 'ZQX-9991' });
        assert.ok(rRef3.content[0].text.includes('分区读取受限'));
        const rRef4 = await cli.callTool('palace_recall', { id: 'secret-owner-reflection', depth: 'L2' });
        assert.ok(rRef4.content[0].text.includes('分区读取受限'));
        const nav = await cli.callTool('palace_navigate', { view: 'overview', cortex: 'all' });
        assert.ok(!nav.content[0].text.includes('secret-owner-reflection'));

        // Write default -> collateral + agentOrigin='dsh', pinned downgraded to critical
        const wDef = await cli.callTool('palace_store', {
          slug: 'dsh-bili-cookie-fix',
          title: 'B站 Cookie 9333 续期记录',
          cues: ['9333', 'bili-cookie'],
          essence: '通过 Edge CDP 9333 刷新 Cookie，严禁明文打印。',
          importance: 'pinned'
        });
        assert.equal(wDef.isError, undefined);
        const saved = wDef.structuredContent.stored[0];
        assert.equal(saved.cortex, 'collateral');
        assert.equal(saved.agentOrigin, 'dsh');
        assert.notEqual(saved.importance, 'pinned');

        // Write to primary/reflection MUST fail
        const wPrim = await cli.callTool('palace_store', { cortex: 'primary', title: '越权写主体', essence: 'fail' });
        assert.equal(wPrim.isError, true);
        const wRef = await cli.callTool('palace_store', { cortex: 'reflection', title: '越权写感悟', essence: 'fail' });
        assert.equal(wRef.isError, true);

        // Overwrite existing primary slug MUST fail
        const wOvr = await cli.callTool('palace_store', { cortex: 'collateral', slug: 'primary-mklink-guide', title: '劫持', essence: 'fail' });
        assert.equal(wOvr.isError, true);

        // Delete existing primary slug via evolve MUST fail
        const eDel = await cli.callTool('palace_evolve', { action: 'delete', id: 'primary-mklink-guide' });
        assert.equal(eDel.isError, true);
      } finally {
        cli.close();
      }
    });

    // Test 3: DSH Session Adapter (.jsonl + multi-frame .jsonl.zstd + idempotency)
    await test('3. DSH session adapter parses .jsonl and multi-frame .jsonl.zstd idempotently', async () => {
      const sessDir = path.join(tmpDir, 'dsh-sessions');
      fs.mkdirSync(sessDir, { recursive: true });

      // Plain high-signal JSONL
      const highJsonl = [
        { role: 'user', content: 'pnpm 迁移 G 盘后报 ERR_PNPM_UNEXPECTED_STORE 怎么办？' },
        { role: 'assistant', content: '根因是旧锁目录残留。已修复：切勿直接删除数据目录，执行 pnpm store path 核对到 G:\\.pnpm-store\\v11 后运行 pnpm install --force 即可解决。' }
      ].map((x) => JSON.stringify(x)).join('\n');
      fs.writeFileSync(path.join(sessDir, 'high_fix.jsonl'), highJsonl, 'utf8');

      // Low-signal chatter JSONL (>150 bytes so it enters the content signal filter!)
      const lowJsonl = [
        { role: 'user', content: '早上好呀，今天天气真不错呢，刚喝完一杯热乎乎的豆浆准备休息一会儿。' },
        { role: 'assistant', content: '早上好呀！听起来很惬意呢，今天有什么轻松的安排或者想随便聊聊的话题吗？随时叫我哦～' },
        { role: 'user', content: '没什么特别的事，就是过来打个招呼，晚点再说啦。' }
      ].map((x) => JSON.stringify(x)).join('\n');
      fs.writeFileSync(path.join(sessDir, 'chatter.jsonl'), lowJsonl, 'utf8');

      // Multi-frame Zstd JSONL (if Node build exposes zstdCompressSync)
      let expectCandidates = 1;
      if (typeof zlib.zstdCompressSync === 'function') {
        const f1 = zlib.zstdCompressSync(Buffer.from(JSON.stringify({ role: 'user', content: 'api.bilibili.com 频繁超时 ConnectTimeout 怎么排查？' }) + '\n'));
        const f2 = zlib.zstdCompressSync(Buffer.from(JSON.stringify({ role: 'assistant', content: '根因是 DNS 解析到死 IP。已修复：使用 bili-dns-fix.cjs 固定可用 CDN IP，务必加上 --noproxy "*" 测试本地端口 8794。' }) + '\n'));
        fs.writeFileSync(path.join(sessDir, 'bili_timeout.jsonl.zstd'), Buffer.concat([f1, f2]));
        const parsedZ = readDshSessionFile(path.join(sessDir, 'bili_timeout.jsonl.zstd'));
        assert.equal(parsedZ.length, 2);
        expectCandidates = 2;
      }

      const db = new MemoryPalaceDB(path.join(tmpDir, 'sess_test.sqlite'));
      try {
        const r1 = syncDshSessionsToPalace(db, { sessionsDir: sessDir, targetCortex: 'collateral', agentOrigin: 'dsh' });
        assert.equal(r1.storedCount, expectCandidates);
        assert.equal(r1.skippedLowSignal, 1);

        // Second run must be strictly idempotent
        const r2 = syncDshSessionsToPalace(db, { sessionsDir: sessDir, targetCortex: 'collateral', agentOrigin: 'dsh' });
        assert.equal(r2.storedCount, 0);
        assert.equal(r2.skippedExisting, expectCandidates);
      } finally {
        db.close();
      }
    });

    // Test 4: adapt-dsh.mjs install / idempotency / backup / uninstall
    await test('4. adapt-dsh.mjs preserves unrelated YAML, is idempotent, and uninstalls cleanly', async () => {
      const patchFile = path.join(tmpDir, 'cordis.patch.yml');
      const original = [
        '- id: ui-chat',
        "  name: '@deepseek-ai/dsh-client-ui-chat'",
        '',
        '# === qq-bridge MCP BEGIN ===',
        '- insert:',
        '    - id: mcp-snowluma',
        "      name: '@deepseek-ai/dsh-mcp-client'",
        '# === qq-bridge MCP END ===',
        ''
      ].join('\n');
      fs.writeFileSync(patchFile, original, 'utf8');

      await runCmd(process.execPath, [ADAPT_SCRIPT, 'install', '--shared-agy', '--patch', patchFile, '--agy-db', sharedDbPath]);
      const after1 = fs.readFileSync(patchFile, 'utf8');
      assert.ok(after1.includes('mcp-snowluma'));
      assert.ok(after1.includes('mcp-dsh-memo-brain'));
      assert.ok(after1.includes("DSH_MEMO_WRITE_CORTICES: 'collateral'"));
      assert.equal((after1.match(/dsh-memo-brain MCP BEGIN/g) || []).length, 1);

      // Re-install idempotency
      await runCmd(process.execPath, [ADAPT_SCRIPT, 'install', '--shared-agy', '--patch', patchFile, '--agy-db', sharedDbPath]);
      const after2 = fs.readFileSync(patchFile, 'utf8');
      assert.equal(after2, after1);
      assert.equal((after2.match(/dsh-memo-brain MCP BEGIN/g) || []).length, 1);

      // Uninstall cleanly restores original unrelated content
      await runCmd(process.execPath, [ADAPT_SCRIPT, 'uninstall', '--patch', patchFile]);
      const afterUn = fs.readFileSync(patchFile, 'utf8');
      assert.ok(afterUn.includes('mcp-snowluma'));
      assert.ok(!afterUn.includes('mcp-dsh-memo-brain'));
      const backups = fs.readdirSync(tmpDir).filter((n) => n.startsWith('cordis.patch.yml.memo-bak-'));
      assert.ok(backups.length >= 2);
    });

    // Test 5: Dual-process concurrent stress test (Antigravity + DSH hammering same SQLite WAL DB)
    await test('5. Dual-process concurrent stress test (20+20 writes & reads, zero corruption/leaks)', async () => {
      const raceDb = path.join(tmpDir, 'race.sqlite');
      const agy = new McpClient(process.execPath, {
        DSH_MEMO_DB: raceDb,
        DSH_MEMO_AGENT: 'antigravity',
        DSH_MEMO_DEFAULT_CORTEX: 'primary',
        DSH_MEMO_ALLOWED_CORTICES: 'all',
        DSH_MEMO_WRITE_CORTICES: 'all',
        DSH_MEMO_HEADLESS: '1',
        DSH_MEMO_NO_SEED: '1'
      });
      const dsh = new McpClient(process.execPath, {
        DSH_MEMO_DB: raceDb,
        DSH_MEMO_AGENT: 'dsh',
        DSH_MEMO_DEFAULT_CORTEX: 'collateral',
        DSH_MEMO_ALLOWED_CORTICES: 'primary,collateral',
        DSH_MEMO_WRITE_CORTICES: 'collateral',
        DSH_MEMO_HEADLESS: '1',
        DSH_MEMO_NO_SEED: '1'
      });
      try {
        const tasks = [];
        for (let i = 0; i < 20; i++) {
          tasks.push(
            agy.callTool('palace_store', {
              slug: `agy-race-${i}`,
              title: `Antigravity 并发项 ${i}`,
              cues: [`agyrace${i}`, 'concurrent'],
              essence: `AGY 写入记录 ${i}`
            }),
            dsh.callTool('palace_store', {
              slug: `dsh-race-${i}`,
              title: `DSH 并发项 ${i}`,
              cues: [`dshrace${i}`, 'concurrent'],
              essence: `DSH 写入记录 ${i}`
            })
          );
          if (i % 4 === 3) {
            tasks.push(
              agy.callTool('palace_recall', { query: `concurrent dshrace${i}` }),
              dsh.callTool('palace_recall', { query: `concurrent agyrace${i}` })
            );
          }
        }
        const results = await Promise.all(tasks);
        for (const r of results) assert.equal(r.isError, undefined, JSON.stringify(r));

        const checkDb = new MemoryPalaceDB(raceDb);
        try {
          const st = checkDb.getStats();
          assert.equal(st.byCortex.primary.count, 20);
          assert.equal(st.byCortex.collateral.count, 20);
          assert.equal(st.activeLoci, 40);
        } finally {
          checkDb.close();
        }
        const orphanTmp = fs.readdirSync(tmpDir).filter((n) => n.includes('.ac.bin.tmp.'));
        assert.equal(orphanTmp.length, 0);
      } finally {
        agy.close();
        dsh.close();
      }
    });

    // Test 6: Real DSH bundled Node runtime handshake (if installed)
    const dshNode = path.join(os.homedir(), '.dsh', 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'node', 'bin', 'node.exe');
    if (fs.existsSync(dshNode)) {
      await test(`6. Real DSH bundled Node runtime MCP handshake (${dshNode})`, async () => {
        const cli = new McpClient(dshNode, {
          DSH_MEMO_DB: sharedDbPath,
          DSH_MEMO_AGENT: 'dsh',
          DSH_MEMO_DEFAULT_CORTEX: 'collateral',
          DSH_MEMO_ALLOWED_CORTICES: 'primary,collateral',
          DSH_MEMO_WRITE_CORTICES: 'collateral',
          DSH_MEMO_HEADLESS: '1',
          DSH_MEMO_NO_SEED: '1'
        });
        try {
          const init = await cli.request('initialize', { protocolVersion: '2025-11-25' });
          assert.equal(init.result.serverInfo.name, 'dsh-memo-brain');
          const rec = await cli.callTool('palace_recall', { query: 'mklink' });
          assert.ok(rec.content[0].text.includes('primary-mklink-guide'));
        } finally {
          cli.close();
        }
      });
    } else {
      console.log('  ⏭️ 6. DSH bundled node.exe not present on this machine (skipped)');
    }

    console.log(`\n🎉 ALL ${passed} DSH ADAPTER TESTS PASSED!\n`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('\n❌ TEST FAILED:', err);
  process.exitCode = 1;
});
