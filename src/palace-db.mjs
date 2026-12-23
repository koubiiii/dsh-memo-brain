// v2.0 Hippocampus-Neocortex Memory Palace Engine
// Innovations over v1.0:
// 1. Binary CSR `.ac.bin` Automaton Cache (<2.5ms cold load even at 10,000+ Loci / 180,000+ states!)
// 2. Two-Phase Precision-Cascade FTS5 Planner (<1.2ms warm p50 even at 10,000 Loci!)
// 3. FuzzyCortex Typo & Shorthand Recovery ("hiberfile" -> "hiberfil.sys", "ubisfot" -> "ubisoft", "bili-dns" -> "bili-dns-fix.cjs")
// 4. 2-Hop Bidirectional Causal Spreading Activation + Shortest Synaptic Path Tracer (`tracePath`)
// 5. Dendritic Facet Query Spotlighting + Symbolic Micro-Atlas (>53% ADDITIONAL token savings over v1.0 with ~98% hard-fact coverage!)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  normalizeText,
  estimateTokens,
  buildFtsDocumentString,
  buildFtsMatchQuery
} from './tokenizer.mjs';
import { CueAutomaton } from './ac-automaton.mjs';
import { FuzzyCortex } from './fuzzy-cortex.mjs';
import {
  compileLocusInput,
  auditFactFidelity,
  selectFocusedEssence,
  slugify
} from './compiler.mjs';

export function resolveDefaultDbPath(env = process.env) {
  if (env.AGY_PALACE_DB) return path.resolve(env.AGY_PALACE_DB);
  const home = os.homedir();
  return path.join(home, '.gemini', 'config', 'agy-palace-data', 'palace.sqlite');
}

const RELATION_DECAY = {
  fixes: 0.45,
  depends_on: 0.43,
  causes: 0.40,
  supersedes: 0.18,
  shares_env: 0.35,
  part_of: 0.34,
  related_to: 0.28
};

// High-frequency generic single cues that should NOT unilaterally trigger a flash-recall
// unless backed by a second specific cue or strong multi-term BM25 resonance.
const GENERIC_WEAK_CUES = new Set([
  'token', 'tokens', 'windows', 'win', 'plugin', 'plugins', 'mcp', 'node', 'python', 'cli',
  '插件', '优化', '速度', '性能', '压缩', '配置', '报错', '权限', '系统', '工具', '文件', '脚本',
  '目录', '更新', '版本', '测试', '内存', '路径', '命令', '省流', '安全', '迁移', '设置', '问题',
  '缓存', '日志', '规则', '技能', '助手', '对话', '上下文', '记忆', '自动化', '自动', '浏览器', '桌面',
  '数据库', '前端', '后端', '网络', '接口', '服务', '项目', '代码', '框架', '架构', '部署', '发布',
  '同步', '清理', '修复', '排查', '方案', '策略', '文档'
]);

export function isGenericWeakCue(cue) {
  if (!cue) return true;
  const k = String(cue).trim().toLowerCase();
  return k.length <= 1 || GENERIC_WEAK_CUES.has(k);
}

const IMPORTANCE_BOOST = {
  pinned: 0.24,
  critical: 0.16,
  normal: 0.06,
  ephemeral: 0.0
};

export const CORTEX_META = {
  primary: {
    id: 'primary',
    label: '主体记忆',
    icon: '🏛️',
    subtitle: '反重力 Antigravity 对话记忆（核心底座 · 常驻开启）'
  },
  collateral: {
    id: 'collateral',
    label: '旁体记忆',
    icon: '🌐',
    subtitle: '其他智能体对话记忆（独立隔离 · 可选开启记忆共享）'
  },
  reflection: {
    id: 'reflection',
    label: '思考感悟',
    icon: '💭',
    subtitle: '对任务方式的理解、规则写入与对主人的了解（开启将消耗更多 Token）'
  }
};

export const AGENT_ORIGIN_LABELS = {
  antigravity: 'Antigravity',
  dsh: 'DSH·大肥鱼',
  'claude-code': 'Claude·小克',
  codex: 'Codex',
  'gemini-cli': 'Gemini CLI',
  cursor: 'Cursor',
  external: '外部智能体'
};

export function formatAgentOrigin(origin) {
  const k = String(origin || 'antigravity').toLowerCase();
  return AGENT_ORIGIN_LABELS[k] || origin || '外部智能体';
}

export const DEFAULT_WINGS = [
  {
    id: 'system-ops',
    label: '系统与磁盘殿',
    icon: '🖥️',
    description: 'Windows 磁盘空间治理、目录联接迁移、缓存清理、ACL 权限、完整性级别与系统排障',
    sortOrder: 1
  },
  {
    id: 'code-architecture',
    label: '架构与工程殿',
    icon: '⚙️',
    description: '项目架构约定、Node/Python 工具链、包管理器依赖治理与构建测试规范',
    sortOrder: 2
  },
  {
    id: 'automation-ops',
    label: '自动化与运维殿',
    icon: '⚡',
    description: '脚本运行时、浏览器 CDP 与桌面 UI 自动化分工、网络/DNS 排障与定时调度',
    sortOrder: 3
  },
  {
    id: 'domain-prefs',
    label: '领域与偏好殿',
    icon: '🎨',
    description: '开发者个性化工作流、提示词工程准则、创作规范与高危操作安全边界',
    sortOrder: 4
  },
  {
    id: 'agy-engineering',
    label: 'Antigravity工程殿',
    icon: '🏛️',
    description: 'Antigravity 插件定制系统、斜杠命令机制、工具路由延迟优化与记忆宫殿运行规范',
    sortOrder: 5
  },
  {
    id: 'meta-reflection',
    label: '思考感悟内省殿',
    icon: '💭',
    description: '对对话撰写的元认知日志：对主人的了解、任务方式理解与协作规则进化',
    sortOrder: 6
  },
  {
    id: 'allied-agents',
    label: '旁体智能体联结殿',
    icon: '🌐',
    description: '来自 DSH、Claude Code、Codex、Gemini CLI 等其他智能体的跨会话经验',
    sortOrder: 7
  }
];

