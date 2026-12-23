// v2.0 Hippocampal Episodic-to-Semantic Distiller & Safe Bidirectional .mnemon Exporter
// Implements Complementary Learning Systems (CLS):
// 1. Scans session transcripts (`transcript.jsonl`) or raw notes in <15ms to extract high-density technical experiences.
// 2. Detects semantic overlap / potential version updates against existing Neocortical Loci (`conflict_locus_id`).
// 3. Stages verified Episodic Candidates in `episodic_candidates` for 1-click promotion or direct `autoPromote`.
// 4. Optional backup-first export of Palace-native Loci back to `~/.mnemon/runtime/memories.json` + `MEMORY.md`.

import fs from 'node:fs';
import path from 'node:path';
import {
  extractHardFacts,
  autoExtractCues,
  synthesizeEssence,
  sha256
} from './compiler.mjs';
import { resolveMnemonDir } from './mnemon-bridge.mjs';

const RESOLUTION_SIGNAL_RE =
  /(?:已解决|根因|修复|修法|已迁移|软链接|结论|切勿|不要|严禁|必须|释放\s*\d|定稿|避坑|实测|统一在|绕过)/;

function routeWingAndRoom(text) {
  const s = text.toLowerCase();
  if (/(cdp|automation|browser|dns|proxy|schtasks|cron|自动化|定时|浏览器)/.test(s)) {
    return { wing: 'automation-ops', room: 'automation-scripts' };
  }
  if (/(prompt|style|persona|preference|workflow|偏好|提示词|工作流)/.test(s)) {
    return { wing: 'domain-prefs', room: 'workflow-rules' };
  }
  if (/(pnpm|npm|node_modules|git|typescript|python|build|依赖|编译|架构)/.test(s)) {
    return { wing: 'code-architecture', room: 'toolchain-deps' };
  }
  if (/(antigravity|mcp|hook|plugin|compact|palace)/.test(s)) {
    return { wing: 'agy-engineering', room: 'runtime-ux' };
  }
  return { wing: 'system-ops', room: 'windows-storage' };
}

function parseTextBlocksFromTranscriptJsonl(jsonlText) {
  const blocks = [];
  const lines = jsonlText.split('\n');
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    try {
      const obj = JSON.parse(t);
      // Extract assistant responses or markdown summary fields from compact transcript entries
      const candidates = [
        obj.text,
        obj.response,
        obj.message,
        obj.content,
        obj.modelResponse?.text,
        obj.assistantMessage
      ].filter((x) => typeof x === 'string' && x.length >= 45);
      blocks.push(...candidates);
    } catch {}
  }
  return blocks;
}

/**
 * Extracts high-value technical memory candidates from a transcript file or raw session text,
 * deduplicating against existing Palace Loci and flagging potential state conflicts/updates!
 */
export function distillEpisodicMemories(
  palaceDb,
  { transcriptPath = '', rawText = '', sessionId = 'manual', autoPromote = false, maxCandidates = 6 } = {}
) {
  let rawBlocks = [];
  if (rawText && rawText.trim()) {
    rawBlocks = rawText.split(/\n{2,}|(?=^#{1,3}\s)/m).map((s) => s.trim()).filter((s) => s.length >= 45);
  } else if (transcriptPath && fs.existsSync(transcriptPath)) {
    const content = fs.readFileSync(transcriptPath, 'utf8');
    rawBlocks = transcriptPath.endsWith('.jsonl')
      ? parseTextBlocksFromTranscriptJsonl(content)
      : content.split(/\n{2,}/).filter((s) => s.length >= 45);
  }

  if (rawBlocks.length === 0) {
    return { inspectedBlocks: 0, stagedCount: 0, candidates: [] };
  }

  // Score blocks by actionable technical anchor density + resolution signals
  const scoredBlocks = [];
  const seenHashes = new Set();

  for (const blk of rawBlocks) {
    if (blk.length > 6000) continue;
    const h = sha256(blk).slice(0, 16);
    if (seenHashes.has(h)) continue;
    seenHashes.add(h);

    const anchors = extractHardFacts(blk, { actionableOnly: true });
    if (anchors.length < 2) continue;
    if (!RESOLUTION_SIGNAL_RE.test(blk)) continue;

    const score = anchors.length * 2.5 + (blk.match(RESOLUTION_SIGNAL_RE) || []).length * 2.0;
    scoredBlocks.push({ blk, anchors, score, hash: h });
  }

  scoredBlocks.sort((a, b) => b.score - a.score);

  const insertCand = palaceDb.db.prepare(`
    INSERT OR REPLACE INTO episodic_candidates (
      id, title, suggested_wing, suggested_room, cues_json,
      essence, chronicle, conflict_locus_id, conflict_reason,
      session_id, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const nowIso = new Date().toISOString();
  const candidates = [];

  for (const item of scoredBlocks.slice(0, maxCandidates)) {
    const firstLine = item.blk
      .split('\n')[0]
      .replace(/^[#>*\-\d.)\s]+/, '')
      .replace(/[*`]/g, '')
      .trim();
    const title = firstLine.slice(0, 42) || `会话提炼经验 (${item.anchors[0]})`;
    const essence = synthesizeEssence(title, item.blk, { targetMaxChars: 280 });
    const cues = autoExtractCues(title, `${essence}\n${item.blk}`, 8);
    const { wing, room } = routeWingAndRoom(`${title}\n${essence}`);

    // Probe existing Palace to detect exact duplicates OR partial conflicts/updates!
    const probe = palaceDb.recall({
      query: `${title} ${item.anchors.slice(0, 4).join(' ')}`,
      depth: 'L0',
      limit: 2,
      minConfidence: 0.35,
      includeSpread: false,
      recordAccess: false
    });

    const topHit = probe.hits[0];
    if (topHit && topHit.confidence >= 0.88) {
      // Already well-covered in Palace; skip redundant staging
      continue;
    }

    let conflictLocusId = null;
    let conflictReason = '';
    if (topHit && topHit.confidence >= 0.45) {
      conflictLocusId = topHit.id;
      conflictReason = `与既有桩位「${topHit.title}」共享关键锚点 (${topHit.matchedCues.slice(0, 3).join(', ')})，可作为补充关联或版本更新`;
    }

    const candId = `ep-${item.hash.slice(0, 10)}`;
    if (autoPromote) {
      const stored = palaceDb.storeBatch([{
        wing,
        room,
        title,
        cues,
        essence,
        chronicle: item.blk,
        importance: 'normal',
        source: 'episodic:auto',
        sourceRef: sessionId,
        links: conflictLocusId ? [{ target: conflictLocusId, relation: 'related_to', weight: 0.80 }] : []
      }]);
      candidates.push({ id: stored[0].id, title, promoted: true, conflictLocusId, conflictReason });
    } else {
      insertCand.run(
        candId,
        title,
        wing,
        room,
        JSON.stringify(cues),
        essence,
        item.blk,
        conflictLocusId,
        conflictReason,
        sessionId,
        'pending',
        nowIso
      );
      candidates.push({
        id: candId,
        title,
        wing,
        room,
        cues,
        essence,
        conflictLocusId,
        conflictReason,
        promoted: false
      });
    }
  }

  return {
    inspectedBlocks: rawBlocks.length,
    stagedCount: candidates.length,
    candidates
  };
}

