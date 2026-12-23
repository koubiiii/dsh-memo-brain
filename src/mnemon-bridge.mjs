// v3.0 Allied Agents Collateral Memory Bridge (`cortex: 'collateral'`)
// 1. Discovers external AI agents on the local machine (`~/.mnemon`, `~/.dsh/sessions`, `~/.claude`, `~/.codex`, `~/.gemini/tmp`).
// 2. Non-destructively imports external agent memories & high-signal dialogues STRICTLY into `cortex: 'collateral'`
//    with explicit `agentOrigin` ('dsh' | 'claude-code' | 'codex' | 'gemini-cli') — NEVER polluting Antigravity's `primary` cortex!
// 3. Respects `superseded` / `archived` status so outdated external memories are never resurrected on re-sync.
// 4. Seeds 3 clean `primary` starter Loci on a brand-new empty database.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { sha256, slugify, extractHardFacts, synthesizeEssence, autoExtractCues } from './compiler.mjs';

export function getHomeDir(env = process.env) {
  if (process.platform === 'win32') {
    const driveHome = env.HOMEDRIVE && env.HOMEPATH ? `${env.HOMEDRIVE}${env.HOMEPATH}` : '';
    return env.USERPROFILE || driveHome || env.HOME || os.homedir();
  }
  return env.HOME || env.USERPROFILE || os.homedir();
}

export function resolveMnemonDir(env = process.env) {
  if (env.MNEMON_DIR) return path.resolve(env.MNEMON_DIR);
  return path.join(getHomeDir(env), '.mnemon');
}

function loadOptionalLocalCuration(env = process.env) {
  const p = path.join(getHomeDir(env), '.gemini', 'config', 'agy-palace-data', 'local-curated.json');
  if (!fs.existsSync(p)) return { memoryRules: [], docMap: {}, extraSeeds: [], extraSynapses: [] };
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return { memoryRules: [], docMap: {}, extraSeeds: [], extraSynapses: [] };
  }
}