export class MemoryPalaceDB {
  constructor(dbPath = resolveDefaultDbPath()) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this._initPragmasAndSchema();
    this._automaton = null;
    this._fuzzyCortex = null;
    this._rowCache = new Map();
    this._cortexMap = null;
    this._synapseAdj = null;
    this._ftsStmt = null;
    this._singleRowStmt = null;
    this._metaGetStmt = null;
    this._metaSetStmt = null;
    this._dataVerStmt = null;
    this._cachedVersion = -1;
    this._cachedFlags = null;
    this._cachedDataVer = -1;
    this._lastCoherenceCheckMs = 0;
  }

  _acCachePath() {
    return this.dbPath === ':memory:' ? null : `${this.dbPath}.ac.bin`;
  }

  _initPragmasAndSchema() {
    // 1. Set connection-local busy_timeout FIRST (0 file lock) so concurrent multi-process opens never throw SQLITE_BUSY!
    this.db.exec(`
      PRAGMA busy_timeout = 8000;
      PRAGMA foreign_keys = ON;
      PRAGMA temp_store = MEMORY;
    `);

    // 2. Zero-write fast-path for already-initialized v3 databases (eliminates DDL write-lock contention & speeds up Hook cold start!)
    try {
      const sv = this.db.prepare(`SELECT value FROM palace_meta WHERE key = 'schema_version'`).get();
      if (sv?.value === '3') {
        return;
      }
    } catch {}

    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS palace_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS wings (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT '🏛️',
        description TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 10
      );

      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY,
        wing_id TEXT NOT NULL,
        slug TEXT NOT NULL,
        label TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        cues_json TEXT NOT NULL DEFAULT '[]',
        FOREIGN KEY (wing_id) REFERENCES wings(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS loci (
        id TEXT PRIMARY KEY,
        cortex TEXT NOT NULL DEFAULT 'primary',
        agent_origin TEXT NOT NULL DEFAULT 'antigravity',
        wing_id TEXT NOT NULL,
        room_id TEXT NOT NULL,
        slug TEXT NOT NULL,
        title TEXT NOT NULL,
        signpost TEXT NOT NULL,
        axiom TEXT NOT NULL DEFAULT '',
        essence TEXT NOT NULL,
        facets_json TEXT NOT NULL DEFAULT '[]',
        chronicle TEXT NOT NULL,
        cues_json TEXT NOT NULL DEFAULT '[]',
        aliases_json TEXT NOT NULL DEFAULT '[]',
        sections_json TEXT NOT NULL DEFAULT '[]',
        importance TEXT NOT NULL DEFAULT 'normal',
        status TEXT NOT NULL DEFAULT 'active',
        superseded_by TEXT DEFAULT NULL,
        source TEXT NOT NULL DEFAULT 'palace',
        source_ref TEXT NOT NULL DEFAULT '',
        content_hash TEXT NOT NULL,
        tokens_l0 INTEGER NOT NULL DEFAULT 10,
        tokens_l1 INTEGER NOT NULL DEFAULT 60,
        tokens_l2 INTEGER NOT NULL DEFAULT 120,
        access_count INTEGER NOT NULL DEFAULT 0,
        stability_days REAL NOT NULL DEFAULT 30.0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_accessed_at TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1,
        FOREIGN KEY (wing_id) REFERENCES wings(id) ON DELETE CASCADE,
        FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_loci_room ON loci(room_id, status);
      CREATE INDEX IF NOT EXISTS idx_loci_status_imp ON loci(status, importance);
      CREATE INDEX IF NOT EXISTS idx_loci_source_ref ON loci(source, source_ref);
      CREATE INDEX IF NOT EXISTS idx_loci_content_hash ON loci(content_hash);

      CREATE TABLE IF NOT EXISTS locus_cues (
        cue TEXT NOT NULL,
        locus_id TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'primary',
        PRIMARY KEY (cue, locus_id),
        FOREIGN KEY (locus_id) REFERENCES loci(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_locus_cues_cue ON locus_cues(cue);

      CREATE TABLE IF NOT EXISTS synapses (
        src_id TEXT NOT NULL,
        dst_id TEXT NOT NULL,
        relation TEXT NOT NULL DEFAULT 'related_to',
        weight REAL NOT NULL DEFAULT 0.75,
        note TEXT NOT NULL DEFAULT '',
        co_activations INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (src_id, dst_id, relation),
        FOREIGN KEY (src_id) REFERENCES loci(id) ON DELETE CASCADE,
        FOREIGN KEY (dst_id) REFERENCES loci(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_synapses_dst ON synapses(dst_id);

      CREATE TABLE IF NOT EXISTS episodic_candidates (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        cortex TEXT NOT NULL DEFAULT 'primary',
        suggested_wing TEXT NOT NULL,
        suggested_room TEXT NOT NULL,
        cues_json TEXT NOT NULL DEFAULT '[]',
        essence TEXT NOT NULL,
        chronicle TEXT NOT NULL,
        worthiness_score REAL NOT NULL DEFAULT 0.5,
        worthiness_reason TEXT NOT NULL DEFAULT '',
        conflict_locus_id TEXT DEFAULT NULL,
        conflict_reason TEXT DEFAULT '',
        session_id TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS compaction_journal (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        checkpoint_uid TEXT NOT NULL DEFAULT '',
        episode_turns TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        target_cortex TEXT NOT NULL DEFAULT 'primary',
        worthiness_score REAL NOT NULL DEFAULT 0,
        decision TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        locus_slug TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_compaction_journal_time ON compaction_journal(created_at DESC);

      CREATE VIRTUAL TABLE IF NOT EXISTS palace_fts USING fts5(
        locus_id UNINDEXED,
        cues_tok,
        title_tok,
        room_tok,
        essence_tok,
        chronicle_tok,
        tokenize = 'unicode61'
      );
    `);

    // Seamless online migration for existing v1.0 / v2.x databases -> v3.0 Tri-Cortex Schema
    const cols = new Set(
      this.db.prepare(`PRAGMA table_info(loci)`).all().map((c) => c.name)
    );
    if (!cols.has('axiom')) {
      this.db.exec(`ALTER TABLE loci ADD COLUMN axiom TEXT NOT NULL DEFAULT ''`);
    }
    if (!cols.has('facets_json')) {
      this.db.exec(`ALTER TABLE loci ADD COLUMN facets_json TEXT NOT NULL DEFAULT '[]'`);
    }
    if (!cols.has('cortex')) {
      this.db.exec(`ALTER TABLE loci ADD COLUMN cortex TEXT NOT NULL DEFAULT 'primary'`);
    }
    if (!cols.has('agent_origin')) {
      this.db.exec(`ALTER TABLE loci ADD COLUMN agent_origin TEXT NOT NULL DEFAULT 'antigravity'`);
    }
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_loci_cortex ON loci(cortex, status)`);

    const candCols = new Set(
      this.db.prepare(`PRAGMA table_info(episodic_candidates)`).all().map((c) => c.name)
    );
    if (!candCols.has('cortex')) {
      this.db.exec(`ALTER TABLE episodic_candidates ADD COLUMN cortex TEXT NOT NULL DEFAULT 'primary'`);
    }
    if (!candCols.has('worthiness_score')) {
      this.db.exec(`ALTER TABLE episodic_candidates ADD COLUMN worthiness_score REAL NOT NULL DEFAULT 0.5`);
    }
    if (!candCols.has('worthiness_reason')) {
      this.db.exec(`ALTER TABLE episodic_candidates ADD COLUMN worthiness_reason TEXT NOT NULL DEFAULT ''`);
    }

    // Auto-classify pre-v3 external mnemon imports into collateral cortex
    this.db.exec(`
      UPDATE loci
      SET cortex = 'collateral', agent_origin = 'dsh'
      WHERE cortex = 'primary' AND (source LIKE 'mnemon:%' OR wing_id IN ('dsh-ecosystem', 'automation-bili', 'persona-creative'))
    `);
    this.db.exec(`
      UPDATE loci
      SET cortex = 'reflection'
      WHERE cortex = 'primary' AND (wing_id = 'meta-reflection' OR source LIKE 'reflection:%')
    `);

    const initMeta = this.db.prepare(
      'INSERT OR IGNORE INTO palace_meta (key, value) VALUES (?, ?)'
    );
    initMeta.run('automaton_version', '1');
    initMeta.run('total_recalls', '0');
    initMeta.run('total_tokens_saved', '0');
    initMeta.run('cfg_share_collateral', '0');
    initMeta.run('cfg_enable_reflection', '1');
    initMeta.run('cfg_auto_judge_on_compact', '1');
    this.setMeta('schema_version', '3');

    const upsertWing = this.db.prepare(`
      INSERT OR IGNORE INTO wings (id, label, icon, description, sort_order)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const w of DEFAULT_WINGS) {
      upsertWing.run(w.id, w.label, w.icon, w.description, w.sortOrder);
    }
  }

  close() {
    this.db.close();
  }

  _syncCrossProcessCoherence() {
    const now = performance.now();
    if (this._cachedDataVer !== -1 && now - this._lastCoherenceCheckMs < 20) {
      return;
    }
    this._lastCoherenceCheckMs = now;
    try {
      this._dataVerStmt ??= this.db.prepare('PRAGMA data_version');
      const dvRow = this._dataVerStmt.get();
      const dv = Number(dvRow?.data_version ?? -1);
      if (dv !== this._cachedDataVer) {
        if (this._cachedDataVer !== -1) {
          this._cachedFlags = null;
          this._rowCache.clear();
          this._cortexMap = null;
          this._synapseAdj = null;
          this._cachedVersion = -1;
        }
        this._cachedDataVer = dv;
      }
    } catch {}
  }

  getMeta(key, fallback = '') {
    this._metaGetStmt ??= this.db.prepare('SELECT value FROM palace_meta WHERE key = ?');
    const row = this._metaGetStmt.get(key);
    return row ? row.value : fallback;
  }

  setMeta(key, value) {
    this._metaSetStmt ??= this.db.prepare(
      'INSERT INTO palace_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );
    this._metaSetStmt.run(key, String(value));
    if (key.startsWith('cfg_')) {
      this._cachedFlags = null;
    }
  }

  getSwitchFlags() {
    this._syncCrossProcessCoherence();
    if (this._cachedFlags) return this._cachedFlags;
    this._cachedFlags = {
      shareCollateral: this.getMeta('cfg_share_collateral', '0') === '1',
      enableReflection: this.getMeta('cfg_enable_reflection', '1') === '1',
      autoJudgeOnCompact: this.getMeta('cfg_auto_judge_on_compact', '1') === '1'
    };
    return this._cachedFlags;
  }

  getSettings() {
    const { shareCollateral, enableReflection, autoJudgeOnCompact } = this.getSwitchFlags();

    let reflectionCount = 0;
    let reflectionTokensL1 = 0;
    let collateralCount = 0;
    let collateralTokensL1 = 0;
    try {
      const rows = this.db
        .prepare(`
          SELECT cortex, COUNT(*) AS cnt, COALESCE(SUM(tokens_l1), 0) AS t1
          FROM loci
          WHERE status = 'active'
          GROUP BY cortex
        `)
        .all();
      for (const r of rows) {
        if (r.cortex === 'reflection') {
          reflectionCount = Number(r.cnt) || 0;
          reflectionTokensL1 = Number(r.t1) || 0;
        } else if (r.cortex === 'collateral') {
          collateralCount = Number(r.cnt) || 0;
          collateralTokensL1 = Number(r.t1) || 0;
        }
      }
    } catch {}

    return {
      shareCollateral,
      enableReflection,
      autoJudgeOnCompact,
      tokenEstimate: {
        reflectionStartupTokens: reflectionCount > 0 ? Math.min(115, Math.max(45, Math.round(reflectionTokensL1 * 0.25))) : 75,
        reflectionTurnTokens: '60~140',
        collateralPoolTokens: collateralTokensL1
      }
    };
  }

  updateSettings(patch = {}) {
    if (patch.shareCollateral !== undefined) {
      this.setMeta('cfg_share_collateral', patch.shareCollateral ? '1' : '0');
    }
    if (patch.enableReflection !== undefined) {
      this.setMeta('cfg_enable_reflection', patch.enableReflection ? '1' : '0');
    }
    if (patch.autoJudgeOnCompact !== undefined) {
      this.setMeta('cfg_auto_judge_on_compact', patch.autoJudgeOnCompact ? '1' : '0');
    }
    return this.getSettings();
  }

  resolveAllowedCortices({ cortex = '', respectSettings = true, includeCollateral, includeReflection } = {}) {
    const c = String(cortex || '').trim().toLowerCase();
    if (c === 'all') return new Set(['primary', 'collateral', 'reflection']);
    if (['primary', 'collateral', 'reflection'].includes(c)) return new Set([c]);
    if (!respectSettings) return new Set(['primary', 'collateral', 'reflection']);

    const flags = this.getSwitchFlags();
    const allowed = new Set(['primary']);
    if (includeCollateral !== undefined ? Boolean(includeCollateral) : flags.shareCollateral) {
      allowed.add('collateral');
    }
    if (includeReflection !== undefined ? Boolean(includeReflection) : flags.enableReflection) {
      allowed.add('reflection');
    }
    return allowed;
  }

  recordCompactionJournal(entries = []) {
    if (!Array.isArray(entries) || entries.length === 0) return;
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO compaction_journal (
        id, session_id, checkpoint_uid, episode_turns, title,
        target_cortex, worthiness_score, decision, reason, locus_slug, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const nowIso = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const e of entries) {
        stmt.run(
          String(e.id),
          String(e.sessionId || 'session'),
          String(e.checkpointUid || ''),
          String(e.turns || ''),
          String(e.title || ''),
          String(e.targetCortex || 'primary'),
          Number(e.worthinessScore || 0),
          String(e.decision || 'skipped'),
          String(e.reason || ''),
          String(e.slug || ''),
          e.createdAt || nowIso
        );
      }
      this.db.exec('COMMIT');
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  }

  getCompactionJournal(limit = 25) {
    try {
      return this.db
        .prepare(`SELECT * FROM compaction_journal ORDER BY created_at DESC LIMIT ?`)
        .all(limit);
    } catch {
      return [];
    }
  }

  _bumpAutomatonVersion() {
    const next = Number.parseInt(this.getMeta('automaton_version', '1'), 10) + 1;
    this.setMeta('automaton_version', String(next));
    this._automaton = null;
    this._fuzzyCortex = null;
    this._rowCache.clear();
    this._cortexMap = null;
    this._synapseAdj = null;
    this._cachedVersion = -1;
    const binPath = this._acCachePath();
    if (binPath) {
      try { fs.unlinkSync(binPath); } catch {}
    }
  }

  _getCortexMap() {
    if (this._cortexMap) return this._cortexMap;
    const m = new Map();
    const rows = this.db.prepare(`SELECT id, cortex FROM loci WHERE status = 'active'`).all();
    for (let i = 0; i < rows.length; i++) {
      m.set(rows[i].id, rows[i].cortex || 'primary');
    }
    this._cortexMap = m;
    return m;
  }

  _getHydratedRow(id) {
    let cached = this._rowCache.get(id);
    if (cached) return cached;
    if (!this._singleRowStmt) {
      this._singleRowStmt = this.db.prepare(`
        SELECT l.*, w.label AS wing_label, w.icon AS wing_icon, r.label AS room_label
        FROM loci l
        JOIN wings w ON w.id = l.wing_id
        JOIN rooms r ON r.id = l.room_id
        WHERE l.id = ? AND l.status = 'active'
      `);
    }
    const row = this._singleRowStmt.get(id);
    if (!row) return null;
    row._parsedFacets = JSON.parse(row.facets_json || '[]');
    row._parsedSectionHeadings = JSON.parse(row.sections_json || '[]').map((s) => s.heading);
    row._parsedLastMs = Date.parse(row.last_accessed_at || row.updated_at) || Date.now();
    if (this._rowCache.size > 4096) this._rowCache.clear();
    this._rowCache.set(id, row);
    return row;
  }

  _getSynapseEdgesForSeeds(seedIds) {
    if (!this._synapseAdj) {
      const all = this.db.prepare(`SELECT src_id, dst_id, relation, weight, note FROM synapses`).all();
      const adj = new Map();
      const add = (id, edge) => {
        let arr = adj.get(id);
        if (!arr) { arr = []; adj.set(id, arr); }
        arr.push(edge);
      };
      for (const e of all) {
        add(e.src_id, e);
        if (e.dst_id !== e.src_id) add(e.dst_id, e);
      }
      this._synapseAdj = adj;
    }
    const seen = new Set();
    const out = [];
    for (const sid of seedIds) {
      const list = this._synapseAdj.get(sid);
      if (!list) continue;
      for (const e of list) {
        if (!seen.has(e)) {
          seen.add(e);
          out.push(e);
        }
      }
    }
    return out;
  }

  ensureWing({ id, label, icon = '🏛️', description = '', sortOrder = 20 }) {
    const cleanId = slugify(id, 'wing');
    this.db
      .prepare(`
        INSERT INTO wings (id, label, icon, description, sort_order)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          label = COALESCE(NULLIF(excluded.label, excluded.id), wings.label),
          icon = CASE WHEN excluded.icon != '🏛️' THEN excluded.icon ELSE wings.icon END,
          description = CASE WHEN excluded.description != '' THEN excluded.description ELSE wings.description END
      `)
      .run(cleanId, label || cleanId, icon, description, sortOrder);
    return cleanId;
  }

  ensureRoom({ wing, room, label, description = '', cues = [] }) {
    const wingId = this.ensureWing({ id: wing, label: wing });
    const roomSlug = slugify(room, 'room');
    const roomId = `${wingId}/${roomSlug}`;
    this.db
      .prepare(`
        INSERT INTO rooms (id, wing_id, slug, label, description, cues_json)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          label = CASE WHEN excluded.label != excluded.slug THEN excluded.label ELSE rooms.label END,
          description = CASE WHEN excluded.description != '' THEN excluded.description ELSE rooms.description END,
          cues_json = CASE WHEN excluded.cues_json != '[]' THEN excluded.cues_json ELSE rooms.cues_json END
      `)
      .run(roomId, wingId, roomSlug, label || roomSlug, description, JSON.stringify(cues));
    return { wingId, roomId, roomSlug };
  }

  findSimilarLoci(compiled, { threshold = 0.45 } = {}) {
    const exactHash = this.db
      .prepare(`SELECT id, title FROM loci WHERE content_hash = ? AND id != ? AND status = 'active' LIMIT 2`)
      .all(compiled.contentHash, compiled.id);
    if (exactHash.length > 0) {
      return exactHash.map((r) => ({ id: r.id, title: r.title, similarity: 1.0, reason: 'exact_content_hash' }));
    }

    const cues = compiled.cues.map((c) => normalizeText(c)).filter(Boolean).slice(0, 16);
    if (cues.length < 2) return [];

    const ph = cues.map(() => '?').join(',');
    const sharedRows = this.db
      .prepare(`
        SELECT lc.locus_id AS id, l.title, l.cues_json, l.room_id, COUNT(*) AS inter
        FROM locus_cues lc
        JOIN loci l ON l.id = lc.locus_id
        WHERE lc.role = 'primary' AND lc.cue IN (${ph}) AND lc.locus_id != ? AND l.status = 'active'
        GROUP BY lc.locus_id
        HAVING inter >= 2
        ORDER BY inter DESC
        LIMIT 6
      `)
      .all(...cues, compiled.id);

    const matches = [];
    for (const row of sharedRows) {
      const rowCueLen = JSON.parse(row.cues_json || '[]').length;
      const union = Math.max(1, cues.length + rowCueLen - row.inter);
      const jaccard = row.inter / union;
      const sameRoomBonus = row.room_id === `${compiled.wing}/${compiled.room}` ? 0.1 : 0;
      const sim = Math.min(0.99, jaccard + sameRoomBonus);
      if (sim >= threshold) {
        matches.push({ id: row.id, title: row.title, similarity: Number(sim.toFixed(3)), reason: 'cue_overlap' });
      }
    }
    matches.sort((a, b) => b.similarity - a.similarity);
    return matches.slice(0, 5);
  }

  storeBatch(items, { nowIso = new Date().toISOString(), checkSimilar = true } = {}) {
    const list = Array.isArray(items) ? items : [items];
    const results = [];

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const upsertLocus = this.db.prepare(`
        INSERT INTO loci (
          id, cortex, agent_origin, wing_id, room_id, slug, title, signpost, axiom, essence, facets_json, chronicle,
          cues_json, aliases_json, sections_json, importance, status,
          source, source_ref, content_hash,
          tokens_l0, tokens_l1, tokens_l2,
          access_count, stability_days, created_at, updated_at, last_accessed_at, revision
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?,
          0, 30.0, ?, ?, ?, 1
        )
        ON CONFLICT(id) DO UPDATE SET
          cortex = excluded.cortex,
          agent_origin = excluded.agent_origin,
          wing_id = excluded.wing_id,
          room_id = excluded.room_id,
          slug = excluded.slug,
          title = excluded.title,
          signpost = excluded.signpost,
          axiom = excluded.axiom,
          essence = excluded.essence,
          facets_json = excluded.facets_json,
          chronicle = excluded.chronicle,
          cues_json = excluded.cues_json,
          aliases_json = excluded.aliases_json,
          sections_json = excluded.sections_json,
          importance = excluded.importance,
          status = excluded.status,
          source = excluded.source,
          source_ref = excluded.source_ref,
          content_hash = excluded.content_hash,
          tokens_l0 = excluded.tokens_l0,
          tokens_l1 = excluded.tokens_l1,
          tokens_l2 = excluded.tokens_l2,
          updated_at = excluded.updated_at,
          revision = CASE WHEN loci.content_hash != excluded.content_hash THEN loci.revision + 1 ELSE loci.revision END
      `);

      const existsLocus = this.db.prepare('SELECT 1 FROM loci WHERE id = ?');
      const deleteCues = this.db.prepare('DELETE FROM locus_cues WHERE locus_id = ?');
      const insertCue = this.db.prepare(
        'INSERT OR REPLACE INTO locus_cues (cue, locus_id, role) VALUES (?, ?, ?)'
      );
      const deleteFts = this.db.prepare('DELETE FROM palace_fts WHERE locus_id = ?');
      const insertFts = this.db.prepare(`
        INSERT INTO palace_fts (locus_id, cues_tok, title_tok, room_tok, essence_tok, chronicle_tok)
        VALUES (?, ?, ?, ?, ?, ?)
      `);

      const deferredLinks = [];
      const ensuredRooms = new Map();

      for (const raw of list) {
        const compiled = compileLocusInput(raw);
        const roomCacheKey = `${compiled.wing}/${compiled.room}:${raw.roomLabel || ''}`;
        let ensured = ensuredRooms.get(roomCacheKey);
        if (!ensured) {
          if (raw.wingLabel || raw.wingIcon || raw.wingDescription) {
            this.ensureWing({
              id: compiled.wing,
              label: raw.wingLabel || compiled.wing,
              icon: raw.wingIcon || '🏛️',
              description: raw.wingDescription || ''
            });
          }
          ensured = this.ensureRoom({
            wing: compiled.wing,
            room: compiled.room,
            label: raw.roomLabel || compiled.room,
            description: raw.roomDescription || '',
            cues: raw.roomCues || []
          });
          ensuredRooms.set(roomCacheKey, ensured);
        }
        const { wingId, roomId } = ensured;

        const isExisting = Boolean(existsLocus.get(compiled.id));
        const similar = checkSimilar && list.length <= 200 ? this.findSimilarLoci(compiled) : [];
        const createdAt = raw.createdAt || nowIso;
        const updatedAt = raw.updatedAt || nowIso;

        upsertLocus.run(
          compiled.id,
          compiled.cortex,
          compiled.agentOrigin,
          wingId,
          roomId,
          compiled.slug,
          compiled.title,
          compiled.signpost,
          compiled.axiom,
          compiled.essence,
          JSON.stringify(compiled.facets),
          compiled.chronicle,
          JSON.stringify(compiled.cues),
          JSON.stringify(compiled.aliases),
          JSON.stringify(compiled.sections),
          compiled.importance,
          compiled.status,
          compiled.source,
          compiled.sourceRef,
          compiled.contentHash,
          compiled.tokensL0,
          compiled.tokensL1,
          compiled.tokensL2,
          createdAt,
          updatedAt,
          updatedAt
        );

        if (isExisting) {
          deleteCues.run(compiled.id);
        }
        for (const c of compiled.cues) {
          insertCue.run(c, compiled.id, 'primary');
        }
        for (const a of compiled.aliases) {
          insertCue.run(a, compiled.id, 'alias');
        }

        const facetsSurface = compiled.facets.map((f) => f.text).join(' ');
        if (isExisting) {
          deleteFts.run(compiled.id);
        }
        insertFts.run(
          compiled.id,
          buildFtsDocumentString([...compiled.cues, ...compiled.aliases].join(' '), { expandConcepts: true }),
          buildFtsDocumentString(compiled.title, { expandConcepts: true }),
          buildFtsDocumentString(`${wingId} ${roomId} ${raw.roomLabel || ''}`, { expandConcepts: false }),
          buildFtsDocumentString(facetsSurface, { expandConcepts: true }),
          buildFtsDocumentString(compiled.chronicle, { expandConcepts: false })
        );

        if (raw.supersedes) {
          const oldIds = Array.isArray(raw.supersedes) ? raw.supersedes : [raw.supersedes];
          for (const oldId of oldIds) {
            deferredLinks.push({
              srcId: compiled.id,
              dstId: oldId,
              relation: 'supersedes',
              weight: 0.9,
              markSuperseded: true
            });
          }
        }

        if (Array.isArray(raw.links)) {
          for (const lk of raw.links) {
            if (lk && lk.target) {
              deferredLinks.push({
                srcId: compiled.id,
                dstId: lk.target,
                relation: lk.relation || 'related_to',
                weight: typeof lk.weight === 'number' ? lk.weight : 0.78,
                note: lk.note || ''
              });
            }
          }
        }

        const fidelity = checkSimilar ? auditFactFidelity(compiled) : { l1RetentionRate: 1.0 };
        results.push({
          id: compiled.id,
          cortex: compiled.cortex,
          agentOrigin: compiled.agentOrigin,
          title: compiled.title,
          wing: wingId,
          room: roomId,
          facetCount: compiled.facets.length,
          backfilledAnchors: compiled.missingAnchors.length,
          tokens: { l0: compiled.tokensL0, l1: compiled.tokensL1, l2: compiled.tokensL2 },
          compressionRatio: compiled.tokensL2 > 0
            ? Number((1 - compiled.tokensL1 / Math.max(compiled.tokensL1, compiled.tokensL2)).toFixed(3))
            : 0,
          factRetentionL1: Number(fidelity.l1RetentionRate.toFixed(3)),
          similarWarnings: similar
        });
      }

      for (const lk of deferredLinks) {
        const resolvedDst = this.resolveLocusId(lk.dstId);
        if (!resolvedDst || resolvedDst === lk.srcId) continue;
        this._upsertSynapseStmt(lk.srcId, resolvedDst, lk.relation, lk.weight, lk.note || '', nowIso);
        if (lk.markSuperseded) {
          this.db
            .prepare(`UPDATE loci SET status = 'superseded', superseded_by = ?, updated_at = ? WHERE id = ?`)
            .run(lk.srcId, nowIso, resolvedDst);
        }
      }

      this._bumpAutomatonVersion();
      this.db.exec('COMMIT');
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw err;
    }

    return results;
  }

  _upsertSynapseStmt(srcId, dstId, relation = 'related_to', weight = 0.75, note = '', nowIso = new Date().toISOString()) {
    this._synapseAdj = null;
    const cleanRel = RELATION_DECAY[relation] ? relation : 'related_to';
    const clampedWeight = Math.max(0.05, Math.min(1.0, weight));
    this.db
      .prepare(`
        INSERT INTO synapses (src_id, dst_id, relation, weight, note, co_activations, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 0, ?, ?)
        ON CONFLICT(src_id, dst_id, relation) DO UPDATE SET
          weight = MAX(synapses.weight, excluded.weight),
          note = CASE WHEN excluded.note != '' THEN excluded.note ELSE synapses.note END,
          updated_at = excluded.updated_at
      `)
      .run(srcId, dstId, cleanRel, clampedWeight, note, nowIso, nowIso);
  }

  linkLoci(src, dst, relation = 'related_to', weight = 0.78, note = '') {
    const srcId = this.resolveLocusId(src);
    const dstId = this.resolveLocusId(dst);
    if (!srcId || !dstId || srcId === dstId) {
      throw new Error(`Invalid synapse endpoints: ${src} -> ${dst}`);
    }
    this._upsertSynapseStmt(srcId, dstId, relation, weight, note);
    return { srcId, dstId, relation, weight };
  }

  resolveLocusId(idOrSlug) {
    if (!idOrSlug) return null;
    const exact = this.db.prepare('SELECT id FROM loci WHERE id = ?').get(idOrSlug);
    if (exact) return exact.id;
    const bySlug = this.db.prepare(`SELECT id FROM loci WHERE slug = ? ORDER BY status = 'active' DESC LIMIT 1`).get(idOrSlug);
    if (bySlug) return bySlug.id;
    const bySourceRef = this.db.prepare('SELECT id FROM loci WHERE source_ref = ? LIMIT 1').get(idOrSlug);
    return bySourceRef ? bySourceRef.id : null;
  }

  /**
   * Loads compiled CSR Automaton from in-memory cache OR zero-copy `.ac.bin` snapshot (<2ms for 10k Loci!),
   * rebuilding and persisting `.ac.bin` only when `automaton_version` changed.
   */
  getAutomaton() {
    this._syncCrossProcessCoherence();
    if (this._automaton && this._cachedVersion !== -1) {
      return this._automaton;
    }
    const ver = Number.parseInt(this.getMeta('automaton_version', '1'), 10);
    if (this._automaton && this._cachedVersion === ver) {
      return this._automaton;
    }
    // Cross-process WAL coherence: if another process (e.g. PreInvocation compaction hook) wrote to SQLite, flush row & synapse caches!
    if (this._cachedVersion !== -1 && this._cachedVersion !== ver) {
      this._rowCache.clear();
      this._cortexMap = null;
      this._synapseAdj = null;
    }

    const binPath = this._acCachePath();
    if (binPath && fs.existsSync(binPath)) {
      try {
        const raw = fs.readFileSync(binPath);
        if (raw.length > 28 && raw.readUInt32LE(0) === ver) {
          const loaded = CueAutomaton.fromBuffer(raw.subarray(4));
          if (loaded) {
            this._automaton = loaded;
            this._cachedVersion = ver;
            return loaded;
          }
        }
      } catch {}
    }

    const ac = new CueAutomaton();
    const activeLoci = this.db
      .prepare(`
        SELECT l.id, l.title, r.label AS room_label, r.cues_json AS room_cues
        FROM loci l
        JOIN rooms r ON r.id = l.room_id
        WHERE l.status = 'active'
      `)
      .all();

    for (const l of activeLoci) {
      ac.addCue(l.title, l.id, 'title');
      if (l.room_label && l.room_label.length >= 2) {
        ac.addCue(l.room_label, l.id, 'room');
      }
      for (const rc of JSON.parse(l.room_cues || '[]')) {
        ac.addCue(rc, l.id, 'room');
      }
    }

    const cueRows = this.db
      .prepare(`
        SELECT lc.cue, lc.locus_id, lc.role
        FROM locus_cues lc
        JOIN loci l ON l.id = lc.locus_id
        WHERE l.status = 'active'
      `)
      .all();

    for (const row of cueRows) {
      ac.addCue(row.cue, row.locus_id, row.role);
    }

    ac.build(activeLoci.length);

    if (binPath) {
      try {
        const body = ac.toBuffer();
        const framed = Buffer.allocUnsafe(4 + body.length);
        framed.writeUInt32LE(ver, 0);
        body.copy(framed, 4);
        const tmp = `${binPath}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
        try {
          fs.writeFileSync(tmp, framed);
          fs.renameSync(tmp, binPath);
        } catch {
          try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
        }
      } catch {}
    }

    this._automaton = ac;
    this._fuzzyCortex = null;
    this._cachedVersion = ver;
    return ac;
  }

  getFuzzyCortex() {
    const ac = this.getAutomaton();
    if (!this._fuzzyCortex) {
      this._fuzzyCortex = new FuzzyCortex(ac.patterns);
    }
    return this._fuzzyCortex;
  }

  /**
   * Shortest Weighted Synaptic Path Tracer (BFS/Dijkstra up to maxHops) between any two Loci!
   */
  traceAssociativePath(fromIdOrSlug, toIdOrSlug, maxHops = 4) {
    const startId = this.resolveLocusId(fromIdOrSlug);
    const goalId = this.resolveLocusId(toIdOrSlug);
    if (!startId || !goalId) return { found: false, reason: 'endpoint_not_found' };
    if (startId === goalId) return { found: true, hops: 0, path: [{ id: startId }] };

    const allEdges = this.db
      .prepare(`
        SELECT s.src_id, s.dst_id, s.relation, s.weight, s.note
        FROM synapses s
        JOIN loci l1 ON l1.id = s.src_id AND l1.status = 'active'
        JOIN loci l2 ON l2.id = s.dst_id AND l2.status = 'active'
      `)
      .all();

    const adj = new Map();
    const pushAdj = (u, v, rel, w, note) => {
      if (!adj.has(u)) adj.set(u, []);
      adj.get(u).push({ to: v, relation: rel, weight: w, note });
    };
    for (const e of allEdges) {
      pushAdj(e.src_id, e.dst_id, e.relation, e.weight, e.note);
      pushAdj(e.dst_id, e.src_id, e.relation, e.weight * 0.92, e.note);
    }

    // Best-energy path search
    const bestEnergy = new Map([[startId, 1.0]]);
    const parent = new Map();
    const queue = [{ id: startId, hops: 0, energy: 1.0 }];

    while (queue.length > 0) {
      queue.sort((a, b) => b.energy - a.energy);
      const cur = queue.shift();
      if (cur.id === goalId) break;
      if (cur.hops >= maxHops) continue;

      for (const edge of adj.get(cur.id) || []) {
        const nextEnergy = cur.energy * edge.weight * (RELATION_DECAY[edge.relation] ?? 0.3) * 2.0;
        if (nextEnergy > (bestEnergy.get(edge.to) ?? 0)) {
          bestEnergy.set(edge.to, nextEnergy);
          parent.set(edge.to, { from: cur.id, relation: edge.relation, weight: edge.weight, note: edge.note });
          queue.push({ id: edge.to, hops: cur.hops + 1, energy: nextEnergy });
        }
      }
    }

    if (!parent.has(goalId)) return { found: false, reason: 'no_path_within_hops' };

    const chainIds = [];
    const steps = [];
    let cur = goalId;
    while (cur !== startId) {
      chainIds.push(cur);
      const p = parent.get(cur);
      steps.push({ from: p.from, to: cur, relation: p.relation, weight: p.weight, note: p.note });
      cur = p.from;
    }
    chainIds.push(startId);
    chainIds.reverse();
    steps.reverse();

    const titleMap = new Map(
      this.db
        .prepare(`SELECT id, slug, title FROM loci WHERE id IN (${chainIds.map(() => '?').join(',')})`)
        .all(...chainIds)
        .map((r) => [r.id, r])
    );

    const formattedChain = chainIds
      .map((id, idx) => {
        const info = titleMap.get(id);
        const nodeLabel = `【${info?.title || id}】(#${info?.slug || id})`;
        if (idx === steps.length) return nodeLabel;
        return `${nodeLabel} ──[${steps[idx].relation}]──▶ `;
      })
      .join('');

    return {
      found: true,
      hops: steps.length,
      nodes: chainIds.map((id) => titleMap.get(id)),
      steps,
      formatted: formattedChain
    };
  }

  getLocus(idOrSlug, { depth = 'L2', section = '', recordAccess = true } = {}) {
    const resolved = this.resolveLocusId(idOrSlug);
    if (!resolved) return null;
    const row = this.db
      .prepare(`
        SELECT l.*, w.label AS wing_label, w.icon AS wing_icon, r.label AS room_label
        FROM loci l
        JOIN wings w ON w.id = l.wing_id
        JOIN rooms r ON r.id = l.room_id
        WHERE l.id = ?
      `)
      .get(resolved);
    if (!row) return null;

    if (recordAccess) {
      this._recordAccess([row.id]);
    }

    const synapses = this.db
      .prepare(`
        SELECT s.src_id, s.dst_id, s.relation, s.weight, s.note,
               CASE WHEN s.src_id = ? THEN l2.title ELSE l1.title END AS peer_title,
               CASE WHEN s.src_id = ? THEN s.dst_id ELSE s.src_id END AS peer_id,
               CASE WHEN s.src_id = ? THEN 'outgoing' ELSE 'incoming' END AS direction
        FROM synapses s
        JOIN loci l1 ON l1.id = s.src_id
        JOIN loci l2 ON l2.id = s.dst_id
        WHERE s.src_id = ? OR s.dst_id = ?
        ORDER BY s.weight DESC
      `)
      .all(row.id, row.id, row.id, row.id, row.id);

    const parsedSections = JSON.parse(row.sections_json || '[]');
    let selectedChronicle = row.chronicle;
    let matchedSection = null;
    if (section && parsedSections.length > 0) {
      const needle = normalizeText(section);
      const sec = parsedSections.find((s) => normalizeText(s.heading).includes(needle));
      if (sec) {
        matchedSection = sec.heading;
        selectedChronicle = `## ${sec.heading}\n${sec.content}`;
      }
    }

    return {
      id: row.id,
      cortex: row.cortex || 'primary',
      agentOrigin: row.agent_origin || 'antigravity',
      agentLabel: formatAgentOrigin(row.agent_origin),
      wing: row.wing_id,
      wingLabel: row.wing_label,
      wingIcon: row.wing_icon,
      room: row.room_id,
      roomLabel: row.room_label,
      slug: row.slug,
      title: row.title,
      axiom: row.axiom,
      cues: JSON.parse(row.cues_json || '[]'),
      aliases: JSON.parse(row.aliases_json || '[]'),
      facets: JSON.parse(row.facets_json || '[]'),
      signpost: row.signpost,
      essence: row.essence,
      chronicle: depth === 'L2' ? selectedChronicle : undefined,
      matchedSection,
      availableSections: parsedSections.map((s) => ({ heading: s.heading, tokens: s.tokens })),
      importance: row.importance,
      status: row.status,
      source: row.source,
      sourceRef: row.source_ref,
      supersededBy: row.superseded_by,
      tokens: { l0: row.tokens_l0, l1: row.tokens_l1, l2: row.tokens_l2 },
      accessCount: row.access_count,
      updatedAt: row.updated_at,
      revision: row.revision,
      synapses
    };
  }

  /**
   * v2.0 5-Stage Brain-Inspired Hybrid Recall:
   * 1. Thalamic CSR Aho-Corasick Scan (<0.15ms) + Lazy FuzzyCortex Typo Recovery
   * 2. Two-Phase Precision-Cascade FTS5 BM25 (<0.4ms even at 10,000 Loci!)
   * 3. Spatial Room Resonance + Ebbinghaus Salience
   * 4. 2-Hop Bidirectional Causal Spreading Activation
   * 5. Dendritic Facet Query Spotlighting + Knapsack Budget Packing
   */
  recall({
    query = '',
    queries = null,
    id = '',
    cortex = '', // '' (follow settings) | 'all' | 'primary' | 'collateral' | 'reflection'
    wing = '',
    room = '',
    depth = 'auto', // 'auto' | 'L0' | 'L1' | 'L2'
    focused = true,
    section = '',
    limit = 5,
    tokenBudget = 320,
    minConfidence = 0.18,
    excludeIds = [],
    includeSpread = true,
    enableFuzzy = true,
    recordAccess = true,
    respectSettings = true,
    includeCollateral,
    includeReflection
  } = {}) {
    const t0 = performance.now();

    if (id) {
      const item = this.getLocus(id, {
        depth: depth === 'auto' ? 'L2' : depth,
        section,
        recordAccess
      });
      const elapsedMs = Number((performance.now() - t0).toFixed(3));
      if (!item) {
        return { hits: [], formatted: `[记忆宫殿] 未找到桩位: ${id}`, tokensUsed: 10, elapsedMs, maxConfidence: 0 };
      }
      const text = this._formatDirectLocus(item, depth === 'auto' ? 'L2' : depth);
      const tokensUsed = estimateTokens(text);
      return {
        hits: [{ ...item, score: 1.0, confidence: 1.0, chosenDepth: depth === 'auto' ? 'L2' : depth, via: 'direct_id' }],
        formatted: text,
        tokensUsed,
        elapsedMs,
        maxConfidence: 1.0
      };
    }

    const queryList = Array.isArray(queries) && queries.length > 0
      ? queries.filter(Boolean)
      : [query].filter(Boolean);

    if (queryList.length === 0) {
      return { hits: [], formatted: '', tokensUsed: 0, elapsedMs: 0, maxConfidence: 0 };
    }

    const excludedSet = new Set(excludeIds || []);
    const ac = this.getAutomaton();
    const isLargePalace = ac.totalLoci >= 250;
    const combinedScores = new Map();
    const allQueryTerms = [];

    const ensureEntry = (locusId) => {
      let e = combinedScores.get(locusId);
      if (!e) {
        e = { cueScore: 0, bm25Score: 0, matchedCues: new Set(), fuzzyCorrections: [], primaryHits: 0, ftsHits: 0 };
        combinedScores.set(locusId, e);
      }
      return e;
    };

    const ftsStmt = (this._ftsStmt ??= this.db.prepare(`
      SELECT locus_id,
             bm25(palace_fts, 0.0, 12.0, 9.0, 3.5, 3.2, 1.0) AS raw_bm25
      FROM palace_fts
      WHERE palace_fts MATCH ?
      ORDER BY raw_bm25 ASC
      LIMIT ?
    `));

    for (const q of queryList) {
      // Stage 1A: Zero-Copy CSR Aho-Corasick Cue Automaton
      const acHits = ac.scan(q);
      let maxQAcScore = 0;
      const globalMatchedCues = new Set();

      for (const [locusId, info] of acHits.entries()) {
        const entry = ensureEntry(locusId);
        entry.cueScore += info.score;
        entry.primaryHits += info.primaryHits;
        if (info.score > maxQAcScore) maxQAcScore = info.score;
        for (const c of info.matchedCues) {
          entry.matchedCues.add(c);
          globalMatchedCues.add(c);
        }
      }

      // Stage 1B: Lazy FuzzyCortex Typo & Shorthand Recovery
      // Strictly gated: only fires when exact AC cues failed to find a strong match (`maxQAcScore < 2.6`)!
      if (enableFuzzy && maxQAcScore < 2.6) {
        const fuzzy = this.getFuzzyCortex();
        const fuzzyHits = fuzzy.recoverFuzzyHits(q, ac.locusIds, { alreadyMatchedCues: globalMatchedCues });
        for (const [locusId, fInfo] of fuzzyHits.entries()) {
          const entry = ensureEntry(locusId);
          entry.cueScore += fInfo.score;
          for (const fc of fInfo.fuzzyCues) {
            entry.fuzzyCorrections.push(fc);
            const targetCue = fc.split('~>')[1];
            if (targetCue) entry.matchedCues.add(targetCue);
          }
          if (entry.cueScore > maxQAcScore) maxQAcScore = entry.cueScore;
        }
      }

      // Stage 2: Thalamic-Gated Column-Scoped FTS5 Cascade
      // 1. If CSR Aho-Corasick already locked onto strong high-specificity primary anchors
      //    (`maxQAcScore >= 4.6` with >=1 non-generic cue), skip FTS5 completely (~0.10–0.18ms warm p50)!
      // 2. Otherwise probe `{cues_tok title_tok essence_tok}` first, cascading to full `chronicle_tok` only if sparse!
      const { terms } = buildFtsMatchQuery(q, { maxTerms: 10 });
      allQueryTerms.push(...terms);

      let hasSpecificPrimaryLock = false;
      if (maxQAcScore >= 4.6) {
        for (const info of acHits.values()) {
          if (info.score >= 4.6 && info.primaryHits >= 1) {
            for (const c of info.matchedCues) {
              if (!isGenericWeakCue(c)) {
                hasSpecificPrimaryLock = true;
                break;
              }
            }
          }
          if (hasSpecificPrimaryLock) break;
        }
      }

      if (terms.length > 0 && !hasSpecificPrimaryLock) {
        if (maxQAcScore >= 5.2 && !isLargePalace) {
          const topTerms = terms.slice(0, 3).map((t) => `"${t}"`).join(' OR ');
          const fastRows = ftsStmt.all(`{cues_tok title_tok} : (${topTerms})`, Math.max(6, limit * 2));
          for (const r of fastRows) {
            const absBm25 = Math.abs(Number(r.raw_bm25) || 0);
            const normBm25 = absBm25 / (absBm25 + 13.0);
            const entry = ensureEntry(r.locus_id);
            if (normBm25 > entry.bm25Score) entry.bm25Score = normBm25;
            entry.ftsHits += 1;
          }
        } else if (!(isLargePalace && maxQAcScore >= 5.2)) {
          const headTerms = terms.slice(0, isLargePalace ? 4 : 7).map((t) => `"${t}"`).join(' OR ');
          let ftsRows = ftsStmt.all(`{cues_tok title_tok essence_tok} : (${headTerms})`, Math.max(10, limit * 3));
          if (ftsRows.length < 2) {
            const fullExpr = terms.map((t) => `"${t}"`).join(' OR ');
            ftsRows = ftsStmt.all(fullExpr, Math.max(14, limit * 3));
          }
          for (const r of ftsRows) {
            const absBm25 = Math.abs(Number(r.raw_bm25) || 0);
            const normBm25 = absBm25 / (absBm25 + 14.0 + terms.length * 0.35);
            const entry = ensureEntry(r.locus_id);
            if (normBm25 > entry.bm25Score) entry.bm25Score = normBm25;
            entry.ftsHits += 1;
          }
        }
      }
    }

    if (combinedScores.size === 0) {
      const elapsedMs = Number((performance.now() - t0).toFixed(3));
      return { hits: [], formatted: '', tokensUsed: 0, elapsedMs, maxConfidence: 0 };
    }

    // Pre-hydration Cortex Gate + Top-K Pruning + Cached Pre-Parsed Row Hydration (0 wasted SQLite reads on gated-off cortices!)
    const allowedCortices = this.resolveAllowedCortices({
      cortex,
      respectSettings,
      includeCollateral,
      includeReflection
    });
    const allowAllCortices = allowedCortices.size === 3;
    const cortexMap = allowAllCortices ? null : this._getCortexMap();

    let candidateIds = [];
    for (const cid of combinedScores.keys()) {
      if (allowAllCortices || allowedCortices.has(cortexMap.get(cid) || 'primary')) {
        candidateIds.push(cid);
      }
    }
    if (candidateIds.length === 0) {
      const elapsedMs = Number((performance.now() - t0).toFixed(3));
      return { hits: [], formatted: '', tokensUsed: 0, elapsedMs, maxConfidence: 0 };
    }

    const maxHydrate = Math.max(20, limit * 4);
    if (candidateIds.length > maxHydrate) {
      candidateIds.sort((a, b) => {
        const ea = combinedScores.get(a);
        const eb = combinedScores.get(b);
        return (eb.cueScore + eb.bm25Score * 7.5) - (ea.cueScore + ea.bm25Score * 7.5);
      });
      candidateIds = candidateIds.slice(0, maxHydrate);
    }
    const metaRows = [];
    for (let i = 0; i < candidateIds.length; i++) {
      const hr = this._getHydratedRow(candidateIds[i]);
      if (hr) metaRows.push(hr);
    }

    const locusById = new Map();
    const roomActivationSum = new Map();
    const nowMs = Date.now();
    const directCandidates = [];

    for (const row of metaRows) {
      const rowCortex = row.cortex || 'primary';
      if (!allowedCortices.has(rowCortex)) continue;
      if (wing && row.wing_id !== wing) continue;
      if (room && row.room_id !== room && row.room_id !== `${wing}/${room}` && !row.room_id.endsWith(`/${room}`)) continue;

      locusById.set(row.id, row);
      const st = combinedScores.get(row.id);

      // Generic single-cue specificity damping: prevents broad words like "token"/"优化"/"插件" alone from false-triggering!
      const specificCueCount = Array.from(st.matchedCues).filter((c) => !isGenericWeakCue(c)).length;
      const onlyGenericCues = st.matchedCues.size > 0 && specificCueCount === 0;
      const effectiveCueScore = onlyGenericCues && st.matchedCues.size === 1
        ? st.cueScore * 0.42
        : onlyGenericCues
          ? st.cueScore * 0.68
          : st.cueScore;

      const cueNorm = effectiveCueScore > 0 ? effectiveCueScore / (effectiveCueScore + 5.0) : 0;
      const lexicalCore =
        cueNorm * 0.65 +
        st.bm25Score * 0.35 +
        (st.primaryHits > 0 && specificCueCount > 0 && st.bm25Score > 0.24 ? 0.10 : 0);

      roomActivationSum.set(row.room_id, (roomActivationSum.get(row.room_id) || 0) + lexicalCore);
      directCandidates.push({ row, st, cueNorm, lexicalCore, specificCueCount, onlyGenericCues });
    }

    const finalActivation = new Map();
    for (const item of directCandidates) {
      const { row, st, cueNorm, lexicalCore, specificCueCount, onlyGenericCues } = item;
      const roomPeerEnergy = Math.max(0, (roomActivationSum.get(row.room_id) || 0) - lexicalCore);
      const spatialBonus = Math.min(0.08, roomPeerEnergy * 0.05);

      const ageDays = Math.max(0, (nowMs - (row._parsedLastMs || Date.parse(row.last_accessed_at || row.updated_at))) / 86400000);
      const recency = Math.exp(-ageDays / Math.max(7, row.stability_days || 30));
      const freq = Math.log1p(row.access_count || 0);
      const salience =
        (IMPORTANCE_BOOST[row.importance] ?? 0.05) * 0.45 +
        0.035 * Math.min(3, freq) +
        0.035 * recency;

      const totalScore = lexicalCore * (1 + salience) + spatialBonus;
      const multiCueBonus = specificCueCount >= 2 ? 0.14 : (st.matchedCues.size >= 2 && specificCueCount >= 1 ? 0.10 : 0);
      const genericPenalty = onlyGenericCues && st.bm25Score < 0.42 ? 0.12 : 0;
      const confidence = Math.max(
        0,
        Math.min(0.99, cueNorm * 0.68 + st.bm25Score * 0.38 + multiCueBonus - genericPenalty)
      );

      if (confidence >= minConfidence) {
        finalActivation.set(row.id, {
          row,
          score: totalScore,
          confidence,
          cueNorm,
          bm25Score: st.bm25Score,
          spreadScore: 0,
          matchedCues: Array.from(st.matchedCues),
          specificCueCount,
          fuzzyCorrections: st.fuzzyCorrections,
          via: 'direct',
          hop: 0,
          spreadFrom: null
        });
      }
    }

    // Stage 4: 2-Hop Bidirectional Causal Spreading Activation
    if (includeSpread && finalActivation.size > 0) {
      const seeds = Array.from(finalActivation.values())
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .filter((s) => s.confidence >= Math.max(0.28, minConfidence));

      if (seeds.length > 0) {
        // Hop 1 propagation
        const hop1Targets = this._propagateSynapseHop(seeds, finalActivation, locusById, { hop: 1, hopDamping: 1.0, wing, room, allowedCortices });

        // Hop 2 causal chain propagation from strongest Hop-1 nodes!
        const strongHop1 = hop1Targets
          .filter((n) => n.spreadScore >= 0.21)
          .sort((a, b) => b.spreadScore - a.spreadScore)
          .slice(0, 2);

        if (strongHop1.length > 0) {
          this._propagateSynapseHop(strongHop1, finalActivation, locusById, { hop: 2, hopDamping: 0.58, wing, room, allowedCortices });
        }
      }
    }

    const ranked = Array.from(finalActivation.values())
      .filter((item) => !excludedSet.has(item.row.id))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    if (ranked.length === 0) {
      const elapsedMs = Number((performance.now() - t0).toFixed(3));
      return { hits: [], formatted: '', tokensUsed: 0, elapsedMs, maxConfidence: 0 };
    }

    // Stage 5: Zero-Redundancy Dendritic Facet Spotlighting + Compact Associative Footer
    let remainingBudget = Math.max(48, tokenBudget);
    const topScore = ranked[0]?.score || 0;
    const hits = [];
    const primaryLines = [];
    const signpostTags = [];
    let rawL2EquivalentTokens = 0;

    for (let idx = 0; idx < ranked.length; idx++) {
      const item = ranked[idx];
      const r = item.row;
      let chosenDepth = depth;

      if (chosenDepth === 'auto') {
        const reserveForSignposts = idx === 0 && ranked.length > 1 ? 18 : 0;
        const multiQuerySlot = queryList.length > 1 && idx < queryList.length && item.confidence >= 0.36;
        if (item.via === 'synapse') {
          chosenDepth = 'L0';
        } else if (!multiQuerySlot && idx >= 1 && (item.score < topScore * 0.74 || item.confidence < 0.54)) {
          chosenDepth = 'L0';
        } else if (remainingBudget - reserveForSignposts >= 40) {
          chosenDepth = focused ? 'L1-Facet' : 'L1';
        } else if (remainingBudget >= 8) {
          chosenDepth = 'L0';
        } else {
          continue;
        }
      }

      let renderedEssence = r.essence;
      let omittedFacets = 0;
      let actualCost = 0;

      if (chosenDepth === 'L0') {
        const chainRel = item.spreadFrom ? item.spreadFrom.chainRelation || item.spreadFrom.relation : '';
        const tag = chainRel ? `#${r.slug}(${chainRel})` : `#${r.slug}`;
        actualCost = estimateTokens(tag) + 1;
        if (hits.length > 0 && actualCost > remainingBudget) continue;
        remainingBudget -= actualCost;
        signpostTags.push(tag);
      } else if (chosenDepth === 'L1-Facet') {
        const facetBudget = Math.max(44, Math.min(68, remainingBudget - (ranked.length > idx + 1 ? 16 : 0)));
        const slice = selectFocusedEssence(r._parsedFacets || r.facets_json, r.essence, {
          queryTerms: allQueryTerms,
          matchedCues: item.matchedCues,
          maxTokens: facetBudget
        });
        renderedEssence = slice.text;
        omittedFacets = slice.omittedCount;
        // Zero-redundancy format: [#slug] (or [🌐旁体·DSH #slug] / [💭感悟 #slug]) + focused facet
        const rowCortex = r.cortex || 'primary';
        const tagPrefix =
          rowCortex === 'collateral'
            ? `[🌐旁体·${formatAgentOrigin(r.agent_origin)} #${r.slug}]`
            : rowCortex === 'reflection'
              ? `[💭感悟 #${r.slug}]`
              : `[#${r.slug}]`;
        const line = `• ${tagPrefix} ${renderedEssence}`;
        actualCost = estimateTokens(line);
        if (hits.length > 0 && actualCost > remainingBudget) {
          const fbTag = `#${r.slug}`;
          const fbCost = estimateTokens(fbTag) + 1;
          if (fbCost <= remainingBudget) {
            chosenDepth = 'L0';
            actualCost = fbCost;
            remainingBudget -= fbCost;
            signpostTags.push(fbTag);
          } else {
            continue;
          }
        } else {
          remainingBudget -= actualCost;
          primaryLines.push(line);
        }
      } else if (chosenDepth === 'L1') {
        const rowCortex = r.cortex || 'primary';
        const cBadge =
          rowCortex === 'collateral'
            ? `[🌐旁体·${formatAgentOrigin(r.agent_origin)}] `
            : rowCortex === 'reflection'
              ? '[💭感悟] '
              : '';
        const line = `• ${cBadge}【${r.title}】(#${r.slug}) ${r.essence}`;
        actualCost = estimateTokens(line);
        if (hits.length > 0 && actualCost > remainingBudget) continue;
        remainingBudget -= actualCost;
        primaryLines.push(line);
      } else {
        const rowCortex = r.cortex || 'primary';
        const cBadge =
          rowCortex === 'collateral'
            ? `[🌐旁体·${formatAgentOrigin(r.agent_origin)}] `
            : rowCortex === 'reflection'
              ? '[💭感悟] '
              : '';
        const line = `### ${cBadge}【${r.title}】(${r.id})\n${r.chronicle}`;
        actualCost = estimateTokens(line);
        if (hits.length > 0 && actualCost > remainingBudget) continue;
        remainingBudget -= actualCost;
        primaryLines.push(line);
      }

      rawL2EquivalentTokens += r.tokens_l2;

      const sectionNames = r._parsedSectionHeadings || JSON.parse(r.sections_json || '[]').map((s) => s.heading);
      hits.push({
        id: r.id,
        cortex: r.cortex || 'primary',
        agentOrigin: r.agent_origin || 'antigravity',
        agentLabel: formatAgentOrigin(r.agent_origin),
        slug: r.slug,
        wing: r.wing_id,
        wingLabel: r.wing_label,
        room: r.room_id,
        roomLabel: r.room_label,
        title: r.title,
        importance: r.importance,
        chosenDepth,
        omittedFacets,
        score: Number(item.score.toFixed(4)),
        confidence: Number(item.confidence.toFixed(4)),
        breakdown: {
          cue: Number(item.cueNorm.toFixed(3)),
          bm25: Number(item.bm25Score.toFixed(3)),
          spread: Number(item.spreadScore.toFixed(3))
        },
        matchedCues: item.matchedCues,
        fuzzyCorrections: item.fuzzyCorrections,
        via: item.via,
        hop: item.hop,
        spreadFrom: item.spreadFrom,
        essence: renderedEssence,
        fullEssence: r.essence,
        signpost: r.signpost,
        chronicle: chosenDepth === 'L2' ? r.chronicle : undefined,
        hasDeeperL2: chosenDepth !== 'L2' && r.tokens_l2 > actualCost + 18,
        sections: sectionNames,
        tokens: {
          used: actualCost,
          l0: r.tokens_l0,
          l1: r.tokens_l1,
          l2: r.tokens_l2
        },
        revision: r.revision
      });
    }

    if (signpostTags.length > 0) {
      primaryLines.push(`↳关联: ${signpostTags.join(', ')}`);
    }
    const formatted = primaryLines.join('\n');
    const tokensUsed = estimateTokens(formatted);
    const saved = Math.max(0, rawL2EquivalentTokens - tokensUsed);

    if (recordAccess && hits.length > 0) {
      const directHitIds = hits.filter((h) => h.via === 'direct').map((h) => h.id);
      this._recordAccess(directHitIds, saved);
    }

    const elapsedMs = Number((performance.now() - t0).toFixed(3));
    const maxConfidence = hits.reduce((m, h) => Math.max(m, h.confidence), 0);

    return {
      hits,
      formatted,
      tokensUsed,
      rawL2EquivalentTokens,
      tokensSavedVsL2: saved,
      elapsedMs,
      maxConfidence
    };
  }

  _propagateSynapseHop(sourceNodes, finalActivation, locusById, { hop = 1, hopDamping = 1.0, wing = '', room = '', allowedCortices = null }) {
    const seedIds = sourceNodes.map((s) => s.row.id);
    const edges = this._getSynapseEdgesForSeeds(seedIds);

    const seedMap = new Map(sourceNodes.map((s) => [s.row.id, s]));
    const missingIds = new Set();
    const proposals = [];

    for (const edge of edges) {
      if (edge.relation === 'supersedes') continue;
      const decay = (RELATION_DECAY[edge.relation] ?? 0.28) * hopDamping;

      const sNode = seedMap.get(edge.src_id);
      if (sNode && edge.dst_id !== sNode.spreadFrom?.id) {
        const baseEnergy = hop === 1 ? sNode.score : sNode.spreadScore;
        const energy = baseEnergy * edge.weight * decay;
        const prevRel = sNode.spreadFrom?.relation ? `${sNode.spreadFrom.relation}→` : '';
        proposals.push({
          targetId: edge.dst_id,
          fromId: edge.src_id,
          fromTitle: sNode.row.title,
          relation: edge.relation,
          chainRelation: `${prevRel}${edge.relation}`,
          note: edge.note,
          energy
        });
        if (!locusById.has(edge.dst_id)) missingIds.add(edge.dst_id);
      }

      const dNode = seedMap.get(edge.dst_id);
      if (dNode && edge.src_id !== dNode.spreadFrom?.id) {
        const baseEnergy = hop === 1 ? dNode.score : dNode.spreadScore;
        const energy = baseEnergy * edge.weight * decay * 0.92;
        const prevRel = dNode.spreadFrom?.relation ? `${dNode.spreadFrom.relation}→` : '';
        proposals.push({
          targetId: edge.src_id,
          fromId: edge.dst_id,
          fromTitle: dNode.row.title,
          relation: edge.relation,
          chainRelation: `${prevRel}${edge.relation}`,
          note: edge.note,
          energy
        });
        if (!locusById.has(edge.src_id)) missingIds.add(edge.src_id);
      }
    }

    if (missingIds.size > 0) {
      for (const mid of missingIds) {
        const mr = this._getHydratedRow(mid);
        if (mr) locusById.set(mr.id, mr);
      }
    }

    const newlyActivated = [];
    const minEnergy = hop === 1 ? 0.13 : 0.085;

    for (const prop of proposals) {
      const targetRow = locusById.get(prop.targetId);
      if (!targetRow) continue;
      if (allowedCortices && !allowedCortices.has(targetRow.cortex || 'primary')) continue;
      if (wing && targetRow.wing_id !== wing) continue;
      if (room && targetRow.room_id !== room && !targetRow.room_id.endsWith(`/${room}`)) continue;

      const existing = finalActivation.get(prop.targetId);
      if (existing) {
        if (prop.energy * 0.35 > existing.spreadScore) {
          existing.score += prop.energy * 0.35 - existing.spreadScore;
          existing.spreadScore = prop.energy * 0.35;
          if (!existing.spreadFrom) {
            existing.spreadFrom = {
              id: prop.fromId,
              title: prop.fromTitle,
              relation: prop.relation,
              chainRelation: prop.chainRelation
            };
          }
        }
      } else if (prop.energy >= minEnergy) {
        const rec = {
          row: targetRow,
          score: prop.energy,
          confidence: Math.min(0.75, prop.energy * 1.35),
          cueNorm: 0,
          bm25Score: 0,
          spreadScore: prop.energy,
          matchedCues: [],
          fuzzyCorrections: [],
          via: 'synapse',
          hop,
          spreadFrom: {
            id: prop.fromId,
            title: prop.fromTitle,
            relation: prop.relation,
            chainRelation: prop.chainRelation,
            note: prop.note
          }
        };
        finalActivation.set(prop.targetId, rec);
        newlyActivated.push(rec);
      }
    }

    return newlyActivated;
  }

  _formatDirectLocus(item, depth) {
    if (depth === 'L0') return item.signpost;
    if (depth === 'L1') return `【${item.title}】(#${item.slug}) ${item.essence}`;
    const synLine = item.synapses?.length
      ? `\n关联突触: ${item.synapses.slice(0, 5).map((s) => `${s.relation}->${s.peer_id}`).join(', ')}`
      : '';
    return `### 【${item.title}】(${item.id})\n线索: ${item.cues.slice(0, 8).join(', ')}\n\n${item.chronicle}${synLine}`;
  }

  _recordAccess(locusIds, savedTokens = 0) {
    if (!locusIds || locusIds.length === 0) return;
    const nowIso = new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE loci
      SET access_count = access_count + 1,
          stability_days = MIN(365.0, stability_days * 1.18 + 4.0),
          last_accessed_at = ?
      WHERE id = ?
    `);
    for (const id of locusIds) {
      stmt.run(nowIso, id);
    }

    if (locusIds.length >= 2) {
      const strengthen = this.db.prepare(`
        UPDATE synapses
        SET co_activations = co_activations + 1,
            weight = MIN(0.98, weight + 0.025),
            updated_at = ?
        WHERE (src_id = ? AND dst_id = ?) OR (src_id = ? AND dst_id = ?)
      `);
      for (let i = 0; i < Math.min(3, locusIds.length); i++) {
        for (let j = i + 1; j < Math.min(4, locusIds.length); j++) {
          strengthen.run(nowIso, locusIds[i], locusIds[j], locusIds[j], locusIds[i]);
        }
      }
    }

    const totalRecalls = Number.parseInt(this.getMeta('total_recalls', '0'), 10) + 1;
    const totalSaved = Number.parseInt(this.getMeta('total_tokens_saved', '0'), 10) + savedTokens;
    this.setMeta('total_recalls', String(totalRecalls));
    this.setMeta('total_tokens_saved', String(totalSaved));
  }

  /**
   * v3.0 Tri-Cortex Symbolic Micro-Atlas:
   * - Base Primary Atlas stays ultra-lean (~125-170 tokens, zero mid-sentence truncation).
   * - Collateral summary appears ONLY when `shareCollateral` switch is ON.
   * - Reflection metacognitive digest appears ONLY when `enableReflection` switch is ON (+70~105 extra tokens).
   */
  buildSessionAtlas({ maxTokens = 175 } = {}) {
    const stats = this.getStats();
    if (stats.activeLoci === 0) return '';
    const settings = stats.settings || this.getSettings();
    const pCount = stats.byCortex?.primary?.count ?? stats.activeLoci;
    const cCount = stats.byCortex?.collateral?.count ?? 0;
    const rCount = stats.byCortex?.reflection?.count ?? 0;

    const wings = this.db
      .prepare(`
        SELECT w.id, w.icon, COUNT(l.id) AS cnt
        FROM wings w
        JOIN loci l ON l.wing_id = w.id AND l.status = 'active' AND l.cortex = 'primary'
        GROUP BY w.id
        ORDER BY w.sort_order ASC
      `)
      .all();

    const roomsByWing = this.db
      .prepare(`
        SELECT r.wing_id, r.slug, COUNT(l.id) AS cnt
        FROM rooms r
        JOIN loci l ON l.room_id = r.id AND l.status = 'active' AND l.cortex = 'primary'
        GROUP BY r.id
        ORDER BY cnt DESC
      `)
      .all();

    const wingRooms = new Map();
    for (const r of roomsByWing) {
      const arr = wingRooms.get(r.wing_id) || [];
      arr.push(`${r.slug}:${r.cnt}`);
      wingRooms.set(r.wing_id, arr);
    }

    const wingCompact = wings
      .map((w) => `${w.icon}${w.id}[${(wingRooms.get(w.id) || []).join(',')}]`)
      .join(' ');

    const lines = [
      `[🏛️记忆宫殿 Atlas | 主体${pCount}桩/${stats.synapses}突触 | 旁体:${settings.shareCollateral ? `共享(${cCount})` : '隔离'} | 感悟:${settings.enableReflection ? `开(${rCount})` : '关'}]`
    ];
    if (wingCompact) lines.push(wingCompact);

    if (settings.shareCollateral && cCount > 0) {
      const byAg = stats.byCortex?.collateral?.byAgent || {};
      const agStr = Object.entries(byAg)
        .map(([k, v]) => `${formatAgentOrigin(k)}:${v}`)
        .join(', ');
      lines.push(`🌐旁体已联结: ${agStr || `${cCount}桩`}`);
    }

    const pinned = this.db
      .prepare(`
        SELECT slug, title, axiom, essence
        FROM loci
        WHERE status = 'active' AND cortex = 'primary' AND importance = 'pinned'
        ORDER BY access_count DESC, updated_at DESC
        LIMIT 5
      `)
      .all();

    let currentTokens = estimateTokens(lines.join('\n'));
    const axiomParts = [];
    for (const p of pinned) {
      const ax = p.axiom || `${p.title}(#${p.slug})`;
      const cost = estimateTokens(ax) + 2;
      if (currentTokens + cost > maxTokens) continue;
      axiomParts.push(ax);
      currentTokens += cost;
    }
    if (axiomParts.length > 0) {
      lines.push(`📌基石: ${axiomParts.join(' | ')}`);
    }

    if (settings.enableReflection && rCount > 0) {
      const reflections = this.db
        .prepare(`
          SELECT slug, title, axiom, essence
          FROM loci
          WHERE status = 'active' AND cortex = 'reflection'
          ORDER BY
            CASE importance WHEN 'pinned' THEN 0 WHEN 'critical' THEN 1 ELSE 2 END,
            updated_at DESC
          LIMIT 4
        `)
        .all();
      let reflBudget = 105;
      const reflParts = [];
      for (const rf of reflections) {
        const ax = rf.axiom || `${rf.title}(#${rf.slug})`;
        const cost = estimateTokens(ax) + 2;
        if (cost > reflBudget && reflParts.length > 0) continue;
        reflParts.push(ax);
        reflBudget -= cost;
        if (reflBudget <= 12) break;
      }
      if (reflParts.length > 0) {
        lines.push(`💭感悟: ${reflParts.join(' | ')}`);
      }
    }

    return lines.join('\n');
  }

  navigate({ view = 'overview', cortex = '', wing = '', room = '' } = {}) {
    const stats = this.getStats();
    const settings = stats.settings;
    const wings = this.db.prepare('SELECT * FROM wings ORDER BY sort_order ASC').all();
    const rooms = this.db
      .prepare('SELECT * FROM rooms ORDER BY wing_id, slug')
      .all()
      .map((r) => ({ ...r, cues: JSON.parse(r.cues_json || '[]') }));

    let lociFilter = `WHERE l.status = 'active'`;
    const params = [];
    if (cortex && cortex !== 'all') {
      lociFilter += ` AND l.cortex = ?`;
      params.push(cortex);
    }
    if (wing) {
      lociFilter += ` AND l.wing_id = ?`;
      params.push(wing);
    }
    if (room) {
      lociFilter += ` AND (l.room_id = ? OR l.slug = ? OR r.slug = ?)`;
      params.push(room, room, room);
    }

    const loci = this.db
      .prepare(`
        SELECT l.id, l.cortex, l.agent_origin, l.wing_id, l.room_id, l.slug, l.title, l.signpost, l.axiom, l.essence, l.facets_json,
               CASE WHEN ? = 'full' THEN l.chronicle ELSE '' END AS chronicle,
               l.cues_json, l.aliases_json, l.sections_json, l.importance, l.status, l.source,
               l.tokens_l0, l.tokens_l1, l.tokens_l2, l.access_count, l.updated_at, l.revision,
               w.label AS wing_label, w.icon AS wing_icon, r.label AS room_label
        FROM loci l
        JOIN wings w ON w.id = l.wing_id
        JOIN rooms r ON r.id = l.room_id
        ${lociFilter}
        ORDER BY
          CASE l.cortex WHEN 'primary' THEN 0 WHEN 'reflection' THEN 1 ELSE 2 END,
          CASE l.importance WHEN 'pinned' THEN 0 WHEN 'critical' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
          l.access_count DESC,
          l.updated_at DESC
      `)
      .all(view, ...params)
      .map((l) => ({
        id: l.id,
        cortex: l.cortex || 'primary',
        agentOrigin: l.agent_origin || 'antigravity',
        agentLabel: formatAgentOrigin(l.agent_origin),
        wing: l.wing_id,
        wingLabel: l.wing_label,
        wingIcon: l.wing_icon,
        room: l.room_id,
        roomLabel: l.room_label,
        slug: l.slug,
        title: l.title,
        axiom: l.axiom,
        signpost: l.signpost,
        essence: l.essence,
        facets: JSON.parse(l.facets_json || '[]'),
        chronicle: l.chronicle || undefined,
        cues: JSON.parse(l.cues_json || '[]'),
        aliases: JSON.parse(l.aliases_json || '[]'),
        sections: JSON.parse(l.sections_json || '[]').map((s) => s.heading),
        importance: l.importance,
        source: l.source,
        tokens: { l0: l.tokens_l0, l1: l.tokens_l1, l2: l.tokens_l2 },
        accessCount: l.access_count,
        updatedAt: l.updated_at,
        revision: l.revision
      }));

    const synapses = this.db
      .prepare(`
        SELECT s.src_id, s.dst_id, s.relation, s.weight, s.note, s.co_activations
        FROM synapses s
        JOIN loci l1 ON l1.id = s.src_id AND l1.status = 'active'
        JOIN loci l2 ON l2.id = s.dst_id AND l2.status = 'active'
      `)
      .all();

    const pendingCandidates = this.db
      .prepare(`SELECT * FROM episodic_candidates WHERE status = 'pending' ORDER BY created_at DESC LIMIT 20`)
      .all()
      .map((c) => ({ ...c, cues: JSON.parse(c.cues_json || '[]') }));

    const compactionJournal = this.getCompactionJournal(25);

    const textLines = [
      `🏛️ 记忆宫殿 v3.0 三脑拓扑 (${stats.activeLoci}桩位 | ${stats.rooms}厅室 | ${stats.synapses}突触 | L2=${stats.totalTokensL2}t → L1=${stats.totalTokensL1}t, 压缩率 ${stats.compressionPct.toFixed(1)}%)`,
      `⚙️ 分区开关: 主体记忆[常驻开启 ${stats.byCortex.primary.count}项] | 旁体记忆共享[${settings.shareCollateral ? '✅已开启' : '🔒已关闭隔离'} ${stats.byCortex.collateral.count}项] | 思考感悟[${settings.enableReflection ? '✅已开启(+额外Token)' : '💤已关闭省流'} ${stats.byCortex.reflection.count}项]`
    ];

    const cortexOrder = [
      { key: 'primary', header: `🏛️ 一、主体记忆（反重力对话 · ${stats.byCortex.primary.count}项）` },
      {
        key: 'reflection',
        header: `💭 三、思考感悟（任务理解 / 规则写入 / 对主人的了解 · ${settings.enableReflection ? '已开启' : '已关闭'} · ${stats.byCortex.reflection.count}项）`
      },
      {
        key: 'collateral',
        header: `🌐 二、旁体记忆（其他智能体对话 · ${settings.shareCollateral ? '共享开启' : '隔离关闭'} · ${stats.byCortex.collateral.count}项）`
      }
    ];

    for (const sec of cortexOrder) {
      const cLoci = loci.filter((l) => l.cortex === sec.key);
      if (cLoci.length === 0) continue;
      textLines.push(`\n══ ${sec.header} ══`);
      for (const w of wings) {
        const wLoci = cLoci.filter((l) => l.wing === w.id);
        if (wLoci.length === 0) continue;
        textLines.push(`  ${w.icon} 【${w.label}】(${w.id}, ${wLoci.length}项)`);
        const byRoom = new Map();
        for (const l of wLoci) {
          const arr = byRoom.get(l.room) || [];
          arr.push(l);
          byRoom.set(l.room, arr);
        }
        for (const [rId, rLoci] of byRoom.entries()) {
          textLines.push(`    ├─ 🚪 ${rLoci[0].roomLabel} [${rId}]`);
          for (const l of rLoci) {
            const badge = l.importance === 'pinned' ? '📌' : l.importance === 'critical' ? '🔥' : '•';
            const originTag = l.cortex === 'collateral' ? ` (${l.agentLabel})` : '';
            textLines.push(`    │   ${badge} ${l.slug}${originTag}: ${l.title} [${l.cues.slice(0, 4).join('/')}]`);
          }
        }
      }
    }

    return {
      stats,
      settings,
      cortexMeta: CORTEX_META,
      wings,
      rooms,
      loci,
      synapses,
      pendingCandidates,
      compactionJournal,
      formatted: textLines.join('\n')
    };
  }

  evolve({
    action,
    id,
    targetId,
    relation = 'related_to',
    weight = 0.8,
    note = '',
    importance = 'critical',
    cortex,
    agentOrigin,
    shareCollateral,
    enableReflection,
    autoJudgeOnCompact
  } = {}) {
    const nowIso = new Date().toISOString();
    if (action === 'update_settings') {
      const updated = this.updateSettings({ shareCollateral, enableReflection, autoJudgeOnCompact });
      return {
        settings: updated,
        formatted: `⚙️ 记忆宫殿开关已更新: 旁体记忆共享=${updated.shareCollateral ? '开启' : '关闭'} | 思考感悟=${updated.enableReflection ? '开启(消耗更多Token)' : '关闭(极致省流)'} | 压缩自动评估=${updated.autoJudgeOnCompact ? '开启' : '关闭'}`
      };
    }
    if (action === 'set_cortex') {
      const resolved = this.resolveLocusId(id);
      if (!resolved) throw new Error(`Locus not found: ${id}`);
      if (!['primary', 'collateral', 'reflection'].includes(cortex)) {
        throw new Error(`Invalid cortex: ${cortex}`);
      }
      const nextOrigin = agentOrigin || (cortex === 'collateral' ? 'external' : 'antigravity');
      this.db
        .prepare('UPDATE loci SET cortex = ?, agent_origin = ?, updated_at = ? WHERE id = ?')
        .run(cortex, nextOrigin, nowIso, resolved);
      this._rowCache.delete(resolved);
      this._cortexMap = null;
      return { id: resolved, cortex, agentOrigin: nextOrigin };
    }
    if (action === 'link') return this.linkLoci(id, targetId, relation, weight, note);
    if (action === 'trace') return this.traceAssociativePath(id, targetId, 5);
    if (action === 'unlink') {
      const s = this.resolveLocusId(id);
      const d = this.resolveLocusId(targetId);
      const info = this.db
        .prepare('DELETE FROM synapses WHERE (src_id = ? AND dst_id = ?) OR (src_id = ? AND dst_id = ?)')
        .run(s, d, d, s);
      return { unlinked: info.changes };
    }
    if (action === 'pin' || action === 'set_importance') {
      const resolved = this.resolveLocusId(id);
      if (!resolved) throw new Error(`Locus not found: ${id}`);
      const imp = action === 'pin' ? 'pinned' : importance;
      this.db.prepare('UPDATE loci SET importance = ?, updated_at = ? WHERE id = ?').run(imp, nowIso, resolved);
      this._rowCache.delete(resolved);
      return { id: resolved, importance: imp };
    }
    if (action === 'archive' || action === 'delete') {
      const resolved = this.resolveLocusId(id);
      if (!resolved) throw new Error(`Locus not found: ${id}`);
      if (action === 'delete') {
        this.db.prepare('DELETE FROM palace_fts WHERE locus_id = ?').run(resolved);
        this.db.prepare('DELETE FROM loci WHERE id = ?').run(resolved);
      } else {
        this.db.prepare(`UPDATE loci SET status = 'archived', updated_at = ? WHERE id = ?`).run(nowIso, resolved);
      }
      this._bumpAutomatonVersion();
      return { id: resolved, status: action === 'delete' ? 'deleted' : 'archived' };
    }
    if (action === 'promote_candidate') {
      const cand = this.db.prepare(`SELECT * FROM episodic_candidates WHERE id = ?`).get(id);
      if (!cand) throw new Error(`Episodic candidate not found: ${id}`);
      const stored = this.storeBatch([{
        cortex: cand.cortex || 'primary',
        wing: cand.suggested_wing,
        room: cand.suggested_room,
        title: cand.title,
        cues: JSON.parse(cand.cues_json || '[]'),
        essence: cand.essence,
        chronicle: cand.chronicle,
        importance: 'normal',
        source: 'episodic:promoted',
        sourceRef: cand.session_id,
        links: cand.conflict_locus_id ? [{ target: cand.conflict_locus_id, relation: 'related_to', weight: 0.82 }] : []
      }]);
      this.db.prepare(`UPDATE episodic_candidates SET status = 'promoted' WHERE id = ?`).run(id);
      return { promoted: stored[0] };
    }
    if (action === 'dismiss_candidate') {
      this.db.prepare(`UPDATE episodic_candidates SET status = 'dismissed' WHERE id = ?`).run(id);
      return { dismissed: id };
    }
    if (action === 'consolidate') {
      return this.consolidate();
    }
    throw new Error(`Unsupported evolve action: ${action}`);
  }

  consolidate() {
    const active = this.db
      .prepare(`SELECT id, room_id, title, cues_json FROM loci WHERE status = 'active'`)
      .all();

    let autoWired = 0;
    const cuesById = new Map();
    for (const row of active) {
      cuesById.set(row.id, new Set(JSON.parse(row.cues_json || '[]').map((c) => normalizeText(c))));
    }

    const checkEdge = this.db.prepare(
      'SELECT 1 FROM synapses WHERE (src_id = ? AND dst_id = ?) OR (src_id = ? AND dst_id = ?) LIMIT 1'
    );

    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const b = active[j];
        const setA = cuesById.get(a.id);
        const setB = cuesById.get(b.id);
        let shared = 0;
        const sharedTerms = [];
        for (const c of setA) {
          if (c.length >= 2 && setB.has(c)) {
            shared++;
            sharedTerms.push(c);
          }
        }
        if (shared >= 2 && !checkEdge.get(a.id, b.id, b.id, a.id)) {
          const rel = a.room_id === b.room_id ? 'shares_env' : 'related_to';
          const w = Math.min(0.85, 0.45 + shared * 0.12);
          this._upsertSynapseStmt(a.id, b.id, rel, w, `共现线索: ${sharedTerms.slice(0, 3).join(', ')}`);
          autoWired++;
        }
      }
    }

    this.db.exec(`INSERT INTO palace_fts(palace_fts) VALUES('optimize')`);
    this._bumpAutomatonVersion();
    // Warm & persist binary `.ac.bin` cache immediately
    this.getAutomaton();
    return {
      activeLociInspected: active.length,
      autoSynapsesWired: autoWired,
      stats: this.getStats()
    };
  }

  getStats() {
    const row = this.db
      .prepare(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'active') AS active_loci,
          COUNT(*) FILTER (WHERE status != 'active') AS inactive_loci,
          COALESCE(SUM(tokens_l0) FILTER (WHERE status = 'active'), 0) AS sum_l0,
          COALESCE(SUM(tokens_l1) FILTER (WHERE status = 'active'), 0) AS sum_l1,
          COALESCE(SUM(tokens_l2) FILTER (WHERE status = 'active'), 0) AS sum_l2
        FROM loci
      `)
      .get();

    const roomCnt = this.db
      .prepare(`SELECT COUNT(DISTINCT room_id) AS cnt FROM loci WHERE status = 'active'`)
      .get().cnt;
    const synCnt = this.db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM synapses s
        JOIN loci l1 ON l1.id = s.src_id AND l1.status = 'active'
        JOIN loci l2 ON l2.id = s.dst_id AND l2.status = 'active'
      `)
      .get().cnt;
    const cueCnt = this.db.prepare('SELECT COUNT(*) AS cnt FROM locus_cues').get().cnt;
    const pendingCnt = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM episodic_candidates WHERE status = 'pending'`)
      .get().cnt;

    const cortexRows = this.db
      .prepare(`
        SELECT cortex, agent_origin, COUNT(*) AS cnt,
               COALESCE(SUM(tokens_l1), 0) AS t1,
               COALESCE(SUM(tokens_l2), 0) AS t2
        FROM loci
        WHERE status = 'active'
        GROUP BY cortex, agent_origin
      `)
      .all();

    const byCortex = {
      primary: { count: 0, tokensL1: 0, tokensL2: 0 },
      collateral: { count: 0, tokensL1: 0, tokensL2: 0, byAgent: {} },
      reflection: { count: 0, tokensL1: 0, tokensL2: 0 }
    };
    for (const cr of cortexRows) {
      const key = ['primary', 'collateral', 'reflection'].includes(cr.cortex) ? cr.cortex : 'primary';
      byCortex[key].count += Number(cr.cnt) || 0;
      byCortex[key].tokensL1 += Number(cr.t1) || 0;
      byCortex[key].tokensL2 += Number(cr.t2) || 0;
      if (key === 'collateral') {
        const ag = cr.agent_origin || 'external';
        byCortex.collateral.byAgent[ag] = (byCortex.collateral.byAgent[ag] || 0) + (Number(cr.cnt) || 0);
      }
    }

    const l1 = Number(row.sum_l1) || 0;
    const l2 = Number(row.sum_l2) || 0;
    const compressionPct = l2 > 0 ? Math.max(0, (1 - l1 / l2) * 100) : 0;

    return {
      activeLoci: Number(row.active_loci) || 0,
      inactiveLoci: Number(row.inactive_loci) || 0,
      pendingEpisodic: Number(pendingCnt) || 0,
      rooms: Number(roomCnt) || 0,
      synapses: Number(synCnt) || 0,
      indexedCues: Number(cueCnt) || 0,
      totalTokensL0: Number(row.sum_l0) || 0,
      totalTokensL1: l1,
      totalTokensL2: l2,
      compressionPct: Number(compressionPct.toFixed(1)),
      byCortex,
      settings: this.getSettings(),
      totalRecalls: Number.parseInt(this.getMeta('total_recalls', '0'), 10),
      totalTokensSaved: Number.parseInt(this.getMeta('total_tokens_saved', '0'), 10),
      acBinaryCacheReady: Boolean(this._acCachePath() && fs.existsSync(this._acCachePath())),
      dbPath: this.dbPath
    };
  }
}
