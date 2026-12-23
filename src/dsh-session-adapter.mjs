// Native DeepSeek Harness (DSH) session parser & incremental importer for dsh-memo-brain.
// Supports both plain `.jsonl` and multi-frame `.jsonl.zstd` session transcripts using
// Node >= 22.13 built-in `zlib.zstdDecompressSync` (zero external dependencies).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { sha256, extractHardFacts, synthesizeEssence, autoExtractCues } from './compiler.mjs';

export function getHomeDir(env = process.env) {
  if (process.platform === 'win32') {
    const driveHome = env.HOMEDRIVE && env.HOMEPATH ? `${env.HOMEDRIVE}${env.HOMEPATH}` : '';
    return env.USERPROFILE || driveHome || env.HOME || os.homedir();
  }
  return env.HOME || env.USERPROFILE || os.homedir();
}

export function resolveDshHome(env = process.env) {
  if (env.DSH_HOME) return path.resolve(env.DSH_HOME);
  return path.join(getHomeDir(env), '.dsh');
}

export function resolveDshSessionsDir(env = process.env) {
  if (env.DSH_SESSIONS_DIR) return path.resolve(env.DSH_SESSIONS_DIR);
  return path.join(resolveDshHome(env), 'sessions');
}

/**
 * Decodes single-frame or concatenated multi-frame Zstd `.jsonl.zstd` files.
 */
export function decodeZstdJsonlBuffer(buf) {
  if (!buf || buf.length < 4 || typeof zlib.zstdDecompressSync !== 'function') return [];
  const offsets = [];
  for (let i = 0; i <= buf.length - 4; i++) {
    if (buf[i] === 0x28 && buf[i + 1] === 0xb5 && buf[i + 2] === 0x2f && buf[i + 3] === 0xfd) {
      offsets.push(i);
    }
  }
  if (offsets.length === 0) return [];
  const chunks = [];
  for (let k = 0; k < Math.min(offsets.length, 200); k++) {
    const slice = buf.subarray(offsets[k], offsets[k + 1] || buf.length);
    try {
      chunks.push(zlib.zstdDecompressSync(slice).toString('utf8'));
    } catch {
      // Skip malformed trailing frame cleanly
    }
  }
  return chunks.join('\n').split('\n').filter(Boolean);
}

/**
 * Reads a DSH session file (`.jsonl` or `.jsonl.zstd`) into normalized message objects.
 */
export function readDshSessionFile(filePath, { maxBytes = 4 * 1024 * 1024 } = {}) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  const st = fs.statSync(filePath);
  if (st.size === 0 || st.size > maxBytes) return [];

  const lines = filePath.endsWith('.zstd')
    ? decodeZstdJsonlBuffer(fs.readFileSync(filePath))
    : fs.readFileSync(filePath, 'utf8').split('\n').filter(Boolean);

  const messages = [];
  for (const ln of lines) {
    let obj;
    try { obj = JSON.parse(ln); } catch { continue; }
    const role = String(obj.role || obj.message?.role || obj.type || '').toLowerCase();
    const rawContent =
      typeof obj.content === 'string'
        ? obj.content
        : typeof obj.message?.content === 'string'
          ? obj.message.content
          : Array.isArray(obj.message?.content)
            ? obj.message.content.map((c) => (typeof c === 'string' ? c : c?.text || '')).join('\n')
            : Array.isArray(obj.content)
              ? obj.content.map((c) => (typeof c === 'string' ? c : c?.text || '')).join('\n')
              : typeof obj.data?.text === 'string'
                ? obj.data.text
                : '';
    const text = rawContent.trim();
    if (!text || text.length < 2) continue;
    messages.push({
      role: role.includes('user') ? 'user' : role.includes('assistant') || role.includes('model') ? 'assistant' : role || 'event',
      text,
      timestamp: obj.timestamp || obj.created_at || obj.ts || ''
    });
  }
  return messages;
}

export function discoverDshSessionFiles(sessionsDir = resolveDshSessionsDir(), { maxFiles = 20, maxBytes = 4 * 1024 * 1024 } = {}) {
  if (!sessionsDir || !fs.existsSync(sessionsDir)) return [];
  const files = [];
  const walk = (dir, depth = 0) => {
    if (depth > 4) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.name.endsWith('.jsonl') || e.name.endsWith('.jsonl.zstd')) {
        try {
          const st = fs.statSync(full);
          if (st.size > 150 && st.size <= maxBytes) {
            files.push({ full, mtimeMs: st.mtimeMs, size: st.size, rel: path.relative(sessionsDir, full) });
          }
        } catch {}
      }
    }
  };
  walk(sessionsDir);
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return files.slice(0, maxFiles);
}