export const DEFAULT_STARTER_SEED = [
  {
    cortex: 'primary',
    agentOrigin: 'antigravity',
    wing: 'system-ops',
    wingLabel: '系统与磁盘殿',
    room: 'windows-storage',
    roomLabel: 'Windows 磁盘与目录室',
    slug: 'windows-junction-migration-protocol',
    title: 'Windows 应用数据无损跨盘迁移（robocopy + mklink /J）标准流程',
    importance: 'critical',
    cues: ['c盘清理', 'mklink', 'robocopy', '软链接', '目录联接', 'junction', '跨盘迁移'],
    essence:
      '迁移 C 盘大型应用/游戏目录标准四步：①先确认目标应用后台进程已完全退出；②用 `robocopy "<源>" "<目标>" /E /COPYALL /XJ` 镜像复制；③将原目录重命名为 `.bak` 备份后执行 `cmd /c mklink /J "<原路径>" "<新路径>"` 建立目录联接；④验证读写正常后再删除 `.bak`。❌ 切勿在进程占用时直接剪切覆盖。',
    chronicle: `# Windows 目录联接（Junction）安全迁移规程

## 适用场景
当 \`C:\\Users\\<User>\\AppData\\Local\` 或 \`C:\\ProgramData\` 下应用数据体积过大时，通过 NTFS Junction 可在不破坏原路径兼容性的前提下将数据迁至大容量数据盘。

## 标准步骤
1. 检查进程：\`Get-Process\` 确认相关进程已退出。
2. 完整镜像：\`robocopy "<Source>" "<Dest>" /E /COPYALL /XJ /R:2 /W:2\`（退出码 \`< 8\` 均代表复制成功）。
3. 原子切换：重命名原目录为 \`<Source>.bak\`，再执行 \`cmd /c mklink /J "<Source>" "<Dest>"\`。
4. 回滚/清理：启动软件验证无误后执行 \`Remove-Item -Recurse -Force "<Source>.bak"\`。`
  },
  {
    cortex: 'primary',
    agentOrigin: 'antigravity',
    wing: 'system-ops',
    wingLabel: '系统与磁盘殿',
    room: 'powershell-sandbox',
    roomLabel: 'PowerShell 与沙箱排障室',
    slug: 'windows-powershell51-utf8-bom-and-driveinfo',
    title: 'Windows PowerShell 5.1 中文脚本 UTF-8 BOM 规范与无提权查盘技巧',
    importance: 'normal',
    cues: ['powershell 5.1', 'utf-8 bom', '乱码', '语法错误', 'DriveInfo', 'Win32_LogicalDisk'],
    essence:
      '①Windows PowerShell 5.1（`powershell.exe`）读取无 BOM 的含中文 `.ps1` 脚本会按系统 ANSI 代码页解析，导致中文引号/标点触发假语法错误；✅ 含中文 `.ps1` 必须保存为 **UTF-8 with BOM (`EF BB BF`)**。②受限沙箱禁调 WMI `Get-CimInstance Win32_LogicalDisk`；✅ 改用 `.NET` `[System.IO.DriveInfo]::GetDrives()` 零提权瞬时查询各盘剩余空间。',
    chronicle: `# Windows PowerShell 5.1 实战避坑记录

## 1. UTF-8 with BOM 编码要求
Windows 自带的 \`powershell.exe\` 5.1 默认将无 BOM 文件视作本地代码页（如 GBK），当 UTF-8 中文字符尾字节与引号字节碰撞时会报出难以定位的语法解析错误。编写含中文的 \`.ps1\` 脚本务必写入 \`EF BB BF\` 文件头。

## 2. 沙箱环境查询磁盘空间
\`[System.IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady } | Select-Object Name, VolumeLabel, TotalFreeSpace, TotalSize\` 可绕开 WMI/CIM 服务权限限制。`
  },
  {
    cortex: 'primary',
    agentOrigin: 'antigravity',
    wing: 'agy-engineering',
    wingLabel: 'Antigravity工程殿',
    room: 'palace-guide',
    roomLabel: '记忆宫殿运行机制室',
    slug: 'agy-palace-architecture-axiom',
    title: '记忆宫殿 v3.0（三脑分区协同：主体/旁体/思考感悟）检索与压缩准入公理',
    importance: 'pinned',
    axiom:
      '三脑隔离:主体(反重力常驻)+旁体(跨智能体开关控制)+思考感悟(按开关注入);需完整步骤按#slug调palace_recall读L2(#agy-palace-architecture-axiom)',
    cues: ['记忆宫殿', 'agy-palace', '主体记忆', '旁体记忆', '思考感悟', 'palace_recall', 'palace_store'],
    essence:
      '`agy-palace` v3.0 将记忆划分为三大类脑皮层：①`primary` 主体记忆（反重力对话硬事实，常驻亚毫秒闪回）；②`collateral` 旁体记忆（DSH/Claude/Codex 等其他智能体对话，由「记忆共享」按钮控制开关）；③`reflection` 思考感悟（对主人的了解、任务方式理解与规则自省，由开关控制是否注入，开启会消耗更多 Token）。每次上下文压缩时自动多维评估对话价值决定是否写入。',
    chronicle: `# 记忆宫殿 v3.0 三脑分区运行指南

- **主体记忆 (\`primary\`)**：反重力会话中产出的高价值排障、路径与架构结论，默认开启 \`L1-Facet\` 树突棘切片闪回。
- **旁体记忆 (\`collateral\`)**：外部智能体（DSH / Claude Code / Codex / Gemini CLI）记忆，默认隔离，可在右侧栏面板一键开启跨脑共享。
- **思考感悟 (\`reflection\`)**：对主人的了解、任务拆解方法论与规则自省日志，可在面板一键开关。`
  }
];

function inferCollateralWingRoom(title, content, agentOrigin = 'external') {
  const s = `${title}\n${content}`.toLowerCase();
  if (agentOrigin === 'dsh' && /(dsh|deepseek harness|cordis|surfcore|dafeiyu|大肥鱼)/.test(s)) {
    return { wing: 'allied-agents', wingLabel: '旁体智能体联结殿', room: 'dsh-ecosystem', roomLabel: 'DSH (大肥鱼) 生态室' };
  }
  if (/(bili|bilibili|cdp|agent-desktop|9333|自动化|浏览器)/.test(s)) {
    return { wing: 'allied-agents', wingLabel: '旁体智能体联结殿', room: 'external-automation', roomLabel: '外部自动化与脚本室' };
  }
  if (/(claude|小克)/.test(agentOrigin)) {
    return { wing: 'allied-agents', wingLabel: '旁体智能体联结殿', room: 'claude-code-dialogs', roomLabel: 'Claude Code 对话室' };
  }
  if (/(codex)/.test(agentOrigin)) {
    return { wing: 'allied-agents', wingLabel: '旁体智能体联结殿', room: 'codex-dialogs', roomLabel: 'Codex 对话室' };
  }
  return { wing: 'allied-agents', wingLabel: '旁体智能体联结殿', room: `${agentOrigin}-memories`, roomLabel: `${agentOrigin.toUpperCase()} 跨智能体记忆室` };
}