/**
 * Opt-in, backup-protected export of Palace-native memories back to `~/.mnemon/runtime/memories.json` & `MEMORY.md`
 * so DSH and Antigravity can share newly learned memories when requested by the user!
 */
export function exportPalaceToMnemon(palaceDb, { mnemonDir = resolveMnemonDir() } = {}) {
  const runtimeDir = path.join(mnemonDir, 'runtime');
  const memJsonPath = path.join(runtimeDir, 'memories.json');
  const memMdPath = path.join(runtimeDir, 'MEMORY.md');

  if (!fs.existsSync(memJsonPath)) {
    throw new Error(`未找到 ${memJsonPath}，无法执行双向回写`);
  }

  const rawJson = JSON.parse(fs.readFileSync(memJsonPath, 'utf8'));
  const entries = Array.isArray(rawJson.entries) ? rawJson.entries : [];
  const existingHashes = new Set(entries.map((e) => sha256(String(e.content || '').trim())));
  const existingSubstrings = entries.map((e) => String(e.content || '').slice(0, 36));

  // Find active Palace Loci not imported from mnemon
  const nativeLoci = palaceDb.db
    .prepare(`SELECT * FROM loci WHERE status = 'active' AND source NOT LIKE 'mnemon:%' ORDER BY created_at ASC`)
    .all();

  const toAppend = [];
  for (const loc of nativeLoci) {
    const formattedEntry = `【${loc.title}】${loc.essence}`;
    const h = sha256(formattedEntry);
    if (existingHashes.has(h) || existingSubstrings.some((s) => s && formattedEntry.includes(s))) {
      continue;
    }
    toAppend.push({
      content: formattedEntry,
      created_at: loc.created_at,
      updated_at: loc.updated_at,
      target: 'memory',
      importance: loc.importance === 'pinned' || loc.importance === 'critical' ? 'critical' : 'normal'
    });
  }

  if (toAppend.length === 0) {
    return { appendedCount: 0, backupPath: null };
  }

  // Create atomic timestamped backup before touching .mnemon
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(runtimeDir, `memories.json.palace-bak-${stamp}`);
  fs.copyFileSync(memJsonPath, backupPath);

  const mergedEntries = [...entries, ...toAppend];
  const updatedJson = { ...rawJson, entries: mergedEntries };
  const tmpJson = `${memJsonPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpJson, `${JSON.stringify(updatedJson, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpJson, memJsonPath);

  const mdContent = mergedEntries.map((e) => String(e.content || '').trim()).filter(Boolean).join('\n§\n');
  const tmpMd = `${memMdPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpMd, `${mdContent}\n`, 'utf8');
  fs.renameSync(tmpMd, memMdPath);

  return {
    appendedCount: toAppend.length,
    totalMnemonEntries: mergedEntries.length,
    backupPath
  };
}