const HIGH_SIGNAL_RE = /(?:已解决|根因|修复|结论|切勿|严禁|必须|定稿|方案|升级|迁移|报错|fixed|resolved|root cause|workaround|error|fix)/i;

function inferDshWingRoom(title, content, targetCortex) {
  const s = `${title}\n${content}`.toLowerCase();
  if (targetCortex === 'collateral') {
    if (/(dsh|deepseek harness|cordis|surfcore|dafeiyu|大肥鱼|qq|bili)/.test(s)) {
      return { wing: 'allied-agents', wingLabel: '旁体智能体联结殿', room: 'dsh-ecosystem', roomLabel: 'DSH (大肥鱼) 生态室' };
    }
    return { wing: 'allied-agents', wingLabel: '旁体智能体联结殿', room: 'dsh-sessions', roomLabel: 'DSH 会话归档室' };
  }
  if (/(bili|cdp|agent-desktop|qq|surfcore|自动化)/.test(s)) {
    return { wing: 'automation-ops', wingLabel: '自动化与运维殿', room: 'dsh-automation', roomLabel: 'DSH 自动化与脚本室' };
  }
  if (/(c盘|磁盘|mklink|junction|pnpm|store|权限|windows|powershell)/.test(s)) {
    return { wing: 'system-ops', wingLabel: '系统与磁盘殿', room: 'windows-storage', roomLabel: 'Windows 磁盘与目录室' };
  }
  return { wing: 'code-architecture', wingLabel: '架构与工程殿', room: 'dsh-engineering', roomLabel: 'DSH 工程与插件室' };
}

/**
 * Incrementally extracts high-signal DSH session takeaways into the Memory Palace.
 */
export function syncDshSessionsToPalace(
  palaceDb,
  {
    sessionsDir = resolveDshSessionsDir(),
    targetCortex = 'collateral',
    agentOrigin = 'dsh',
    maxFiles = 12,
    force = false,
    dryRun = false
  } = {}
) {
  const files = discoverDshSessionFiles(sessionsDir, { maxFiles });
  const existing = palaceDb.db
    .prepare(`SELECT id, slug, source_ref, status FROM loci`)
    .all();
  const seenRefs = new Set();
  for (const r of existing) {
    if (r.source_ref) seenRefs.add(r.source_ref);
    if (r.status !== 'active') {
      seenRefs.add(r.id);
      seenRefs.add(r.slug);
    }
  }

  const batch = [];
  let scanned = 0;
  let skippedLowSignal = 0;
  let skippedExisting = 0;

  for (const f of files) {
    scanned++;
    const msgs = readDshSessionFile(f.full);
    if (msgs.length === 0) { skippedLowSignal++; continue; }
    const joined = msgs.slice(-16).map((m) => `[${m.role}] ${m.text}`).join('\n\n');
    const facts = extractHardFacts(joined, { actionableOnly: true });
    if (facts.length < 2 || !HIGH_SIGNAL_RE.test(joined)) {
      skippedLowSignal++;
      continue;
    }

    const hash = sha256(`dsh:${f.rel}:${msgs.length}`).slice(0, 10);
    const sourceRef = `dsh-session-${hash}`;
    if (!force && seenRefs.has(sourceRef)) {
      skippedExisting++;
      continue;
    }

    const firstGoodLine =
      msgs
        .flatMap((m) => m.text.split('\n'))
        .map((s) => s.replace(/^[#>*\-\d.)\s`]+/, '').trim())
        .find((s) => s.length >= 6 && s.length <= 80 && !/^\[/.test(s)) ||
      `DSH 会话经验 ${hash.slice(0, 6)}`;
    const title = firstGoodLine.slice(0, 44);
    const essence = synthesizeEssence(title, joined, { targetMaxChars: 280 });
    const cues = autoExtractCues(title, essence, 8);
    const wr = inferDshWingRoom(title, essence, targetCortex);

    batch.push({
      cortex: targetCortex,
      agentOrigin,
      wing: wr.wing,
      wingLabel: wr.wingLabel,
      room: wr.room,
      roomLabel: wr.roomLabel,
      slug: `dsh-sess-${hash}`,
      title,
      cues,
      essence,
      chronicle: joined.slice(0, 4000),
      importance: 'normal',
      source: 'dsh:session',
      sourceRef
    });
  }

  let stored = [];
  if (!dryRun && batch.length > 0) {
    stored = palaceDb.storeBatch(batch);
  }

  return {
    sessionsDir,
    scanned,
    candidates: batch.length,
    storedCount: stored.length,
    skippedLowSignal,
    skippedExisting,
    dryRun,
    storedIds: stored.map((s) => s.id),
    candidateTitles: batch.map((b) => b.title)
  };
}
