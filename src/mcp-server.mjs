// dsh-memo-brain v1.0.0 — Zero-Dependency Spatial Memory Palace MCP Server for DeepSeek Harness (DSH)
// Supports two clean operating modes via environment variables:
//   1. Standalone DSH mode (default):
//      - DB: ~/.dsh/memo-brain-data/palace.sqlite
//      - agentOrigin: 'dsh', defaultCortex: 'primary'
//      - allowedReadCortices: primary,collateral,reflection
//      - allowedWriteCortices: primary,collateral,reflection
//   2. Shared Antigravity `agy-palace` mode (recommended when both DSH & Antigravity coexist):
//      - DSH_MEMO_DB=~/.gemini/config/agy-palace-data/palace.sqlite
//      - DSH_MEMO_AGENT=dsh
//      - DSH_MEMO_DEFAULT_CORTEX=collateral
//      - DSH_MEMO_ALLOWED_CORTICES=primary,collateral   (keeps Antigravity private `reflection` isolated!)
//      - DSH_MEMO_WRITE_CORTICES=collateral             (DSH cannot overwrite Antigravity `primary`/`reflection`!)
//      - DSH_MEMO_HEADLESS=1                            (5 pure MCP tools only; omits Antigravity `ui://` tools)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { MemoryPalaceDB } from './palace-db.mjs';
import { syncMnemonToPalace, discoverExternalAgents } from './mnemon-bridge.mjs';
import { distillEpisodicMemories, exportPalaceToMnemon } from './episodic-distiller.mjs';
import { syncDshSessionsToPalace, resolveDshSessionsDir } from './dsh-session-adapter.mjs';

const VALID_CORTICES = ['primary', 'collateral', 'reflection'];

function parseCortexList(raw, fallback) {
  if (!raw) return new Set(fallback);
  const s = String(raw).trim().toLowerCase();
  if (s === 'all' || s === '*') return new Set(VALID_CORTICES);
  const parsed = s.split(',').map((x) => x.trim()).filter((x) => VALID_CORTICES.includes(x));
  return parsed.length > 0 ? new Set(parsed) : new Set(fallback);
}

export function resolveRuntimePolicy(env = process.env) {
  const agentOrigin = String(env.DSH_MEMO_AGENT || env.AGY_PALACE_AGENT || 'dsh').trim().toLowerCase() || 'dsh';
  const dbPathRaw = env.DSH_MEMO_DB || env.AGY_PALACE_DB || '';
  const dbPath = dbPathRaw
    ? path.resolve(dbPathRaw)
    : path.join(os.homedir(), '.dsh', 'memo-brain-data', 'palace.sqlite');

  const defaultCortexRaw = String(env.DSH_MEMO_DEFAULT_CORTEX || env.AGY_PALACE_DEFAULT_CORTEX || 'primary').trim().toLowerCase();
  const defaultCortex = VALID_CORTICES.includes(defaultCortexRaw) ? defaultCortexRaw : 'primary';

  const readCortices = parseCortexList(
    env.DSH_MEMO_ALLOWED_CORTICES || env.AGY_PALACE_ALLOWED_CORTICES,
    VALID_CORTICES
  );
  const writeCortices = parseCortexList(
    env.DSH_MEMO_WRITE_CORTICES || env.AGY_PALACE_WRITE_CORTICES,
    VALID_CORTICES
  );

  const headlessRaw = env.DSH_MEMO_HEADLESS ?? env.AGY_PALACE_HEADLESS ?? '1';
  const headless = !(headlessRaw === '0' || headlessRaw === 'false');

  return {
    agentOrigin,
    dbPath,
    defaultCortex,
    readCortices,
    writeCortices,
    headless,
    sessionsDir: resolveDshSessionsDir(env)
  };
}

const POLICY = resolveRuntimePolicy();