/**
 * Discovers external AI agents present on the machine in <10ms (read-only).
 */
export function discoverExternalAgents(env = process.env) {
  const home = getHomeDir(env);
  const mnemonDir = resolveMnemonDir(env);
  const dshDir = path.join(home, '.dsh');
  const claudeDir = path.join(home, '.claude');
  const codexDir = path.join(home, '.codex');
  const geminiTmpDir = path.join(home, '.gemini', 'tmp');

  const agents = [];

  // 1. DeepSeek Harness (DSH / .mnemon)
  const hasMnemon = fs.existsSync(path.join(mnemonDir, 'runtime', 'memories.json')) || fs.existsSync(path.join(mnemonDir, 'documents', 'index.json'));
  const dshSessionsDir = path.join(dshDir, 'sessions');
  const hasDshSessions = fs.existsSync(dshSessionsDir);
  if (hasMnemon || hasDshSessions) {
    let memCount = 0;
    let docCount = 0;
    let sessionGroups = 0;
    try {
      const mj = path.join(mnemonDir, 'runtime', 'memories.json');
      if (fs.existsSync(mj)) memCount = (JSON.parse(fs.readFileSync(mj, 'utf8')).entries || []).length;
    } catch {}
    try {
      const dj = path.join(mnemonDir, 'documents', 'index.json');
      if (fs.existsSync(dj)) docCount = (JSON.parse(fs.readFileSync(dj, 'utf8')).documents || []).filter((d) => !d.status || d.status === 'active').length;
    } catch {}
    try {
      if (hasDshSessions) sessionGroups = fs.readdirSync(dshSessionsDir).length;
    } catch {}
    agents.push({
      id: 'dsh',
      label: 'DSH · 大肥鱼 (DeepSeek Harness)',
      detected: true,
      summary: `.mnemon 记忆 ${memCount} 条 / 文档 ${docCount} 篇 / 会话目录 ${sessionGroups} 个`
    });
  }

  // 2. Claude Code
  const claudeProjects = path.join(claudeDir, 'projects');
  const claudeMd = path.join(claudeDir, 'CLAUDE.md');
  if (fs.existsSync(claudeProjects) || fs.existsSync(claudeMd)) {
    let projCount = 0;
    try { if (fs.existsSync(claudeProjects)) projCount = fs.readdirSync(claudeProjects).length; } catch {}
    agents.push({
      id: 'claude-code',
      label: 'Claude Code · 小克',
      detected: true,
      summary: `项目目录 ${projCount} 个${fs.existsSync(claudeMd) ? ' + 全局 CLAUDE.md' : ''}`
    });
  }

  // 3. OpenAI Codex CLI
  const codexSessions = path.join(codexDir, 'sessions');
  const codexMd = path.join(codexDir, 'AGENTS.md');
  if (fs.existsSync(codexSessions) || fs.existsSync(codexMd)) {
    agents.push({
      id: 'codex',
      label: 'OpenAI Codex CLI',
      detected: true,
      summary: `已检测到 ~/.codex 会话与规则目录`
    });
  }

  // 4. Gemini CLI
  if (fs.existsSync(geminiTmpDir)) {
    agents.push({
      id: 'gemini-cli',
      label: 'Gemini CLI',
      detected: true,
      summary: `已检测到 ~/.gemini/tmp 会话缓存`
    });
  }

  return agents;
}

