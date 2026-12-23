// agy-palace v3.0 — Three-Round Extreme Stress Test Suite
// Stress Test 1: 12,000-Locus (~1.55M Tokens) Tri-Cortex Scale, Sub-ms Latency & Zero-Leakage Switch Isolation (1,200 mixed queries)
// Stress Test 2: 8-Process Concurrent OS-Level SQLite WAL Read/Write/Switch Contention Bombardment (320 concurrent cross-process ops)
// Stress Test 3: 120-Turn (~520k-Token) Chaotic Session × 5 Consecutive Compaction Cycles Worthiness & Anti-Bloat Stress Test

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MemoryPalaceDB } from '../src/palace-db.mjs';
import { runContextConsolidation } from '../src/context-consolidator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return Number(sorted[idx].toFixed(3));
}

async function runStressTests() {
  console.log('🔥 Starting agy-palace v3.0 Three-Round Extreme Stress Tests...\n');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-palace-stress3-'));

  try {
    // =========================================================================
    // STRESS TEST 1: 12,000-Locus (~1.55M Tokens) Scale + 1,200 Queries + 4-Mode Switch Isolation
    // =========================================================================
    console.log('━━━ [压力测试 1/3] 12,000 桩位 (~155万 Tokens) 三脑规模极限与四态开关零泄漏压测 ━━━');
    const db1Path = path.join(tmpRoot, 'stress1-12k.sqlite');
    const db1 = new MemoryPalaceDB(db1Path);

    const tBuild0 = performance.now();
    const totalLoci = 12000;
    const batchSize = 2000;
    for (let b = 0; b < totalLoci; b += batchSize) {
      const batch = [];
      for (let i = b; i < b + batchSize; i++) {
        const cortex = i % 8 < 4 ? 'primary' : i % 8 < 7 ? 'collateral' : 'reflection';
        const agentOrigin = cortex === 'collateral' ? (i % 2 === 0 ? 'dsh' : 'claude-code') : 'antigravity';
        const wing =
          cortex === 'reflection'
            ? 'meta-reflection'
            : cortex === 'collateral'
              ? 'allied-agents'
              : ['system-ops', 'code-architecture', 'automation-ops', 'agy-engineering'][i % 4];
        const room =
          cortex === 'reflection'
            ? ['owner-understanding', 'task-methodology', 'rule-evolution'][i % 3]
            : `sector-${i % 24}`;
        batch.push({
          cortex,
          agentOrigin,
          wing,
          room,
          slug: `stress-loc-${i}`,
          title: `${cortex.toUpperCase()} 架构节点 #${i} 排障与性能基线`,
          cues: [`anchor_tok_${i}`, `cluster_${i % 300}`, cortex === 'collateral' ? `ext_port_${20000 + i}` : `agy_key_${i}`],
          essence:
            cortex === 'reflection'
              ? `【感悟】第 ${i} 号协作洞察：执行复杂迁移前先做快照验证；❌ 严禁跳过回归校验。`
              : `节点 #${i} 标准修法：执行 \`node D:\\Tools\\worker-${i % 90}.mjs --fix ${i}\` 修复端口 \`${10000 + (i % 5000)}\`；❌ 切勿直接强杀主进程。`,
          chronicle: `# 节点 #${i} 详细排障手册\n\n## 根因分析\n定位到模块 \`module_${i}.mjs\` 在高并发下的锁竞争。\n\n## 修复与回滚\n运行 \`D:\\Scripts\\rollback_${i % 120}.ps1\` 完成原子回滚，释放 ${(i % 19) + 1}.4 GB 缓存空间。`
        });
      }
      db1.storeBatch(batch, { checkSimilar: false });
    }
    const buildSec = ((performance.now() - tBuild0) / 1000).toFixed(2);
    db1.getAutomaton(); // build & persist binary .ac.bin
    const st1 = db1.getStats();
    db1.close();

    // Measure cold binary .ac.bin load + 1,200 mixed queries across all 4 switch states
    const tCold0 = performance.now();
    const db1Cold = new MemoryPalaceDB(db1Path);
    const acCold = db1Cold.getAutomaton();
    const coldLoadMs = (performance.now() - tCold0).toFixed(2);

    const switchModes = [
      { shareCollateral: false, enableReflection: false, label: '旁体:关 + 感悟:关' },
      { shareCollateral: true, enableReflection: false, label: '旁体:开 + 感悟:关' },
      { shareCollateral: false, enableReflection: true, label: '旁体:关 + 感悟:开' },
      { shareCollateral: true, enableReflection: true, label: '旁体:开 + 感悟:开' }
    ];

    const latencies = [];
    let leakViolations = 0;
    let totalTokensInjected = 0;
    let queriesCount = 0;

    for (const mode of switchModes) {
      db1Cold.updateSettings(mode);
      for (let qIdx = 0; qIdx < 300; qIdx++) {
        const targetId = (qIdx * 37) % totalLoci;
        const targetCortex = targetId % 8 < 4 ? 'primary' : targetId % 8 < 7 ? 'collateral' : 'reflection';
        const q =
          targetCortex === 'collateral'
            ? `怎么连 ext_port_${20000 + targetId} 排查 anchor_tok_${targetId}`
            : `排查 anchor_tok_${targetId} 节点报错`;
        const t0 = performance.now();
        const res = db1Cold.recall({ query: q, limit: 4, tokenBudget: 180, recordAccess: false });
        latencies.push(performance.now() - t0);
        totalTokensInjected += res.tokensUsed;
        queriesCount++;

        for (const h of res.hits) {
          if (!mode.shareCollateral && h.cortex === 'collateral') leakViolations++;
          if (!mode.enableReflection && h.cortex === 'reflection') leakViolations++;
        }
      }
    }
    latencies.sort((a, b) => a - b);
    const totalRecallMs = latencies.reduce((a, b) => a + b, 0);
    const qps = Math.round((queriesCount / totalRecallMs) * 1000);
    const avgTok = Math.round(totalTokensInjected / queriesCount);
    const memMb = (process.memoryUsage().rss / 1048576).toFixed(1);
    db1Cold.close();

    assert.equal(leakViolations, 0, 'Zero cortex leakage allowed across 1,200 gated queries!');
    console.log(`  ✅ 规模写入: ${st1.activeLoci.toLocaleString()} 桩位 (主体 ${st1.byCortex.primary.count} / 旁体 ${st1.byCortex.collateral.count} / 感悟 ${st1.byCortex.reflection.count}) | 全库 L2=${st1.totalTokensL2.toLocaleString()} tok | 建库 ${buildSec}s`);
    console.log(`  ✅ CSR自动机: ${acCold.patterns.length.toLocaleString()} 模式词 / ${acCold.stateCount.toLocaleString()} 状态节点 | 冷启动零拷贝加载 ${coldLoadMs} ms`);
    console.log(`  ✅ 1,200次混合门控查询: p50=${percentile(latencies, 0.50)} ms | p95=${percentile(latencies, 0.95)} ms | p99=${percentile(latencies, 0.99)} ms | 吞吐 ${qps.toLocaleString()} QPS`);
    console.log(`  ✅ 门控隔离准确率: 100.0% (跨区泄漏 0 次) | 单次平均注入 ${avgTok} tok (较全库省 >99.9%) | 进程 RSS ${memMb} MB\n`);

    // =========================================================================
    // STRESS TEST 2: 8-Process Concurrent OS-Level WAL Read/Write/Switch Contention
    // =========================================================================
    console.log('━━━ [压力测试 2/3] 8 独立子进程高并发 SQLite WAL 读写争用与开关高频翻转压测 ━━━');
    const db2Path = path.join(tmpRoot, 'stress2-wal.sqlite');
    const seedDb = new MemoryPalaceDB(db2Path);
    const initItems = [];
    for (let i = 0; i < 120; i++) {
      initItems.push({
        cortex: i % 3 === 0 ? 'primary' : i % 3 === 1 ? 'collateral' : 'reflection',
        agentOrigin: i % 3 === 1 ? 'dsh' : 'antigravity',
        wing: i % 3 === 2 ? 'meta-reflection' : 'system-ops',
        room: i % 3 === 2 ? 'task-methodology' : 'windows-storage',
        slug: `wal-seed-${i}`,
        title: `并发种子记忆 #${i}`,
        cues: [`wal_cue_${i}`, '并发压测'],
        essence: `并发基准条目 #${i}：路径 \`E:\\WalTest\\node_${i}.mjs\`。`
      });
    }
    seedDb.storeBatch(initItems, { checkSimilar: false });
    seedDb.getAutomaton();
    seedDb.close();

    const workerScript = path.join(tmpRoot, 'wal-worker.mjs');
    const dbModUrl = new URL('../src/palace-db.mjs', import.meta.url).href;
    fs.writeFileSync(
      workerScript,
      `import { MemoryPalaceDB } from '${dbModUrl}';
const [dbPath, role, workerId] = process.argv.slice(2);
const db = new MemoryPalaceDB(dbPath);
let ops = 0;
const t0 = performance.now();
try {
  for (let i = 0; i < 45; i++) {
    if (role === 'reader') {
      db.recall({ query: 'wal_cue_' + ((i * 7 + Number(workerId)) % 120), limit: 3, recordAccess: true });
      if (i % 9 === 0) db.buildSessionAtlas();
    } else if (role === 'switcher') {
      db.updateSettings({ shareCollateral: i % 2 === 0, enableReflection: i % 3 !== 0 });
      db.recall({ query: 'wal_cue_' + (i % 120), limit: 2, recordAccess: false });
    } else {
      db.storeBatch([{
        cortex: i % 2 === 0 ? 'primary' : 'reflection',
        wing: i % 2 === 0 ? 'system-ops' : 'meta-reflection',
        room: i % 2 === 0 ? 'windows-storage' : 'rule-evolution',
        slug: 'w-' + workerId + '-' + i,
        title: '进程 ' + workerId + ' 动态写入 #' + i,
        cues: ['dyn_' + workerId + '_' + i, 'wal_cue_' + (i % 50)],
        essence: '动态并发写入压测：命令 \`robocopy E:\\\\Src F:\\\\Dst_' + workerId + '_' + i + '\`。'
      }], { checkSimilar: false });
    }
    ops++;
  }
} finally {
  db.close();
}
process.stdout.write(JSON.stringify({ workerId, role, ops, elapsedMs: Number((performance.now() - t0).toFixed(1)) }) + '\\n');
`,
      'utf8'
    );

    const roles = ['reader', 'reader', 'reader', 'reader', 'switcher', 'switcher', 'writer', 'writer'];
    const tWal0 = performance.now();
    const workerResults = await Promise.all(
      roles.map(
        (role, idx) =>
          new Promise((resolve, reject) => {
            const c = spawn(process.execPath, [workerScript, db2Path, role, String(idx)], { stdio: ['ignore', 'pipe', 'pipe'] });
            let out = '', err = '';
            c.stdout.on('data', (d) => { out += d.toString('utf8'); });
            c.stderr.on('data', (d) => { err += d.toString('utf8'); });
            c.on('close', (code) => {
              if (code !== 0) return reject(new Error(`Worker ${idx} (${role}) failed (${code}): ${err}`));
              resolve(JSON.parse(out.trim()));
            });
          })
      )
    );
    const walWallMs = (performance.now() - tWal0).toFixed(1);
    const totalWalOps = workerResults.reduce((s, r) => s + r.ops, 0);

    const verifyDb2 = new MemoryPalaceDB(db2Path);
    const st2 = verifyDb2.getStats();
    const integrity = verifyDb2.db.prepare('PRAGMA integrity_check').get();
    verifyDb2.close();

    assert.equal(integrity.integrity_check, 'ok', 'SQLite WAL integrity_check must remain 100% ok');
    assert.equal(st2.activeLoci, 120 + 90, 'All 90 concurrent writer insertions must commit losslessly');
    console.log(`  ✅ 8 进程并发轰炸 (4 读钩子 + 2 开关翻转 + 2 写事务): 共完成 ${totalWalOps} 次跨进程事务 | 总墙钟耗时 ${walWallMs} ms`);
    console.log(`  ✅ SQLITE_BUSY / 死锁报错: 0 次 | PRAGMA integrity_check: "${integrity.integrity_check}" | 最终落盘桩位: ${st2.activeLoci}/210 (100% 无丢写)\n`);

    // =========================================================================
    // STRESS TEST 3: 120-Turn (~520k Tokens) Chaotic Session × 5 Compaction Cycles
    // =========================================================================
    console.log('━━━ [压力测试 3/3] 120 轮 (~52万 Tokens) 混沌长对话 × 连续 5 次压缩价值判断与防污染压测 ━━━');
    const db3Path = path.join(tmpRoot, 'stress3-compact.sqlite');
    const transcript3 = path.join(tmpRoot, 'chaotic-120turns.jsonl');
    const db3 = new MemoryPalaceDB(db3Path);

    const steps = [];
    let stepIdx = 0;
    let runningTok = 8000;
    let baseTime = Date.parse('2026-12-10T08:00:00Z');

    // A. 50 turns of pure chitchat, meme stickers, and transient status checks (25 episodes -> MUST ALL BE REJECTED!)
    const chitchatPrompts = [
      '你好呀 猫猫 :极光孪星:',
      '哈哈太可爱了 :偷偷开心:',
      '你帮我检查一下GitHub是不是无误了',
      '你帮我搞一下吧',
      '登录好了',
      '继续',
      '收到，辛苦啦~'
    ];
    for (let i = 0; i < 50; i++) {
      baseTime += (i % 2 === 0 ? 55 : 2) * 60000; // split into ~25 distinct 2-turn episodes
      runningTok += 3800;
      steps.push({
        step_index: stepIdx++,
        type: 'USER_INPUT',
        created_at: new Date(baseTime).toISOString(),
        content: `<USER_REQUEST>${chitchatPrompts[i % chitchatPrompts.length]}</USER_REQUEST>`
      });
      steps.push({
        step_index: stepIdx++,
        type: 'PLANNER_RESPONSE',
        created_at: new Date(baseTime + 4000).toISOString(),
        content: '好嘞喵！已经帮你确认过状态正常啦！',
        input_tokens: runningTok,
        cache_read_tokens: Math.floor(runningTok * 0.6)
      });
    }

    // B. 10 genuine high-value technical resolutions across distinct engineering domains (with embedded secrets to redact!)
    const distinctTechIncidents = [
      {
        q: 'Docker Desktop 的 ext4.vhdx 占满 D 盘 180GB 怎么无损收缩释放空间？',
        a: '# Docker Desktop ext4.vhdx 虚拟磁盘无损压缩方案\n已解决根因：先执行 `wsl --shutdown`，再用 `D:\\Ops\\compact-docker-vhd.ps1` 调用 `Optimize-VHD -Path D:\\Docker\\ext4.vhdx -Mode Full`，释放 64.2 GB；❌ 严禁在容器运行期直接压缩。凭证 Bearer sk-proj-StressSecretToken9988776655443322_0 已销毁。',
        f: 'D:\\Ops\\compact-docker-vhd.ps1'
      },
      {
        q: 'Nginx 反向代理长连接 WebSocket 每隔 60 秒自动断开 1006 报错怎么根治？',
        a: '# Nginx WebSocket 60秒空闲断连根因与超时配置\n已解决：在 `/etc/nginx/conf.d/realtime.conf` 配置 `proxy_read_timeout 3600s;` 与 `proxy_http_version 1.1;`，补齐 `Upgrade` 头；❌ 切勿遗漏 `proxy_send_timeout`。密钥 sk-proj-StressSecretToken9988776655443322_1。',
        f: '/etc/nginx/conf.d/realtime.conf'
      },
      {
        q: 'PostgreSQL 生产表 autovacuum 滞后导致 XID 事务回卷告警怎么紧急处理？',
        a: '# PostgreSQL XID 事务年龄膨胀与 Vacuum Freeze 处置规程\n已修复：通过 `psql -f /opt/dba/emergency-freeze.sql` 调高 `maintenance_work_mem=2GB` 执行 `VACUUM (FREEZE, ANALYZE)`，降低年龄 4.2 亿；❌ 严禁在高峰期锁表执行 `VACUUM FULL`。Token ghp_StressSecretToken9988776655443322_2。',
        f: '/opt/dba/emergency-freeze.sql'
      },
      {
        q: 'Redis AOF 重写期间触发 Linux OOM Killer 崩溃怎么调优内核参数？',
        a: '# Redis BGREWRITEAOF 内存双倍膨胀防 OOM 调优结论\n已解决：执行 `/usr/local/bin/tune-redis-vm.sh` 开启 `vm.overcommit_memory=1`、关闭透明大页 `never` 并设 `no-appendfsync-on-rewrite yes`；❌ 切勿开启 swapiness=100。',
        f: '/usr/local/bin/tune-redis-vm.sh'
      },
      {
        q: 'Node.js Worker Threads 处理大 Buffer 引发 V8 Old Space 内存泄漏怎么定位？',
        a: '# Node.js ArrayBuffer 跨线程转移零拷贝防泄漏方案\n已修复：在 `E:\\Backend\\worker-pool.mjs` 中改用 `postMessage(ab, [ab])` TransferList 转移所有权，峰值内存从 4.8 GB 降至 310 MB；❌ 严禁在高频循环中克隆 SharedArrayBuffer 视图。',
        f: 'E:\\Backend\\worker-pool.mjs'
      },
      {
        q: 'Git 仓库误提交 2GB 模型权重导致 push 被 GitHub 拒绝怎么彻底清洗历史？',
        a: '# Git 历史大文件清洗与 git-filter-repo 瘦身流程\n已解决：备份后运行 `python C:\\Tools\\purge-lfs-history.py` 执行 `git filter-repo --strip-blobs-bigger-than 50M` 并强推，仓库体积缩小 1.95 GB；❌ 切勿用废弃慢速的 `git filter-branch`。',
        f: 'C:\\Tools\\purge-lfs-history.py'
      },
      {
        q: 'Windows OpenSSH Server 公钥登录一直回退弹密码框（Administrators 组）怎么回事？',
        a: '# Windows OpenSSH 管理员组 administrators_authorized_keys 权限修法\n已查明根因：管理员公钥必须写入 `C:\\ProgramData\\ssh\\administrators_authorized_keys` 并用 `icacls` 仅保留 `SYSTEM` 与 `Administrators` 权限；❌ 切勿给个人 `.ssh\\authorized_keys` 开放继承权限。',
        f: 'C:\\ProgramData\\ssh\\administrators_authorized_keys'
      },
      {
        q: 'Vite + Electron 打包后加载本地 file:// 静态资源全部白屏 404 怎么配置？',
        a: '# Vite Electron 生产包相对路径 base 配置修复\n已解决：在 `F:\\DesktopApp\\vite.config.mts` 中显式设置 `base: "./"` 并关闭内联动态路由根斜杠，打包体积 18.4 MB 渲染正常；❌ 严禁保留默认 `base: "/"`。',
        f: 'F:\\DesktopApp\\vite.config.mts'
      },
      {
        q: '内网自签 mTLS 双向证书在 Go gRPC 客户端报 x509 SAN 校验失败怎么重签？',
        a: '# Go 1.23 gRPC mTLS 证书 subjectAltName 重签规范\n已解决：通过 `/etc/pki/gen-san-cert.sh` 在 `openssl.cnf` 注入 `subjectAltName = DNS:internal.rpc.local,IP:10.8.0.12`，废弃 CommonName 回退；❌ 生产环境严禁开启 `InsecureSkipVerify`。',
        f: '/etc/pki/gen-san-cert.sh'
      },
      {
        q: 'FFmpeg 硬解压制 B 站 1080p 视频音画不同步且体积偏大怎么设 NVENC 参数？',
        a: '# FFmpeg h264_nvenc 恒定质量压制与音画同步定稿参数\n已定稿：使用 `E:\\Media\\encode-bili.bat` 执行 `ffmpeg -c:v h264_nvenc -cq 23 -pix_fmt yuv420p -vsync cfr -c:a aac -b:a 192k`，体积压缩 68% 且零音画漂移；❌ 切勿混用可变帧率直通。',
        f: 'E:\\Media\\encode-bili.bat'
      }
    ];

    for (let k = 0; k < distinctTechIncidents.length; k++) {
      const inc = distinctTechIncidents[k];
      baseTime += 5 * 60 * 60000; // distinct 5-hour session gap
      runningTok += 5200;
      steps.push({
        step_index: stepIdx++,
        type: 'USER_INPUT',
        created_at: new Date(baseTime).toISOString(),
        content: `<USER_REQUEST>${inc.q}</USER_REQUEST>`
      });
      steps.push({
        step_index: stepIdx++,
        type: 'PLANNER_RESPONSE',
        created_at: new Date(baseTime + 8000).toISOString(),
        content: inc.a,
        input_tokens: runningTok,
        cache_read_tokens: Math.floor(runningTok * 0.65),
        tool_calls: [{ name: 'write_file', args: { Path: inc.f } }]
      });
      steps.push({
        step_index: stepIdx++,
        type: 'USER_INPUT',
        created_at: new Date(baseTime + 60000).toISOString(),
        content: `<USER_REQUEST>实测方案 #${k + 1} 完全生效，按这个定稿。</USER_REQUEST>`
      });
      steps.push({
        step_index: stepIdx++,
        type: 'PLANNER_RESPONSE',
        created_at: new Date(baseTime + 65000).toISOString(),
        content: `已确认定稿 \`${inc.f}\`。`,
        input_tokens: runningTok + 1500,
        cache_read_tokens: Math.floor(runningTok * 0.65)
      });
    }

    // C. 5 explicit owner reflection / rule-writing episodes (10 turns -> MUST ROUTE TO `reflection`!)
    const ownerRules = [
      '我希望你以后所有交付给我的发布包和视频都直接放在桌面上，不要藏在临时目录里',
      '写作业代码和实验报告的时候不要添加非要求的注释，风格要像学生自己写的口语化表达',
      '我希望你能富于野心来做架构升级，每次改完必须跑真实的基准测试验证数据',
      '别的智能体的对话太混乱了，必须分成三个部分并给我选择按钮决定是否开启记忆共享',
      '以后在每次压缩时自动判断对话是否值得写入记忆，过滤掉没用的日常闲聊'
    ];
    for (let r = 0; r < ownerRules.length; r++) {
      baseTime += 5 * 60 * 60000;
      runningTok += 4500;
      steps.push({
        step_index: stepIdx++,
        type: 'USER_INPUT',
        created_at: new Date(baseTime).toISOString(),
        content: `<USER_REQUEST>${ownerRules[r]}</USER_REQUEST>`
      });
      steps.push({
        step_index: stepIdx++,
        type: 'PLANNER_RESPONSE',
        created_at: new Date(baseTime + 6000).toISOString(),
        content: `明白！已将这条协作偏好与规则写入认知准则（编号 R-${r + 1}），后续严格执行。`,
        input_tokens: runningTok,
        cache_read_tokens: Math.floor(runningTok * 0.7)
      });
    }

    // D. 40 turns of repeated duplicate mentions & active foreground tail
    for (let d = 0; d < 40; d++) {
      baseTime += (d % 4 === 0 ? 50 : 3) * 60000;
      runningTok += 2200;
      steps.push({
        step_index: stepIdx++,
        type: 'USER_INPUT',
        created_at: new Date(baseTime).toISOString(),
        content: `<USER_REQUEST>${d < 36 ? '好的收到' : `正在收尾检查第 ${d} 项指标`}</USER_REQUEST>`
      });
      steps.push({
        step_index: stepIdx++,
        type: 'PLANNER_RESPONSE',
        created_at: new Date(baseTime + 3000).toISOString(),
        content: d < 36 ? '嗯嗯，随时待命！' : '指标核对正常，准备输出最终压测报告。',
        input_tokens: 310000,
        cache_read_tokens: 215000 // Total context = 525,000 tokens!
      });
    }

    fs.writeFileSync(transcript3, steps.map((s) => JSON.stringify(s)).join('\n') + '\n', 'utf8');

    const cycleTimes = [];
    let firstCycleRes = null;
    let fifthCycleRes = null;

    for (let cycle = 1; cycle <= 5; cycle++) {
      const tc0 = performance.now();
      const res = runContextConsolidation(db3, {
        transcriptPath: transcript3,
        conversationId: 'stress-525k-session',
        artifactDirectoryPath: tmpRoot,
        keepRecentTurns: 3,
        autoStore: true,
        dryRun: false,
        evaluateAllCompleted: true
      });
      cycleTimes.push(Number((performance.now() - tc0).toFixed(2)));
      if (cycle === 1) firstCycleRes = res;
      if (cycle === 5) fifthCycleRes = res;

      // Append a simulated CHECKPOINT between cycles
      fs.appendFileSync(
        transcript3,
        JSON.stringify({ step_index: stepIdx++, type: 'CHECKPOINT', created_at: new Date(baseTime + cycle * 60000).toISOString() }) + '\n',
        'utf8'
      );
    }

    const st3 = db3.getStats();
    const journal3 = db3.getCompactionJournal(100);
    const allStoredText = JSON.stringify(db3.navigate({ view: 'full' }).loci);
    db3.close();

    assert.equal(st3.byCortex.primary.count, 10, 'Exactly 10 genuine technical resolutions must be stored in primary');
    assert.equal(st3.byCortex.reflection.count, 5, 'Exactly 5 owner preference/rule insights must be stored in reflection');
    assert.equal(fifthCycleRes.worthinessEvaluations.length, 0, 'Repeated compaction cycles 2..5 must produce 0 duplicate evaluations/writes');
    assert.ok(!allStoredText.includes('StressSecretToken9988776655443322'), 'Zero secrets may ever leak into SQLite');
    assert.ok(!firstCycleRes.rehydrationPacket.includes('StressSecretToken9988776655443322'), 'Zero secrets may leak into rehydration packet');

    const skippedCount = journal3.filter((j) => j.decision.startsWith('skipped_')).length;
    console.log(`  ✅ 输入规模: ${firstCycleRes.totalTurns} 轮混沌对话 (~${Math.round(firstCycleRes.contextTokens / 1000)}k Tokens) → 续接包仅 ${firstCycleRes.rehydrationPacketTokens} tok (省流 ${(((firstCycleRes.contextTokens - firstCycleRes.rehydrationPacketTokens) / firstCycleRes.contextTokens) * 100).toFixed(2)}%)`);
    console.log(`  ✅ 价值准入精准度: 自动识别写入 主体记忆 ${st3.byCortex.primary.count}/10 项 + 思考感悟 ${st3.byCortex.reflection.count}/5 项 | 自动拦截闲聊与过渡废话 ${skippedCount} 段 (垃圾入库 0 条)`);
    console.log(`  ✅ 连续 5 次重复压缩幂等性: 第 1 轮耗时 ${cycleTimes[0]} ms，第 2~5 轮耗时 [${cycleTimes.slice(1).join(', ')}] ms (重复写入 0 条，敏感密钥脱敏率 100%)\n`);

    console.log('🏆 ALL 3 EXTREME STRESS TESTS PASSED WITH ZERO ERRORS!');
  } finally {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  }
}

runStressTests().catch((err) => {
  console.error('❌ Stress Test Failed:', err);
  process.exitCode = 1;
});