function buildStarterSeed(policy) {
  return [
    {
      cortex: policy.writeCortices.has('primary') ? 'primary' : policy.defaultCortex,
      agentOrigin: policy.agentOrigin,
      wing: 'system-ops',
      wingLabel: '系统与磁盘殿',
      room: 'windows-storage',
      roomLabel: 'Windows 磁盘与目录室',
      slug: 'dsh-memo-brain-axiom',
      title: 'dsh-memo-brain 空间记忆宫殿检索与写入公理',
      importance: policy.writeCortices.has('primary') ? 'pinned' : 'critical',
      axiom: '亚毫秒空间记忆库:优先palace_recall查L1微事实,按需depth=L2读原卷,重要排障结论调palace_store沉淀',
      cues: ['记忆宫殿', 'dsh-memo-brain', 'palace_recall', 'palace_store', 'dsh'],
      essence:
        '`dsh-memo-brain` 为 DeepSeek Harness 提供零依赖本地空间记忆宫殿（SQLite FTS5 + CSR Aho-Corasick `.ac.bin`）。查历史排障/路径/规范优先 `palace_recall`，仅在需要完整步骤时按 `#slug` 调 `depth: "L2"`；复用价值高的排障结论调 `palace_store`。',
      chronicle: '# dsh-memo-brain 使用规范\n\n- 默认低 Token `L1-Facet` 聚焦检索。\n- 支持独立库（`~/.dsh/memo-brain-data/palace.sqlite`）或与 `agy-palace` 共享库（严守分区读写隔离）。'
    }
  ];
}

const TOOLS = [
  {
    name: 'palace_recall',
    description:
      '从空间记忆宫殿（dsh-memo-brain）亚毫秒级检索记忆。支持 queries 批量检索、id/slug 直取 L2 原卷、section 单章切片与中英同义/轻度拼写容错。自动严格遵守当前读取分区授权策略。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索关键词或自然语言问题' },
        queries: { type: 'array', items: { type: 'string' }, description: '批量并行检索多个主题关键词' },
        id: { type: 'string', description: '已知桩位 ID 或 slug，O(1) 直取' },
        cortex: { type: 'string', enum: ['primary', 'collateral', 'reflection', 'all'] },
        wing: { type: 'string' },
        room: { type: 'string' },
        depth: { type: 'string', enum: ['auto', 'L0', 'L1', 'L2'] },
        focused: { type: 'boolean', description: 'auto 模式下是否启用树突棘微事实聚焦（默认 true）' },
        section: { type: 'string', description: '搭配 id 与 depth="L2" 仅提取匹配标题的 Markdown 章节' },
        tokenBudget: { type: 'integer', description: 'Token 预算上限（默认 360）' },
        limit: { type: 'integer', description: '返回最大桩位数（默认 5）' }
      }
    }
  },
  {
    name: 'palace_store',
    description:
      '向空间记忆宫殿筑入或更新 1..N 条高价值记忆桩位（路径、命令、根因、❌禁忌）。自动绑定当前 agentOrigin 与默认写入分区，禁止越权写入未授权分区。',
    inputSchema: {
      type: 'object',
      properties: {
        cortex: { type: 'string', enum: ['primary', 'collateral', 'reflection'] },
        wing: { type: 'string' },
        room: { type: 'string' },
        roomLabel: { type: 'string' },
        slug: { type: 'string' },
        title: { type: 'string' },
        axiom: { type: 'string' },
        cues: { type: 'array', items: { type: 'string' } },
        aliases: { type: 'array', items: { type: 'string' } },
        essence: { type: 'string', description: 'L1 高密度核心印迹（保留全部路径/命令/❌禁忌）' },
        chronicle: { type: 'string', description: 'L2 完整原卷 Markdown' },
        importance: { type: 'string', enum: ['pinned', 'critical', 'normal', 'ephemeral'] },
        supersedes: { type: 'string' },
        links: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              target: { type: 'string' },
              relation: { type: 'string', enum: ['fixes', 'depends_on', 'causes', 'shares_env', 'part_of', 'related_to'] },
              weight: { type: 'number' },
              note: { type: 'string' }
            },
            required: ['target']
          }
        },
        entries: { type: 'array', items: { type: 'object' } }
      }
    }
  },
  {
    name: 'palace_navigate',
    description: '按空间拓扑与已授权分区漫游记忆宫殿，查看统计与桩位清单。',
    inputSchema: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['overview', 'room', 'stats'] },
        cortex: { type: 'string', enum: ['primary', 'collateral', 'reflection', 'all'] },
        wing: { type: 'string' },
        room: { type: 'string' }
      }
    }
  },
  {
    name: 'palace_evolve',
    description:
      '记忆宫殿演进操作：同步 DSH 会话 (sync_dsh)、同步外部记忆 (sync_mnemon)、发现本地智能体 (discover_agents)、建立突触连接 (link/unlink/trace)、睡眠巩固 (consolidate) 或会话提炼 (distill_session)。',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'sync_dsh', 'discover_agents', 'sync_mnemon', 'export_mnemon',
            'link', 'unlink', 'trace', 'pin', 'set_importance', 'archive', 'delete',
            'consolidate', 'distill_session', 'promote_candidate', 'dismiss_candidate'
          ]
        },
        id: { type: 'string' },
        targetId: { type: 'string' },
        relation: { type: 'string', enum: ['fixes', 'depends_on', 'causes', 'shares_env', 'part_of', 'related_to'] },
        weight: { type: 'number' },
        note: { type: 'string' },
        importance: { type: 'string', enum: ['pinned', 'critical', 'normal', 'ephemeral'] },
        rawText: { type: 'string' },
        autoPromote: { type: 'boolean' },
        force: { type: 'boolean' },
        dryRun: { type: 'boolean' }
      },
      required: ['action']
    }
  },
  {
    name: 'palace_consolidate',
    description: '增量扫描 DSH 会话日志（~/.dsh/sessions/*.jsonl 及多帧 .jsonl.zstd），提取高价值结论入库（dryRun 可只读预演）。',
    inputSchema: {
      type: 'object',
      properties: {
        sessionsDir: { type: 'string' },
        maxFiles: { type: 'integer' },
        force: { type: 'boolean' },
        dryRun: { type: 'boolean' }
      }
    }
  }
];