function decodeMultiFrameZstdJsonl(filePath, maxBytes = 512000) {
  if (typeof zlib.zstdDecompressSync !== 'function' || !fs.existsSync(filePath)) return [];
  try {
    const buf = fs.readFileSync(filePath);
    if (buf.length > maxBytes) return [];
    const offsets = [];
    for (let i = 0; i <= buf.length - 4; i++) {
      if (buf[i] === 0x28 && buf[i + 1] === 0xb5 && buf[i + 2] === 0x2f && buf[i + 3] === 0xfd) {
        offsets.push(i);
      }
    }
    const chunks = [];
    for (let k = 0; k < Math.min(offsets.length, 60); k++) {
      const slice = buf.subarray(offsets[k], offsets[k + 1] || buf.length);
      try { chunks.push(zlib.zstdDecompressSync(slice).toString('utf8')); } catch {}
    }
    return chunks.join('\n').split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

function scanJsonlAgentDialogs(rootDir, agentOrigin, { maxFiles = 6 } = {}) {
  if (!fs.existsSync(rootDir)) return [];
  const files = [];
  const walk = (dir, depth = 0) => {
    if (depth > 3 || files.length >= maxFiles * 3) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.name.endsWith('.jsonl') || e.name.endsWith('.jsonl.zstd')) {
        try {
          const st = fs.statSync(full);
          if (st.size > 200 && st.size <= 800000) files.push({ full, mtimeMs: st.mtimeMs });
        } catch {}
      }
    }
  };
  walk(rootDir);
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);

  const RESOLUTION_RE = /(?:已解决|根因|修复|结论|切勿|严禁|必须|定稿|fixed|resolved|root cause|workaround)/i;
  const items = [];

  for (const f of files.slice(0, maxFiles)) {
    const lines = f.full.endsWith('.zstd')
      ? decodeMultiFrameZstdJsonl(f.full)
      : fs.readFileSync(f.full, 'utf8').split('\n').filter(Boolean);

    const texts = [];
    for (const ln of lines) {
      try {
        const o = JSON.parse(ln);
        const txt =
          typeof o.content === 'string'
            ? o.content
            : typeof o.message?.content === 'string'
              ? o.message.content
              : Array.isArray(o.message?.content)
                ? o.message.content.map((c) => c?.text || '').join('\n')
                : typeof o.data?.text === 'string'
                  ? o.data.text
                  : '';
        if (txt && txt.length >= 40) texts.push(txt);
      } catch {}
    }
    if (texts.length === 0) continue;
    const joined = texts.slice(-8).join('\n\n');
    const facts = extractHardFacts(joined, { actionableOnly: true });
    if (facts.length < 2 || !RESOLUTION_RE.test(joined)) continue;

    const hash = sha256(`${agentOrigin}:${f.full}`).slice(0, 10);
    const firstHeading = joined.split('\n').map((s) => s.replace(/^[#>*\-\d.)\s`]+/, '').trim()).find((s) => s.length >= 6) || `${agentOrigin} 对话结论`;
    const title = firstHeading.slice(0, 42);
    const essence = synthesizeEssence(title, joined, { targetMaxChars: 260 });
    const cues = autoExtractCues(title, essence, 7);
    const wr = inferCollateralWingRoom(title, essence, agentOrigin);

    items.push({
      cortex: 'collateral',
      agentOrigin,
      wing: wr.wing,
      wingLabel: wr.wingLabel,
      room: wr.room,
      roomLabel: wr.roomLabel,
      slug: `${agentOrigin}-dlg-${hash}`,
      title,
      cues,
      essence,
      chronicle: joined.slice(0, 3200),
      importance: 'normal',
      source: `${agentOrigin}:session`,
      sourceRef: `${agentOrigin}-session-${hash}`
    });
  }
  return items;
}

/**
 * Seeds ONLY clean Antigravity `primary` starter memories on a brand-new empty DB (does NOT pull external agents into primary).
 */
export function ensureStarterSeedIfEmpty(palaceDb) {
  const stats = palaceDb.getStats();
  if (stats.activeLoci > 0) return { seeded: false, stats };
  const stored = palaceDb.storeBatch(
    DEFAULT_STARTER_SEED.map((s) => ({ ...s, source: 'palace:starter', sourceRef: `starter-${s.slug}` }))
  );
  try {
    palaceDb.linkLoci(
      'windows-junction-migration-protocol',
      'windows-powershell51-utf8-bom-and-driveinfo',
      'shares_env',
      0.84,
      'Windows PowerShell 磁盘扫描与软链接迁移协同规程'
    );
  } catch {}
  palaceDb.getAutomaton();
  return { seeded: true, totalStored: stored.length, stats: palaceDb.getStats() };
}

/**
 * Synchronizes external agents (`~/.mnemon`, `~/.claude`, `~/.codex`, `~/.dsh/sessions`) STRICTLY into `cortex: 'collateral'`.
 * Never resurrects `superseded` or `archived` loci, and never contaminates `primary` or `reflection`!
 */
export function syncMnemonToPalace(
  palaceDb,
  { mnemonDir = resolveMnemonDir(), seedStarterIfEmpty = true, force = false, scanOtherAgents = true } = {}
) {
  const home = getHomeDir();
  const localCurated = loadOptionalLocalCuration();
  const memoryRules = Array.isArray(localCurated.memoryRules) ? localCurated.memoryRules : [];
  const docMap = localCurated.docMap || {};

  // Respect ALL existing loci (including superseded/archived!) so re-sync never resurrects deleted/superseded duplicates!
  const existingRows = palaceDb.db
    .prepare(`SELECT id, slug, source_ref, status, cortex FROM loci`)
    .all();
  const existingBySourceRef = new Map();
  const inactiveSlugsOrIds = new Set();
  const nonCollateralSourceRefs = new Set();

  for (const r of existingRows) {
    if (r.source_ref) {
      existingBySourceRef.set(r.source_ref, r);
      if (r.cortex === 'primary' || r.cortex === 'reflection') {
        nonCollateralSourceRefs.add(r.source_ref);
      }
    }
    if (r.status !== 'active') {
      inactiveSlugsOrIds.add(r.id);
      inactiveSlugsOrIds.add(r.slug);
      if (r.source_ref) inactiveSlugsOrIds.add(r.source_ref);
    }
  }

  const batch = [];
  const docUuidToLocusId = new Map();
  const rawDocReferences = [];

  // 1. ~/.mnemon/runtime/memories.json -> strictly `cortex: 'collateral'`, `agentOrigin: 'dsh'`
  const memJsonPath = path.join(mnemonDir, 'runtime', 'memories.json');
  let mnemonMemoriesCount = 0;
  if (fs.existsSync(memJsonPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(memJsonPath, 'utf8'));
      const entries = Array.isArray(raw.entries) ? raw.entries : [];
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const content = String(entry.content || '').trim();
        if (!content) continue;
        mnemonMemoriesCount++;

        const sourceHash = sha256(content).slice(0, 12);
        const sourceRef = `mnemon-mem-${sourceHash}`;
        if (inactiveSlugsOrIds.has(sourceRef) || nonCollateralSourceRefs.has(sourceRef)) continue;
        if (!force && existingBySourceRef.has(sourceRef)) continue;

        const curated = memoryRules.find((c) => c.match && content.includes(c.match));
        const fallback = inferCollateralWingRoom('', content, 'dsh');

        if (curated) {
          if (inactiveSlugsOrIds.has(curated.slug)) continue;
          batch.push({
            cortex: 'collateral',
            agentOrigin: 'dsh',
            wing: curated.wing || fallback.wing,
            room: curated.room || fallback.room,
            roomLabel: curated.roomLabel || fallback.roomLabel,
            slug: curated.slug,
            title: curated.title,
            axiom: curated.axiom,
            cues: curated.cues,
            essence: curated.essence,
            chronicle: content,
            // Never allow external agent memories to become `pinned` in Antigravity!
            importance: entry.importance === 'critical' || curated.importance === 'critical' ? 'critical' : 'normal',
            source: 'mnemon:memory',
            sourceRef,
            createdAt: entry.created_at,
            updatedAt: entry.updated_at
          });
        } else {
          const firstClause = content.split(/[：:；。\n]/)[0].replace(/[#*`]/g, '').trim().slice(0, 40);
          const slug = `mnemon-${slugify(firstClause, 'mem').slice(0, 28)}-${sourceHash.slice(0, 6)}`;
          if (inactiveSlugsOrIds.has(slug)) continue;
          batch.push({
            cortex: 'collateral',
            agentOrigin: 'dsh',
            wing: fallback.wing,
            room: fallback.room,
            roomLabel: fallback.roomLabel,
            slug,
            title: firstClause || `DSH 导入记忆 #${i + 1}`,
            chronicle: content,
            importance: entry.importance === 'critical' ? 'critical' : 'normal',
            source: 'mnemon:memory',
            sourceRef,
            createdAt: entry.created_at,
            updatedAt: entry.updated_at
          });
        }
      }
    } catch {}
  }

  // 2. ~/.mnemon/documents/index.json + active/*.md -> strictly `cortex: 'collateral'`, `agentOrigin: 'dsh'`
  const docIndexPath = path.join(mnemonDir, 'documents', 'index.json');
  let mnemonDocsCount = 0;
  if (fs.existsSync(docIndexPath)) {
    try {
      const idxData = JSON.parse(fs.readFileSync(docIndexPath, 'utf8'));
      const docs = Array.isArray(idxData.documents) ? idxData.documents : [];
      for (const doc of docs) {
        if (doc.status && doc.status !== 'active') continue;
        const mdPath = path.join(mnemonDir, doc.relativePath || path.join('documents', 'active', doc.filename));
        const mdContent = fs.existsSync(mdPath)
          ? fs.readFileSync(mdPath, 'utf8')
          : `# ${doc.title}\n\n${doc.description || ''}`;
        mnemonDocsCount++;

        if (inactiveSlugsOrIds.has(doc.id) || nonCollateralSourceRefs.has(doc.id)) continue;
        if (!force && existingBySourceRef.has(doc.id)) {
          docUuidToLocusId.set(doc.id, existingBySourceRef.get(doc.id).id);
          continue;
        }

        const curatedDoc = docMap[doc.id];
        const fallback = inferCollateralWingRoom(doc.title, mdContent, 'dsh');
        const wing = curatedDoc?.wing || fallback.wing;
        const room = curatedDoc?.room || fallback.room;
        const slug = curatedDoc?.slug || slugify(doc.filename?.replace(/\.md$/i, '') || doc.title, 'doc');
        const locusId = `${wing}/${room}/${slug}`;
        if (inactiveSlugsOrIds.has(locusId) || inactiveSlugsOrIds.has(slug)) continue;
        docUuidToLocusId.set(doc.id, locusId);

        const uuidRe = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
        let um;
        while ((um = uuidRe.exec(mdContent)) !== null) {
          const refUuid = um[0].toLowerCase();
          if (refUuid !== String(doc.id).toLowerCase()) {
            rawDocReferences.push({ fromLocusId: locusId, targetDocUuid: refUuid });
          }
        }

        batch.push({
          id: locusId,
          cortex: 'collateral',
          agentOrigin: 'dsh',
          wing,
          room,
          roomLabel: curatedDoc?.roomLabel || fallback.roomLabel,
          slug,
          title: curatedDoc?.title || doc.title,
          cues: curatedDoc?.cues || [...(doc.sourcePaths || [])],
          essence: curatedDoc?.essence || undefined,
          chronicle: mdContent,
          importance: curatedDoc?.importance === 'critical' ? 'critical' : 'normal',
          source: 'mnemon:document',
          sourceRef: doc.id,
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt
        });
      }
    } catch {}
  }

  // 3. Optional scan of Claude Code / Codex / DSH session logs
  let externalDialogsCount = 0;
  if (scanOtherAgents) {
    const extraDialogs = [
      ...scanJsonlAgentDialogs(path.join(home, '.claude', 'projects'), 'claude-code', { maxFiles: 5 }),
      ...scanJsonlAgentDialogs(path.join(home, '.codex', 'sessions'), 'codex', { maxFiles: 5 }),
      ...scanJsonlAgentDialogs(path.join(home, '.dsh', 'sessions'), 'dsh', { maxFiles: 4 })
    ];
    for (const item of extraDialogs) {
      if (inactiveSlugsOrIds.has(item.sourceRef) || existingBySourceRef.has(item.sourceRef)) continue;
      batch.push(item);
      externalDialogsCount++;
    }
  }

  const currentStats = palaceDb.getStats();
  if (batch.length === 0) {
    if (currentStats.activeLoci === 0 && seedStarterIfEmpty) {
      const seeded = ensureStarterSeedIfEmpty(palaceDb);
      return {
        skippedUnchanged: false,
        seededStarter: true,
        mnemonMemoriesCount: 0,
        mnemonDocsCount: 0,
        externalDialogsCount: 0,
        detectedAgents: discoverExternalAgents(),
        totalStored: seeded.totalStored || 0,
        synapsesWired: 1,
        stats: seeded.stats
      };
    }
    return {
      skippedUnchanged: true,
      mnemonMemoriesCount,
      mnemonDocsCount,
      externalDialogsCount,
      detectedAgents: discoverExternalAgents(),
      stats: currentStats
    };
  }

  const stored = palaceDb.storeBatch(batch);

  const synapsesToWire = rawDocReferences
    .map((r) => ({
      src: r.fromLocusId,
      dst: docUuidToLocusId.get(r.targetDocUuid),
      rel: 'shares_env',
      weight: 0.85,
      note: '原卷文档显式交叉引用'
    }))
    .filter((x) => x.src && x.dst);

  let wiredCount = 0;
  for (const s of synapsesToWire) {
    try {
      palaceDb.linkLoci(s.src, s.dst, s.rel || 'related_to', s.weight || 0.8, s.note || '');
      wiredCount++;
    } catch {}
  }

  palaceDb.getAutomaton();

  return {
    skippedUnchanged: false,
    mnemonMemoriesCount,
    mnemonDocsCount,
    externalDialogsCount,
    detectedAgents: discoverExternalAgents(),
    totalStored: stored.length,
    synapsesWired: wiredCount,
    stats: palaceDb.getStats()
  };
}
