#!/usr/bin/env node
// Direct CLI for dsh-memo-brain (DeepSeek Harness Spatial Memory Palace)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MemoryPalaceDB } from './palace-db.mjs';
import { syncMnemonToPalace, discoverExternalAgents } from './mnemon-bridge.mjs';
import { syncDshSessionsToPalace, resolveDshSessionsDir } from './dsh-session-adapter.mjs';

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) flags[a.slice(2, eq)] = a.slice(eq + 1);
      else {
        const key = a.slice(2);
        const nxt = argv[i + 1];
        if (nxt !== undefined && !nxt.startsWith('--')) { flags[key] = nxt; i++; }
        else flags[key] = true;
      }
    } else {
      positionals.push(a);
    }
  }
  return { positionals, flags };
}

function defaultDb(flags) {
  if (flags.db) return path.resolve(String(flags.db));
  if (flags['shared-agy']) return path.join(os.homedir(), '.gemini', 'config', 'agy-palace-data', 'palace.sqlite');
  if (process.env.DSH_MEMO_DB) return path.resolve(process.env.DSH_MEMO_DB);
  return path.join(os.homedir(), '.dsh', 'memo-brain-data', 'palace.sqlite');
}

function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const cmd = positionals[0] || 'help';
  const dbPath = defaultDb(flags);

  if (cmd === 'help' || flags.help) {
    console.log(`🧠 dsh-memo-brain v1.0.0 CLI
Database: ${dbPath}

Commands:
  recall "<query>" [--db <path>] [--shared-agy] [--cortex primary|collateral|reflection|all] [--budget 400] [--json]
  get <idOrSlug> [--depth L2] [--section "<heading>"] [--json]
  store --title "<t>" [--wing <w>] [--room <r>] [--cues "a,b"] [--essence "<e>"] [--cortex collateral|primary]
  map [--cortex <c>] [--json]
  sync-dsh [--sessions <dir>] [--dry-run] [--force] [--json]
  sync-mnemon [--force] [--json]
  stats [--json]
  doctor [--json]`);
    return;
  }

  const db = new MemoryPalaceDB(dbPath);
  try {
    if (cmd === 'recall') {
      const res = db.recall({
        query: positionals.slice(1).join(' '),
        cortex: flags.cortex ? String(flags.cortex) : '',
        depth: flags.depth || 'auto',
        tokenBudget: Number(flags.budget) || 400,
        limit: Number(flags.limit) || 5
      });
      console.log(flags.json ? JSON.stringify(res, null, 2) : `[${res.elapsedMs}ms | ${res.hits.length}项 | ${res.tokensUsed}t]\n${res.formatted || '(无匹配)'}`);
      return;
    }
    if (cmd === 'get') {
      const res = db.recall({ id: positionals[1], depth: flags.depth || 'L2', section: flags.section || '' });
      console.log(flags.json ? JSON.stringify(res, null, 2) : res.formatted);
      return;
    }
    if (cmd === 'store') {
      const targetCortex = flags.cortex || (flags['shared-agy'] ? 'collateral' : 'primary');
      const res = db.storeBatch([{
        cortex: targetCortex,
        agentOrigin: 'dsh',
        wing: flags.wing || (targetCortex === 'collateral' ? 'allied-agents' : 'system-ops'),
        room: flags.room || (targetCortex === 'collateral' ? 'dsh-ecosystem' : 'notes'),
        title: flags.title || positionals[1] || 'DSH 记忆',
        cues: flags.cues ? String(flags.cues).split(',').map((s) => s.trim()).filter(Boolean) : [],
        essence: flags.essence,
        chronicle: flags.chronicle || flags.essence || '',
        importance: flags.importance || 'normal',
        source: 'dsh:cli'
      }]);
      console.log(flags.json ? JSON.stringify(res, null, 2) : `✅ 已写入 ${res.map((r) => r.id).join(', ')}`);
      return;
    }
    if (cmd === 'map') {
      const nav = db.navigate({ view: 'overview', cortex: flags.cortex ? String(flags.cortex) : '' });
      console.log(flags.json ? JSON.stringify(nav, null, 2) : nav.formatted);
      return;
    }
    if (cmd === 'sync-dsh') {
      const res = syncDshSessionsToPalace(db, {
        sessionsDir: flags.sessions ? path.resolve(String(flags.sessions)) : resolveDshSessionsDir(),
        targetCortex: flags['shared-agy'] ? 'collateral' : (flags.cortex || 'primary'),
        agentOrigin: 'dsh',
        force: Boolean(flags.force),
        dryRun: Boolean(flags['dry-run'])
      });
      console.log(flags.json ? JSON.stringify(res, null, 2) : `✅ DSH 会话同步: 扫描 ${res.scanned} 文件, 候选 ${res.candidates}, 写入 ${res.storedCount}`);
      return;
    }
    if (cmd === 'sync-mnemon') {
      const res = syncMnemonToPalace(db, { force: Boolean(flags.force), scanOtherAgents: true });
      console.log(flags.json ? JSON.stringify(res, null, 2) : `✅ .mnemon 同步完成: 活跃桩位 ${res.stats.activeLoci}`);
      return;
    }
    if (cmd === 'stats') {
      console.log(JSON.stringify(db.getStats(), null, 2));
      return;
    }
    if (cmd === 'doctor') {
      const st = db.getStats();
      const probe = db.recall({ query: 'dsh 记忆宫殿', recordAccess: false });
      console.log(JSON.stringify({
        ok: true,
        version: '1.0.0',
        nodeVersion: process.version,
        dbPath: st.dbPath,
        acBinaryCacheReady: st.acBinaryCacheReady,
        externalAgentsDetected: discoverExternalAgents().length,
        probeLatencyMs: probe.elapsedMs,
        stats: st
      }, null, 2));
      return;
    }
    console.error(`Unknown command: ${cmd}`);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

main();