let sharedDb = null;
function getDb() {
  if (!sharedDb) {
    sharedDb = new MemoryPalaceDB(POLICY.dbPath);
    if (sharedDb.getStats().activeLoci === 0 && !process.env.DSH_MEMO_NO_SEED) {
      sharedDb.storeBatch(buildStarterSeed(POLICY));
      sharedDb.getAutomaton();
    }
  }
  return sharedDb;
}

function getAllowedReadList(requestedCortex) {
  const allowed = [...POLICY.readCortices];
  if (!requestedCortex || requestedCortex === 'all') return allowed;
  if (!POLICY.readCortices.has(requestedCortex)) return [];
  return [requestedCortex];
}

function enforceWriteCortex(rawCortex) {
  const target = rawCortex && VALID_CORTICES.includes(rawCortex) ? rawCortex : POLICY.defaultCortex;
  if (!POLICY.writeCortices.has(target)) {
    throw new Error(
      `[分区写入受限] 当前策略（agent=${POLICY.agentOrigin}）仅允许写入 [${[...POLICY.writeCortices].join(', ')}]，禁止写入 "${target}"。`
    );
  }
  return target;
}

function canReadLocus(db, idOrSlug) {
  const item = db.getLocus(idOrSlug, { depth: 'L0', recordAccess: false });
  if (!item) return { exists: false, allowed: false, item: null };
  return { exists: true, allowed: POLICY.readCortices.has(item.cortex || 'primary'), item };
}

function filterRecallHitsByPolicy(res) {
  const safeHits = (res.hits || []).filter((h) => POLICY.readCortices.has(h.cortex || 'primary'));
  return { ...res, hits: safeHits };
}

function handleToolCall(name, args = {}) {
  const db = getDb();

  if (name === 'palace_recall') {
    const reqCortex = args.cortex || '';

    // Strict O(1) id lookup policy check
    if (args.id) {
      const check = canReadLocus(db, args.id);
      if (!check.exists) {
        return { text: `[dsh-memo-brain] 未找到桩位: ${args.id}`, structured: { hits: [], formatted: '', tokensUsed: 0 } };
      }
      if (!check.allowed) {
        return {
          text: `[分区读取受限] 桩位 "${args.id}" 位于未授权分区 "${check.item.cortex}"（当前允许: [${[...POLICY.readCortices].join(', ')}]）。`,
          structured: { hits: [], formatted: '', tokensUsed: 0, blockedCortex: check.item.cortex }
        };
      }
      const res = db.recall({
        id: args.id,
        depth: args.depth || 'L2',
        section: args.section || '',
        tokenBudget: Number(args.tokenBudget) || 360
      });
      return { text: res.formatted || '', structured: res };
    }

    const allowedList = getAllowedReadList(reqCortex);
    if (allowedList.length === 0) {
      return {
        text: `[分区读取受限] 当前策略不允许读取分区 "${reqCortex}"（允许: [${[...POLICY.readCortices].join(', ')}]）。`,
        structured: { hits: [], formatted: '', tokensUsed: 0, blockedCortex: reqCortex }
      };
    }

    // Call db.recall with explicit include flags matching our policy (never leaks gated cortex!)
    const effectiveCortex = allowedList.length === 1 ? allowedList[0] : 'all';
    const includeCollateral = allowedList.includes('collateral');
    const includeReflection = allowedList.includes('reflection');
    let res;
    if (effectiveCortex === 'all' && allowedList.length < 3) {
      // Query each permitted cortex explicitly so disallowed cortex is excluded pre-hydration!
      const merged = [];
      const seen = new Set();
      let tokensUsed = 0;
      let savedVsL2 = 0;
      let elapsedMs = 0;
      for (const c of allowedList) {
        const sub = db.recall({
          query: args.query || '',
          queries: args.queries || null,
          cortex: c,
          respectSettings: false,
          includeCollateral: c === 'collateral',
          includeReflection: c === 'reflection',
          wing: args.wing || '',
          room: args.room || '',
          depth: args.depth || 'auto',
          focused: args.focused !== false,
          tokenBudget: Number(args.tokenBudget) || 360,
          limit: Number(args.limit) || 5,
          minConfidence: 0.14
        });
        elapsedMs += sub.elapsedMs || 0;
        for (const h of sub.hits || []) {
          if (!seen.has(h.id) && POLICY.readCortices.has(h.cortex || 'primary')) {
            seen.add(h.id);
            merged.push(h);
          }
        }
      }
      merged.sort((a, b) => (b.score || 0) - (a.score || 0));
      const trimmed = merged.slice(0, Number(args.limit) || 5);
      const budget = Number(args.tokenBudget) || 360;
      const lines = [];
      for (const h of trimmed) {
        const line = `• [#${h.slug}] (${h.cortex}) ${h.displayText || h.essence || h.title}`;
        const tEst = Math.ceil(line.length / 2.2);
        if (tokensUsed + tEst > budget && lines.length > 0) break;
        lines.push(line);
        tokensUsed += tEst;
        savedVsL2 += Math.max(0, (h.tokens?.l2 || 0) - tEst);
      }
      res = {
        hits: trimmed,
        formatted: lines.join('\n'),
        tokensUsed,
        tokensSavedVsL2: savedVsL2,
        elapsedMs: Number(elapsedMs.toFixed(3))
      };
    } else {
      res = db.recall({
        query: args.query || '',
        queries: args.queries || null,
        cortex: effectiveCortex,
        respectSettings: false,
        includeCollateral,
        includeReflection,
        wing: args.wing || '',
        room: args.room || '',
        depth: args.depth || 'auto',
        focused: args.focused !== false,
        tokenBudget: Number(args.tokenBudget) || 360,
        limit: Number(args.limit) || 5,
        minConfidence: 0.14
      });
      res = filterRecallHitsByPolicy(res);
    }

    const header = `[🧠 dsh-memo-brain ${res.elapsedMs}ms | ${res.hits.length}项 | ${res.tokensUsed}t | 可读:[${allowedList.join(',')}]` +
      (res.tokensSavedVsL2 > 0 ? ` | 省${res.tokensSavedVsL2}t` : '') + ']';
    return {
      text: res.hits.length > 0 ? `${header}\n${res.formatted}` : `${header}\n未命中高置信度桩位。`,
      structured: res
    };
  }

  if (name === 'palace_store') {
    const rawItems = Array.isArray(args.entries) && args.entries.length > 0 ? args.entries : [args];
    const normalized = rawItems.map((it) => {
      const targetCortex = enforceWriteCortex(it.cortex);
      // Prevent DSH from overwriting an existing locus in a disallowed cortex!
      const probeKey = it.id || it.slug;
      if (probeKey) {
        const existing = db.getLocus(probeKey, { depth: 'L0', recordAccess: false });
        if (existing && !POLICY.writeCortices.has(existing.cortex || 'primary')) {
          throw new Error(
            `[分区写入受限] 目标桩位 "${probeKey}" 属于未授权写入分区 "${existing.cortex}"。`
          );
        }
      }
      // Prevent external collateral writes from claiming `pinned` inside shared DB
      let importance = it.importance || 'normal';
      if (targetCortex === 'collateral' && POLICY.writeCortices.size < 3 && importance === 'pinned') {
        importance = 'critical';
      }
      return {
        ...it,
        cortex: targetCortex,
        agentOrigin: POLICY.agentOrigin,
        importance,
        source: it.source || `${POLICY.agentOrigin}:mcp`
      };
    });

    const stored = db.storeBatch(normalized);
    const lines = stored.map((s) => {
      const cLabel = s.cortex === 'reflection' ? '💭思考感悟' : s.cortex === 'collateral' ? '🌐旁体记忆' : '🏛️主体记忆';
      return `✅ 已筑入 ${cLabel} [${s.id}] (${POLICY.agentOrigin}) 「${s.title}」 (${s.facetCount}切片, 硬事实覆盖${Math.round(s.factRetentionL1 * 100)}%)`;
    });
    return { text: lines.join('\n'), structured: { stored, stats: db.getStats() } };
  }

  if (name === 'palace_navigate') {
    const stats = db.getStats();
    const visibleCounts = {};
    for (const c of VALID_CORTICES) {
      if (POLICY.readCortices.has(c)) visibleCounts[c] = stats.byCortex[c];
    }
    if (args.view === 'stats') {
      const summary = Object.entries(visibleCounts).map(([k, v]) => `${k}:${v.count}`).join(' / ');
      return {
        text: `🧠 dsh-memo-brain v1.0.0 | agent=${POLICY.agentOrigin} | 可见分区[${summary}] | 突触${stats.synapses}`,
        structured: { agentOrigin: POLICY.agentOrigin, defaultCortex: POLICY.defaultCortex, visibleCounts, synapses: stats.synapses }
      };
    }
    const allowedList = getAllowedReadList(args.cortex || '');
    const nav = db.navigate({
      view: args.view || 'overview',
      cortex: allowedList.length === 1 ? allowedList[0] : '',
      wing: args.wing || '',
      room: args.room || ''
    });
    const safeLoci = (nav.loci || []).filter((l) => allowedList.includes(l.cortex || 'primary'));
    const lines = [
      `🧠 dsh-memo-brain 拓扑 (agent=${POLICY.agentOrigin} | 默认写入=${POLICY.defaultCortex} | 可见=${safeLoci.length}桩)`
    ];
    for (const l of safeLoci.slice(0, 60)) {
      lines.push(`  • [${l.cortex}] #${l.slug}: ${l.title}`);
    }
    return { text: lines.join('\n'), structured: { loci: safeLoci, visibleCounts, policy: { agentOrigin: POLICY.agentOrigin, defaultCortex: POLICY.defaultCortex, readCortices: [...POLICY.readCortices], writeCortices: [...POLICY.writeCortices] } } };
  }

  if (name === 'palace_evolve') {
    if (args.action === 'sync_dsh') {
      const res = syncDshSessionsToPalace(db, {
        sessionsDir: POLICY.sessionsDir,
        targetCortex: POLICY.defaultCortex,
        agentOrigin: POLICY.agentOrigin,
        force: Boolean(args.force),
        dryRun: Boolean(args.dryRun)
      });
      return {
        text: `🔄 DSH 会话同步完成: 扫描 ${res.scanned} 个文件 → 候选 ${res.candidates} / 写入 ${res.storedCount}`,
        structured: res
      };
    }
    if (args.action === 'discover_agents') {
      const detected = discoverExternalAgents();
      return {
        text: `🌐 检测到 ${detected.length} 个本地智能体记忆源:\n` + detected.map((a) => `- ${a.label}: ${a.summary}`).join('\n'),
        structured: { detectedAgents: detected }
      };
    }
    if (args.action === 'sync_mnemon') {
      if (!POLICY.writeCortices.has('collateral')) {
        throw new Error('[分区写入受限] 当前策略不允许写入 collateral 分区。');
      }
      const res = syncMnemonToPalace(db, { force: Boolean(args.force), scanOtherAgents: true });
      return {
        text: `🔄 .mnemon 同步完成: ${res.mnemonMemoriesCount} 记忆 / ${res.mnemonDocsCount} 文档 → 旁体 ${res.stats.byCortex.collateral.count} 桩`,
        structured: res
      };
    }
    if (args.action === 'export_mnemon') {
      const res = exportPalaceToMnemon(db);
      return { text: `📤 .mnemon 回写完成: 新增 ${res.appendedCount} 条`, structured: res };
    }
    if (args.action === 'distill_session') {
      const res = distillEpisodicMemories(db, {
        rawText: args.rawText || '',
        autoPromote: Boolean(args.autoPromote) && POLICY.writeCortices.has('primary')
      });
      return { text: `🧠 会话提炼完成: 扫描 ${res.inspectedBlocks} 块 → 候选 ${res.stagedCount} 条`, structured: res };
    }
    // Enforce cortex safety on mutating actions
    if (['archive', 'delete', 'pin', 'set_importance'].includes(args.action) && args.id) {
      const check = canReadLocus(db, args.id);
      if (check.exists && !POLICY.writeCortices.has(check.item.cortex || 'primary')) {
        throw new Error(`[分区写入受限] 禁止对 "${check.item.cortex}" 分区桩位执行 ${args.action}。`);
      }
    }
    if (args.action === 'trace') {
      const c1 = canReadLocus(db, args.id);
      const c2 = canReadLocus(db, args.targetId);
      if ((c1.exists && !c1.allowed) || (c2.exists && !c2.allowed)) {
        throw new Error('[分区读取受限] 突触追踪涉及未授权分区桩位。');
      }
    }
    const ev = db.evolve(args);
    return { text: ev.formatted || `✨ [${args.action}] 完成`, structured: ev };
  }

  if (name === 'palace_consolidate') {
    const res = syncDshSessionsToPalace(db, {
      sessionsDir: args.sessionsDir || POLICY.sessionsDir,
      targetCortex: POLICY.defaultCortex,
      agentOrigin: POLICY.agentOrigin,
      maxFiles: Number(args.maxFiles) || 12,
      force: Boolean(args.force),
      dryRun: Boolean(args.dryRun)
    });
    return {
      text: `🌀 DSH 会话归档 [${res.dryRun ? '预演' : '已落盘'}]: 扫描 ${res.scanned} 文件 → 候选 ${res.candidates} / 写入 ${res.storedCount} (过滤低信号 ${res.skippedLowSignal}, 跳过已有 ${res.skippedExisting})`,
      structured: res
    };
  }

  throw new Error(`Unknown tool: ${name}`);
}

function dispatchRpc(req) {
  const method = req.method;
  const params = req.params || {};
  if (method === 'initialize') {
    const supported = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
    const reqVer = params.protocolVersion;
    return {
      protocolVersion: supported.includes(reqVer) ? reqVer : supported[0],
      capabilities: { tools: {} }, // Headless: omit Antigravity `resources` (`ui://`) capability!
      serverInfo: { name: 'dsh-memo-brain', version: '1.0.0' }
    };
  }
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: TOOLS };
  if (method === 'tools/call') {
    try {
      const { text, structured } = handleToolCall(params.name, params.arguments || {});
      return { content: [{ type: 'text', text }], structuredContent: structured };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: `[dsh-memo-brain 错误] ${err.message || String(err)}` }] };
    }
  }
  throw Object.assign(new Error(`Method not found: ${method}`), { rpcCode: -32601 });
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try { req = JSON.parse(trimmed); } catch { return; }
  if (!('id' in req) || req.id === undefined) return;
  let response;
  try {
    response = { jsonrpc: '2.0', id: req.id, result: dispatchRpc(req) };
  } catch (err) {
    response = { jsonrpc: '2.0', id: req.id, error: { code: err.rpcCode || -32603, message: err.message || String(err) } };
  }
  process.stdout.write(`${JSON.stringify(response)}\n`);
});

process.on('SIGTERM', () => {
  try { sharedDb?.close(); } catch {}
  process.exit(0);
});
