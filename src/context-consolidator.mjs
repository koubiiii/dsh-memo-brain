// v3.0 Cognitive Context Consolidation & Dual-Phase Compaction Engine
// Bridges Antigravity's sliding context window with agy-palace's Hippocampus-Neocortex Memory Palace:
//   Zone A (Active Foreground Tail):    Verbatim recent turns + in-flight files/commands -> ZERO loss of dialogue flow
//   Zone B (Long Foreground Arc):       Earlier turns in the SAME topic -> high-density structured narrative capsule
//   Zone C (Off-Topic / Resolved):      Unrelated earlier threads -> automatically distilled & crystallized into palace.sqlite
//                                       (high-value technical/preference -> Palace Loci/Inbox; chitchat -> filtered)
//
// Dual-Phase Compaction Priority:
//   Phase 1 (Pre-Compaction — BEFORE native compaction): monitors token/turn pressure, proactively runs 3-zone triage,
//           archives Zone C off-topic knowledge into Palace, persists handover snapshot, and emits a one-time notice.
//   Phase 2 (Post-Compaction — AUGMENTS native CHECKPOINT): detects any new CHECKPOINT (manual /compact or native auto-compact)
//           in <3ms and injects a compact, redacted, token-budgeted Cognitive Rehydration Packet (Zone A + Zone B + Zone C pointers).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tokenizeForFts, estimateTokens } from './tokenizer.mjs';
import { extractHardFacts, autoExtractCues, synthesizeEssence, sha256 } from './compiler.mjs';

const DEFAULT_SOFT_TOKENS = Number(process.env.AGY_PALACE_SOFT_TOKENS || 220000);
const DEFAULT_SOFT_TURNS = Number(process.env.AGY_PALACE_SOFT_TURNS || 12);
const DEFAULT_KEEP_RECENT_TURNS = Math.max(2, Math.min(8, Number(process.env.AGY_PALACE_KEEP_TURNS || 3)));
const DEFAULT_REHYDRATE_MAX_BYTES = Math.max(3072, Math.min(36000, Number(process.env.AGY_PALACE_REHYDRATE_BYTES || 7500)));
const EPISODE_TIME_GAP_MS = 45 * 60 * 1000; // 45 min pause hints an episode boundary
const EPISODE_HARD_GAP_MS = 4 * 60 * 60 * 1000; // >= 4h cross-session gap splits unless explicit continuation
const CONTINUATION_PROMPT_RE = /(?:继续|接着|刚才|上面|刚刚|为啥还没|还没好|没回来|还是不行|再试|下一步)/;

const RESOLUTION_OR_PREF_RE =
  /(?:已解决|根因|修复|修法|已迁移|软链接|结论|切勿|不要|严禁|必须|释放\s*\d|定稿|避坑|实测|统一在|绕过|适配|升级|偏好|记住|习惯|配置|方案|架构|规则|规律|fixed|resolved|root cause|workaround|migrated|configured)/i;

const OWNER_REFLECTION_RE =
  /(?:我希望你|以后(?:都|一律|不要|记得|默认|在|每次|遇到|凡是)|不要再|太混乱|我的习惯|我喜欢|我不喜欢|写作业|不要添加非要求|风格要|分成(?:两|三|四|\d+)个?部分|给(?:个)?选择按钮|直接放在桌面上|富于野心|记住这个规则|协作规范|工作方式|自动判断.*写入记忆)/i;

const TRANSIENT_ONLY_RE =
  /^(?:你?(?:帮我)?(?:检查|看看|确认|核对)一下.{0,28}(?:无误|好了|正常|对|成功|没问题)[了啦吗呢吧呀]*[?？!！~～]*|(?:你帮我)?(?:操作|搞|弄|试|跑)一下吧?[?？!！~～]*|登录好了|换好了|上传好了|继续|下一步|好的|收到)$/i;

const GENERIC_HEADING_RE =
  /^(?:总结|概览|下一步|已完成|已自动完成|说明|注意|注意事项|结果|汇报|状态|一|二|三|1|2|3|task\s*\d+|step\s*\d+|方式[一二三四五1-9]|方法[一二三四五1-9]|步骤[一二三四五1-9]|立即可体验.*|可选后续.*|为什么.*|还差最后一步.*|已就绪部分.*)$/i;

const CHITCHAT_ONLY_RE =
  /^(?:你好|嗨|hi|hello|哈喽|早安|晚安|谢谢|感谢|好耶|收到|ok|okay|嗯嗯?|哈哈+|笑死|可爱|不错|可以|行|好的|继续|开始|1|2|3|：[\u4e00-\u9fff]+：|:[\u4e00-\u9fff]+:|\s|[!！?？~～.。,，])+$/i;

const SECRET_PATTERNS = [
  [/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]'],
  [/\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g, '[REDACTED_KEY]'],
  [/\b(?:gh[pousr]|github_pat)_[A-Za-z0-9_]{16,}\b/g, '[REDACTED_TOKEN]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_AWS_KEY]'],
  [/\bAIza[0-9A-Za-z\-_]{20,}\b/g, '[REDACTED_GCP_KEY]'],
  [/\bxox[baprs]-[0-9A-Za-z\-]{10,}\b/g, '[REDACTED_SLACK_TOKEN]'],
  [/\beyJ[A-Za-z0-9_-]{4,}\.eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g, '[REDACTED_JWT]'],
  [
    /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key|secret[_-]?key|password|passwd)\s*[:=]\s*["']?)(?!\[REDACTED)([^\s"',;}{()\[\]\r\n]{8,})/gi,
    '$1[REDACTED]'
  ]
];

const READ_TOOL_SET = new Set(['read_file', 'view_file', 'mcp_agy-fast_fast_read_slices', 'mcp_agy-fast_fast_quick_outline']);
const WRITE_TOOL_SET = new Set(['write_file', 'edit_file', 'replace_file_content', 'multi_replace_file_content', 'mcp_agy-fast_fast_apply_edits']);

export function redactSecrets(text) {
  if (!text || typeof text !== 'string') return '';
  // Use ES2024 toWellFormed() so valid UTF-16 Emoji surrogate pairs (🧠💬🧭🏛️) are 100% preserved
  // while lone invalid surrogates are safely replaced with U+FFFD.
  let out = typeof text.toWellFormed === 'function' ? text.toWellFormed() : text;
  for (const [re, repl] of SECRET_PATTERNS) {
    out = out.replace(re, repl);
  }
  return out;
}

export function sliceUtf8Safe(text, maxBytes) {
  if (!text || maxBytes <= 0) return '';
  const clean = redactSecrets(text);
  const buf = Buffer.from(clean, 'utf8');
  if (buf.length <= maxBytes) return clean;
  let end = maxBytes;
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end--;
  let sliced = buf.subarray(0, end).toString('utf8');
  // Prefer snapping back to a clean sentence/line boundary in the last 22% to avoid mid-word cuts
  const minKeep = Math.floor(sliced.length * 0.78);
  const tailWin = sliced.slice(minKeep);
  const breakMatch = /[\n。！？；.!?;](?=[^\n。！？；.!?;]*$)/.exec(tailWin);
  if (breakMatch) {
    sliced = sliced.slice(0, minKeep + breakMatch.index + 1).trimEnd();
  }
  // Ensure any open fenced code block is properly closed
  const fences = sliced.match(/^```/gm) || [];
  if (fences.length % 2 === 1) {
    sliced = `${sliced}\n\`\`\``;
  }
  return sliced;
}

function cleanUserRequest(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const m = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i.exec(raw);
  let s = m ? m[1] : raw;
  s = s.replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '');
  s = s.replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, '');
  return s.trim();
}

function extractPathsFromToolCall(call) {
  const found = [];
  const args = call?.args;
  if (!args || typeof args !== 'object') return found;
  for (const key of ['Path', 'path', 'AbsolutePath', 'TargetFile', 'file_path', 'cwd']) {
    let val = args[key];
    if (typeof val === 'string') {
      val = val.trim().replace(/^"(.*)"$/, '$1').replace(/\\\\/g, '\\');
      if (/^(?:[A-Za-z]:[\\/]|\/)/.test(val) && !val.includes('.system_generated')) {
        found.push(val);
      }
    }
  }
  if (typeof args.edits === 'string') {
    const cwd = typeof args.cwd === 'string' ? args.cwd.trim().replace(/^"(.*)"$/, '$1').replace(/\\\\/g, '\\') : '';
    const matches = args.edits.matchAll(/"path"\s*:\s*"([^"]+)"/g);
    for (const m of matches) {
      const p = m[1].replace(/\\\\/g, '\\');
      found.push(cwd && !/^[A-Za-z]:[\\/]/.test(p) ? path.join(cwd, p) : p);
    }
  }
  return found;
}

export function discoverLatestTranscriptPath(conversationId = '') {
  const brainRoot = path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
  if (!fs.existsSync(brainRoot)) return '';
  if (conversationId) {
    const exact = path.join(brainRoot, String(conversationId), '.system_generated', 'logs', 'transcript.jsonl');
    return fs.existsSync(exact) ? exact : '';
  }
  let bestPath = '';
  let bestMtime = 0;
  try {
    for (const entry of fs.readdirSync(brainRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const cand = path.join(brainRoot, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
      if (!fs.existsSync(cand)) continue;
      const st = fs.statSync(cand);
      if (st.mtimeMs > bestMtime) {
        bestMtime = st.mtimeMs;
        bestPath = cand;
      }
    }
  } catch {}
  return bestPath;
}

/**
 * Adaptive fast tail inspection of `transcript.jsonl` (<1.5ms on normal turns!):
 * Scans backwards in expanding windows (64KB -> 256KB -> 1MB) skipping non-target lines before JSON.parse so it never
 * misses a recent CHECKPOINT even after bulky tool outputs, while counting real user turns since latest CHECKPOINT.
 */
export function probeTranscriptTail(transcriptPath, initialTailBytes = 65536) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) {
    return {
      exists: false,
      size: 0,
      latestCheckpointUid: '',
      latestCheckpointStep: -1,
      contextTokens: 0,
      lastStepIndex: -1,
      userTurnsSinceCheckpoint: 0
    };
  }
  const st = fs.statSync(transcriptPath);
  const size = st.size;
  const windows = [initialTailBytes, 262144, 1048576];

  let latestCheckpointUid = '';
  let latestCheckpointStep = -1;
  let contextTokens = 0;
  let lastStepIndex = -1;
  let userTurnsSinceCheckpoint = 0;

  const fd = fs.openSync(transcriptPath, 'r');
  try {
    for (const winBytes of windows) {
      const start = Math.max(0, size - winBytes);
      const len = size - start;
      const buf = Buffer.allocUnsafe(len);
      fs.readSync(fd, buf, 0, len, start);
      const raw = buf.toString('utf8');
      const lines = raw.split('\n');
      if (start > 0 && lines.length > 1) lines.shift();

      latestCheckpointUid = '';
      latestCheckpointStep = -1;
      contextTokens = 0;
      lastStepIndex = -1;
      userTurnsSinceCheckpoint = 0;

      let seenUserSteps = new Set();
      let seenCheckpointSteps = new Set();
      for (let i = lines.length - 1; i >= 0; i--) {
        const ln = lines[i].trim();
        if (!ln) continue;
        if (lastStepIndex < 0) {
          const mIdx = /"step_index"\s*:\s*(\d+)/.exec(ln);
          if (mIdx) lastStepIndex = Number(mIdx[1]);
        }
        const isPlanner = ln.includes('"PLANNER_RESPONSE"');
        const isCheckpoint = ln.includes('"CHECKPOINT"');
        const isUser = ln.includes('"USER_INPUT"');
        if (!isPlanner && !isCheckpoint && !isUser) continue;

        let obj;
        try { obj = JSON.parse(ln); } catch { continue; }
        const rawStep = obj.step_index;
        const stepNum = rawStep !== undefined && rawStep !== null && Number.isFinite(Number(rawStep)) ? Number(rawStep) : -1;
        if (lastStepIndex < 0 && stepNum >= 0) {
          lastStepIndex = stepNum;
        }
        if (contextTokens === 0 && obj.type === 'PLANNER_RESPONSE') {
          const inp = Number(obj.input_tokens || 0);
          const cache = Number(obj.cache_read_tokens || 0);
          if (inp + cache > 0) contextTokens = inp + cache;
        }
        if (!latestCheckpointUid && obj.type === 'USER_INPUT' && obj.source !== 'SYSTEM') {
          if (stepNum >= 0) {
            if (!seenUserSteps.has(stepNum)) {
              seenUserSteps.add(stepNum);
              userTurnsSinceCheckpoint++;
            }
          } else {
            userTurnsSinceCheckpoint++;
          }
        }
        if (!latestCheckpointUid && obj.type === 'CHECKPOINT') {
          if (stepNum >= 0 && seenCheckpointSteps.has(stepNum)) continue;
          if (stepNum >= 0) seenCheckpointSteps.add(stepNum);
          const createdAt = String(obj.created_at || '');
          latestCheckpointStep = stepNum;
          latestCheckpointUid = sha256(`${stepNum}|${createdAt}`).slice(0, 12);
          if (contextTokens > 0 && lastStepIndex >= 0) break;
        }
      }

      if (start === 0 || (latestCheckpointUid && contextTokens > 0)) break;
      if (contextTokens > 0 && winBytes >= 262144 && userTurnsSinceCheckpoint >= 12) break;
    }
  } finally {
    fs.closeSync(fd);
  }

  return {
    exists: true,
    size,
    mtimeMs: st.mtimeMs,
    latestCheckpointUid,
    latestCheckpointStep,
    contextTokens,
    lastStepIndex,
    userTurnsSinceCheckpoint
  };
}

/**
 * Parses `transcript.jsonl` into structured conversational Turns (each Turn = 1 user request + assistant replies & tool actions).
 * Also captures the latest CHECKPOINT boundary and current context token watermark.
 */
export function parseTranscriptTurns(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) {
    return {
      turns: [],
      checkpoints: [],
      latestCheckpointUid: '',
      latestCheckpointStep: -1,
      contextTokens: 0,
      totalSteps: 0
    };
  }

  const raw = fs.readFileSync(transcriptPath, 'utf8');
  const lines = raw.split('\n');
  const turns = [];
  const checkpoints = [];
  const seenUserSteps = new Set();
  const seenCheckpointSteps = new Set();
  let current = null;
  let contextTokens = 0;
  let totalSteps = 0;

  const flushCurrent = () => {
    if (!current) return;
    current.assistantFinal = current.assistantReplies.length
      ? current.assistantReplies[current.assistantReplies.length - 1]
      : '';
    current.combinedText = [current.userText, ...current.assistantReplies].filter(Boolean).join('\n\n');
    const cleanForFacts = current.combinedText.replace(/file:\/\/\/+/gi, '');
    current.userTokenSet = new Set(tokenizeForFts(current.userText));
    current.tokenSet = new Set(tokenizeForFts(current.combinedText));
    current.hardFacts = extractHardFacts(cleanForFacts, { actionableOnly: true });
    current.estimatedTokens = estimateTokens(current.combinedText);
    turns.push(current);
    current = null;
  };

  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    // Fast C++-level pre-filter: skips ~80% of bulky GENERIC tool-output JSON lines without JSON.parse (~4-5x faster!)
    if (!t.includes('"USER_INPUT"') && !t.includes('"PLANNER_RESPONSE"') && !t.includes('"CHECKPOINT"')) {
      totalSteps++;
      continue;
    }
    let step;
    try { step = JSON.parse(t); } catch { continue; }
    totalSteps++;
    const hasExplicitStep = step.step_index !== undefined && step.step_index !== null && Number.isFinite(Number(step.step_index));
    const explicitStepNum = hasExplicitStep ? Number(step.step_index) : -1;
    const stepIndex = hasExplicitStep ? explicitStepNum : totalSteps - 1;
    const createdAt = String(step.created_at || '');
    const createdMs = Date.parse(createdAt) || 0;

    if (step.type === 'CHECKPOINT') {
      if (hasExplicitStep && explicitStepNum >= 0 && seenCheckpointSteps.has(explicitStepNum)) {
        continue;
      }
      if (hasExplicitStep && explicitStepNum >= 0) seenCheckpointSteps.add(explicitStepNum);
      const uid = sha256(`${stepIndex}|${createdAt}`).slice(0, 12);
      checkpoints.push({ stepIndex, createdAt, uid });
      continue;
    }

    if (step.type === 'USER_INPUT' && step.source !== 'SYSTEM') {
      if (hasExplicitStep && explicitStepNum >= 0 && seenUserSteps.has(explicitStepNum)) {
        continue;
      }
      if (hasExplicitStep && explicitStepNum >= 0) seenUserSteps.add(explicitStepNum);
      flushCurrent();
      const userText = cleanUserRequest(step.content || '');
      current = {
        turnIndex: turns.length,
        startStep: stepIndex,
        endStep: stepIndex,
        createdAt,
        createdMs,
        userText,
        assistantReplies: [],
        assistantFinal: '',
        toolsUsed: [],
        filesRead: new Set(),
        filesModified: new Set(),
        commandsRun: [],
        peakTokens: 0,
        combinedText: '',
        tokenSet: new Set(),
        hardFacts: [],
        estimatedTokens: 0
      };
      continue;
    }

    if (!current) continue;
    current.endStep = stepIndex;

    if (step.type === 'PLANNER_RESPONSE') {
      const tot = Number(step.input_tokens || 0) + Number(step.cache_read_tokens || 0);
      if (tot > 0) {
        contextTokens = tot;
        if (tot > current.peakTokens) current.peakTokens = tot;
      }
      if (typeof step.content === 'string' && step.content.trim()) {
        current.assistantReplies.push(step.content.trim());
      }
      if (Array.isArray(step.tool_calls)) {
        for (const call of step.tool_calls) {
          const name = String(call?.name || '');
          if (!name) continue;
          current.toolsUsed.push(name);
          const paths = extractPathsFromToolCall(call);
          if (WRITE_TOOL_SET.has(name)) {
            for (const p of paths) current.filesModified.add(p);
          } else if (READ_TOOL_SET.has(name)) {
            for (const p of paths) current.filesRead.add(p);
          }
          if (name === 'run_command' && call.args?.toolSummary) {
            current.commandsRun.push(String(call.args.toolSummary).replace(/^"(.*)"$/, '$1'));
          }
        }
      }
    }
  }
  flushCurrent();

  // Convert Sets to sorted arrays for serialization
  for (const turn of turns) {
    turn.filesRead = [...turn.filesRead];
    turn.filesModified = [...turn.filesModified];
  }

  const latestCp = checkpoints.length ? checkpoints[checkpoints.length - 1] : null;
  return {
    turns,
    checkpoints,
    latestCheckpointUid: latestCp ? latestCp.uid : '',
    latestCheckpointStep: latestCp ? latestCp.stepIndex : -1,
    contextTokens,
    totalSteps
  };
}

function jaccardSimilarity(setA, setB) {
  if (!setA || !setB || setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  const [small, big] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  for (const item of small) {
    if (big.has(item)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

function dampedOverlap(setA, setB, minDenom = 8) {
  if (!setA || !setB || setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  const [small, big] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  for (const item of small) {
    if (big.has(item)) inter++;
  }
  return inter / Math.max(small.size, minDenom);
}

function buildEpisode(turns, index) {
  const tokenSet = new Set();
  const userTokenSet = new Set();
  const hardFactsSet = new Set();
  const filesModified = new Set();
  const filesRead = new Set();
  let totalEstTokens = 0;
  for (const t of turns) {
    for (const tok of t.tokenSet) tokenSet.add(tok);
    for (const tok of t.userTokenSet || []) userTokenSet.add(tok);
    for (const f of t.hardFacts) hardFactsSet.add(f);
    for (const fm of t.filesModified) filesModified.add(fm);
    for (const fr of t.filesRead) filesRead.add(fr);
    totalEstTokens += t.estimatedTokens;
  }
  const firstUser = turns[0]?.userText || '';
  const combinedText = turns
    .map((t) => `用户: ${t.userText}\n助手: ${t.assistantFinal || ''}`.trim())
    .join('\n\n');
  const titleSeed = firstUser.replace(/\s+/g, ' ').trim().slice(0, 38) || `对话片段 #${index + 1}`;
  const noCodeWork = filesModified.size === 0 && turns.every((t) => t.commandsRun.length === 0);
  const allShortOrMeme = turns.every(
    (t) =>
      t.userText.length <= 28 &&
      (CHITCHAT_ONLY_RE.test(t.userText) || /^\/(?:agy-meme|hakimi-meme)\b/i.test(t.userText) || /(?:表情|可爱|猫|哈基米|不错)/.test(t.userText))
  );
  const isChitchat =
    (hardFactsSet.size <= 1 && !RESOLUTION_OR_PREF_RE.test(combinedText) && noCodeWork) ||
    (noCodeWork && allShortOrMeme);

  return {
    episodeIndex: index,
    startTurn: turns[0].turnIndex,
    endTurn: turns[turns.length - 1].turnIndex,
    startStep: turns[0].startStep,
    endStep: turns[turns.length - 1].endStep,
    startedAt: turns[0].createdAt,
    endedAt: turns[turns.length - 1].createdAt,
    turns,
    title: titleSeed,
    combinedText,
    tokenSet,
    userTokenSet,
    hardFacts: [...hardFactsSet],
    filesModified: [...filesModified],
    filesRead: [...filesRead],
    estimatedTokens: totalEstTokens,
    isChitchat,
    relevanceScore: 0,
    zone: 'C'
  };
}

/**
 * Segments sequential Turns into coherent Topic Episodes using time-gap + lexical/entity continuity.
 */
export function segmentTurnsIntoEpisodes(turns) {
  if (!turns || turns.length === 0) return [];
  const rawGroups = [[turns[0]]];

  for (let i = 1; i < turns.length; i++) {
    const prev = turns[i - 1];
    const curr = turns[i];
    const curGroup = rawGroups[rawGroups.length - 1];

    // Build rolling topic token set of current group (last 2 turns)
    const groupTokens = new Set();
    const groupUserTokens = new Set();
    const groupFacts = new Set();
    for (const gt of curGroup.slice(-2)) {
      for (const tok of gt.tokenSet) groupTokens.add(tok);
      for (const tok of gt.userTokenSet || []) groupUserTokens.add(tok);
      for (const f of gt.hardFacts) groupFacts.add(f);
    }

    const timeGap = curr.createdMs && prev.createdMs ? Math.abs(curr.createdMs - prev.createdMs) : 0;
    const lexJaccard = jaccardSimilarity(groupTokens, curr.tokenSet);
    const userSim = dampedOverlap(groupUserTokens, curr.userTokenSet, 4);
    const factSim = dampedOverlap(groupFacts, new Set(curr.hardFacts), 5);
    const continuity = Math.max(lexJaccard, userSim * 0.85, factSim * 0.75);

    const explicitContinue = CONTINUATION_PROMPT_RE.test(curr.userText);
    const isShortFollowUp = curr.userText.length <= 12 && timeGap < EPISODE_TIME_GAP_MS;

    const shouldSplit =
      !isShortFollowUp &&
      ((timeGap >= EPISODE_HARD_GAP_MS && !explicitContinue) ||
        (timeGap >= EPISODE_TIME_GAP_MS && continuity < 0.25 && !explicitContinue) ||
        (curGroup.length >= 2 && continuity < 0.10 && curr.userText.length >= 10 && !explicitContinue));

    if (shouldSplit) {
      rawGroups.push([curr]);
    } else {
      curGroup.push(curr);
    }
  }

  return rawGroups.map((g, idx) => buildEpisode(g, idx));
}

function routeWingAndRoom(text) {
  const s = text.toLowerCase();
  if (/(antigravity|mcp|hook|plugin|\/compact|context-consolidator|compaction|palace|sidecar|asar|hakimi|hagemi|context-viewer)/.test(s)) {
    return { wing: 'agy-engineering', room: 'runtime-ux' };
  }
  if (/(cdp|automation|browser|dns|proxy|schtasks|cron|自动化|定时|浏览器|bilibili|b站)/.test(s)) {
    return { wing: 'automation-ops', room: 'automation-scripts' };
  }
  if (/(prompt|style|persona|preference|workflow|偏好|提示词|工作流|表情|贴图|人设)/.test(s)) {
    return { wing: 'domain-prefs', room: 'workflow-rules' };
  }
  if (/(pnpm|npm|node_modules|git|typescript|python|build|github|release|依赖|编译|架构)/.test(s)) {
    return { wing: 'code-architecture', room: 'toolchain-deps' };
  }
  return { wing: 'system-ops', room: 'windows-storage' };
}

/**
 * Classifies turns/episodes into the 3 cognitive zones:
 * - Zone A: Verbatim recent turns (last `keepRecentTurns` turns) — NEVER compressed or dropped
 * - Zone B: Earlier episodes semantically tied to the active foreground (`relevance >= foregroundThreshold`) — compressed into arc
 * - Zone C: Unrelated/resolved earlier episodes (`relevance < foregroundThreshold`) — archived to Memory Palace or filtered if chitchat
 */
export function triageTranscript(
  parsed,
  { currentPrompt = '', keepRecentTurns = DEFAULT_KEEP_RECENT_TURNS, foregroundThreshold = 0.22 } = {}
) {
  const rawTurns = parsed.turns || [];
  if (rawTurns.length === 0) {
    return {
      zoneATurns: [],
      zoneBEpisodes: [],
      zoneCEpisodes: [],
      allEpisodes: [],
      anchorTokens: new Set()
    };
  }

  // Exclude an in-flight empty USER_INPUT turn (already appended to transcript before PreInvocation runs)
  // so it strengthens foreground anchors without consuming a historical Zone A slot!
  let turns = rawTurns;
  let inFlightPrompt = '';
  const lastTurn = rawTurns[rawTurns.length - 1];
  if (rawTurns.length > 1 && lastTurn && lastTurn.assistantReplies.length === 0 && lastTurn.toolsUsed.length === 0) {
    inFlightPrompt = lastTurn.userText || '';
    turns = rawTurns.slice(0, -1);
  }

  const splitIdx = Math.max(0, turns.length - keepRecentTurns);
  const olderTurns = turns.slice(0, splitIdx);
  const zoneATurns = turns.slice(splitIdx);

  // Build active foreground semantic anchor from Zone A + current incoming user prompt
  const anchorTokens = new Set();
  const anchorFacts = new Set();
  for (const t of zoneATurns) {
    for (const tok of t.tokenSet) anchorTokens.add(tok);
    for (const f of t.hardFacts) anchorFacts.add(f);
  }
  const activePrompt = [currentPrompt, inFlightPrompt].filter(Boolean).join(' ').trim();
  if (activePrompt) {
    for (const tok of tokenizeForFts(activePrompt)) anchorTokens.add(tok);
    for (const f of extractHardFacts(activePrompt, { actionableOnly: true })) anchorFacts.add(f);
  }

  const olderEpisodes = segmentTurnsIntoEpisodes(olderTurns);
  const zoneBEpisodes = [];
  const zoneCEpisodes = [];

  for (const ep of olderEpisodes) {
    const lexJaccard = jaccardSimilarity(ep.tokenSet, anchorTokens);
    const lexOverlap = dampedOverlap(ep.tokenSet, anchorTokens, 16);
    const factOverlap = dampedOverlap(new Set(ep.hardFacts), anchorFacts, 6);
    // Weighted relevance combining entity/path overlap + lexical overlap
    const score = Number(Math.min(1, factOverlap * 0.50 + lexOverlap * 0.25 + lexJaccard * 0.45).toFixed(3));
    ep.relevanceScore = score;

    if (!ep.isChitchat && score >= foregroundThreshold) {
      ep.zone = 'B';
      zoneBEpisodes.push(ep);
    } else {
      ep.zone = 'C';
      zoneCEpisodes.push(ep);
    }
  }

  return {
    zoneATurns,
    zoneBEpisodes,
    zoneCEpisodes,
    allEpisodes: olderEpisodes,
    anchorTokens
  };
}

function routeReflectionRoom(userTexts, combinedText) {
  const u = userTexts.join('\n');
  if (/(?:我喜欢|我不喜欢|我的习惯|写作业|实验报告|直接放在桌面|富于野心|表情|猫猫|哈基米|主人|审美|口语化|AI\s*腔)/i.test(u)) {
    return {
      wing: 'meta-reflection',
      wingLabel: '思考感悟内省殿',
      room: 'owner-understanding',
      roomLabel: '对主人的了解',
      prefix: '对主人的了解'
    };
  }
  if (/(?:规则|严禁|禁止|切勿|不要再|太混乱|隔离|按钮决定|必须遵守|红线|准入)/i.test(`${u}\n${combinedText}`)) {
    return {
      wing: 'meta-reflection',
      wingLabel: '思考感悟内省殿',
      room: 'rule-evolution',
      roomLabel: '规则写入与自省',
      prefix: '规则自省'
    };
  }
  return {
    wing: 'meta-reflection',
    wingLabel: '思考感悟内省殿',
    room: 'task-methodology',
    roomLabel: '任务方式与工作流理解',
    prefix: '任务方式理解'
  };
}

function synthesizeSemanticTitle(ep, targetCortex = 'primary', reflectionMeta = null) {
  const userPrompts = ep.turns.map((t) => (t.userText || '').trim()).filter(Boolean);
  const assistantTexts = ep.turns.map((t) => (t.assistantFinal || '').trim()).filter(Boolean);

  if (targetCortex === 'reflection' && reflectionMeta) {
    const richUser = userPrompts.find((u) => OWNER_REFLECTION_RE.test(u)) || userPrompts[0] || '';
    // Extract the specific clause containing the preference/rule signal rather than the whole raw question
    const clauses = richUser
      .replace(/:[\u4e00-\u9fffA-Za-z0-9_]+:/g, '')
      .split(/[。！？；\n]|(?=\s+(?:我希望|不要|分成|给选择))/)
      .map((c) => c.trim())
      .filter((c) => c.length >= 6);
    const hitClause = clauses.find((c) => OWNER_REFLECTION_RE.test(c)) || clauses[0] || richUser;
    const cleaned = hitClause
      .replace(/^(?:我觉得|能不能|我希望你能?|请你|帮我|可以的情况)+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 32);
    return `${reflectionMeta.prefix}：${cleaned || '对话协作洞察与偏好沉淀'}`;
  }

  // 1. Prefer top-level descriptive H1/H2 topic headings (scan top-down so footer sections like "后续方向" never win!)
  for (let i = 0; i < assistantTexts.length; i++) {
    const lines = assistantTexts[i].split('\n');
    for (const ln of lines) {
      const hm = /^#{1,2}\s+(.+?)\s*$/.exec(ln);
      if (hm) {
        const hClean = hm[1].replace(/[*`[\]]/g, '').replace(/^[✅🏛️🌐💭⚡🌀🔧\d.、)\s]+/, '').trim();
        if (hClean.length >= 6 && hClean.length <= 58 && !GENERIC_HEADING_RE.test(hClean) && !/[?？]$/.test(hClean)) {
          return hClean.slice(0, 48);
        }
      }
    }
  }

  // 2. If user prompt is already descriptive (>= 10 chars and not a vague imperative like "检查插件适配"), clean it
  const firstDescriptiveUser = userPrompts.find((u) => u.length >= 10 && !TRANSIENT_ONLY_RE.test(u));
  if (firstDescriptiveUser) {
    const uClean = firstDescriptiveUser
      .replace(/^(?:怎么解决|如何解决|帮我看一下|帮我修一下|请帮我|能不能)+/, '')
      .replace(/[?？!！。]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (uClean.length >= 8) {
      return uClean.slice(0, 48);
    }
  }

  // 3. Construct semantic title from deduplicated top actionable entities + action verb
  const topEntities = Array.from(
    new Set(
      ep.hardFacts
        .map((f) => (/^[A-Za-z]:[\\/]/.test(f) ? path.basename(f) : f))
        .filter((f) => f.length >= 3 && f.length <= 28)
    )
  ).slice(0, 2);
  if (topEntities.length > 0) {
    const action = /迁移|软链接|mklink/.test(ep.combinedText)
      ? '迁移方案'
      : /修复|报错|根因|fix/i.test(ep.combinedText)
        ? '排障与修复'
        : /升级|适配/.test(ep.combinedText)
          ? '适配与升级记录'
          : '配置与实测结论';
    return `${topEntities.join(' / ')} ${action}`.slice(0, 44);
  }

  return (ep.title || `对话结论 #${ep.episodeIndex + 1}`).replace(/^[#>*\-\d.)\s]+/, '').trim().slice(0, 44);
}

/**
 * v3.0 Multi-Dimensional Hippocampal Memory Worthiness Judge (runs at every Compaction):
 * Scores an episode on [0.00 .. 1.00] across Specificity, Causal Resolution, Reusability, and Metacognitive Insight,
 * deciding whether it deserves long-term storage in `primary` (主体记忆), `reflection` (思考感悟), `staged_inbox`, or rejection.
 */
export function evaluateEpisodeWorthiness(palaceDb, ep, { settings = null } = {}) {
  const cfg = settings || (typeof palaceDb.getSettings === 'function' ? palaceDb.getSettings() : { enableReflection: true });
  const userTexts = ep.turns.map((t) => (t.userText || '').trim()).filter(Boolean);
  const isPureTransientCheck =
    userTexts.length > 0 &&
    userTexts.every((u) => TRANSIENT_ONLY_RE.test(u)) &&
    !userTexts.every((u) => CHITCHAT_ONLY_RE.test(u));
  const allTransientPrompts = userTexts.length > 0 && userTexts.every((u) => TRANSIENT_ONLY_RE.test(u) || CHITCHAT_ONLY_RE.test(u));

  if (isPureTransientCheck && ep.filesModified.length === 0 && ep.hardFacts.length < 2) {
    return {
      worthWriting: false,
      stageOnly: false,
      worthinessScore: 0.22,
      targetCortex: 'primary',
      decision: 'skipped_transient',
      reason: '一次性状态检查或即时执行指令，无新增持久化事实'
    };
  }

  if (ep.isChitchat) {
    return {
      worthWriting: false,
      stageOnly: false,
      worthinessScore: 0.08,
      targetCortex: 'primary',
      decision: 'skipped_chitchat',
      reason: '纯寒暄、简短确认或表情互动，无长期复用价值'
    };
  }

  const hasOwnerReflection = userTexts.some((u) => OWNER_REFLECTION_RE.test(u));
  const resolutionMatches = ep.combinedText.match(new RegExp(RESOLUTION_OR_PREF_RE.source, 'gi')) || [];
  const hasResolution = resolutionMatches.length > 0;
  const anchorCount = ep.hardFacts.length;
  const modifiedCount = ep.filesModified.length;

  // Check if this is primarily a Metacognitive / Owner-Preference / Workflow Rule dialogue (`reflection` cortex)
  if (hasOwnerReflection && cfg.enableReflection) {
    const reflMeta = routeReflectionRoom(userTexts, ep.combinedText);
    const reflScore = Number(
      Math.min(0.96, 0.56 + Math.min(0.20, userTexts.join('').length / 400) + (hasResolution ? 0.10 : 0) + (modifiedCount > 0 ? 0.08 : 0)).toFixed(2)
    );
    return {
      worthWriting: reflScore >= 0.58,
      stageOnly: reflScore >= 0.45 && reflScore < 0.58,
      worthinessScore: reflScore,
      targetCortex: 'reflection',
      wing: reflMeta.wing,
      wingLabel: reflMeta.wingLabel,
      room: reflMeta.room,
      roomLabel: reflMeta.roomLabel,
      reflectionMeta: reflMeta,
      decision: reflScore >= 0.58 ? 'stored_reflection' : 'staged_inbox',
      reason: `检测到主人偏好/规则自省信号 (${reflMeta.roomLabel} · 评分 ${Math.round(reflScore * 100)}分)`
    };
  }

  if (allTransientPrompts && modifiedCount === 0 && anchorCount < 3) {
    return {
      worthWriting: false,
      stageOnly: false,
      worthinessScore: 0.22,
      targetCortex: 'primary',
      decision: 'skipped_transient',
      reason: '一次性状态检查或即时执行指令，无新增持久化事实'
    };
  }

  // Technical / Primary Dialogue Scoring (0.00 - 1.00)
  const specificityScore = Math.min(0.34, anchorCount * 0.085);
  const resolutionScore = hasResolution ? Math.min(0.28, 0.16 + resolutionMatches.length * 0.04) : 0;
  const actionScore = modifiedCount > 0 ? Math.min(0.18, 0.10 + modifiedCount * 0.04) : 0;
  const depthBonus = ep.combinedText.length >= 220 ? 0.10 : 0.03;
  const transientPenalty = allTransientPrompts ? 0.20 : 0;

  const totalScore = Number(
    Math.max(0, Math.min(0.98, specificityScore + resolutionScore + actionScore + depthBonus - transientPenalty)).toFixed(2)
  );

  if (totalScore < 0.45 || (anchorCount < 2 && !hasResolution)) {
    return {
      worthWriting: false,
      stageOnly: false,
      worthinessScore: totalScore,
      targetCortex: 'primary',
      decision: 'skipped_low_density',
      reason: `信息密度或因果闭环不足 (锚点 ${anchorCount} 个, 评分 ${Math.round(totalScore * 100)}分 < 45分门槛)`
    };
  }

  const { wing, room } = routeWingAndRoom(ep.combinedText);
  const worthWriting = totalScore >= 0.58 && (anchorCount >= 2 || (anchorCount >= 1 && modifiedCount >= 1)) && hasResolution;
  return {
    worthWriting,
    stageOnly: !worthWriting && totalScore >= 0.45,
    worthinessScore: totalScore,
    targetCortex: 'primary',
    wing,
    room,
    decision: worthWriting ? 'stored_primary' : 'staged_inbox',
    reason: worthWriting
      ? `高价值排障/工程结论 (${anchorCount} 项硬事实锚点 + 明确闭环信号 · ${Math.round(totalScore * 100)}分)`
      : `中等信号候选 (${anchorCount} 项锚点 · ${Math.round(totalScore * 100)}分，送入待审箱)`
  };
}

/**
 * Crystallizes candidate episodes (Zone C off-topic + completed compaction milestones) into agy-palace
 * using the v3.0 Multi-Dimensional Worthiness Judge, writing a full audit trail to `compaction_journal`!
 */
export function archiveOffTopicEpisodes(
  palaceDb,
  episodesToJudge,
  { sessionId = 'session', checkpointUid = '', autoStore = true, dryRun = false } = {}
) {
  const archived = [];
  const skipped = [];
  const evaluations = [];
  const settings = typeof palaceDb.getSettings === 'function' ? palaceDb.getSettings() : { enableReflection: true, autoJudgeOnCompact: true };

  // Map already-evaluated episodes in compaction_journal for strict idempotency across Phase 1 -> /compact -> Phase 2,
  // while preserving their #slug pointers for the post-CHECKPOINT Cognitive Rehydration Packet!
  const alreadyJudgedMap = new Map();
  if (typeof palaceDb.getCompactionJournal === 'function') {
    for (const j of palaceDb.getCompactionJournal(120)) {
      alreadyJudgedMap.set(j.id, j);
    }
  }

  const insertCand = !dryRun
    ? palaceDb.db.prepare(`
        INSERT OR REPLACE INTO episodic_candidates (
          id, title, cortex, suggested_wing, suggested_room, cues_json,
          essence, chronicle, worthiness_score, worthiness_reason,
          conflict_locus_id, conflict_reason, session_id, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
    : null;

  const nowIso = new Date().toISOString();
  const pendingStoreBatch = [];
  const pendingStoreMeta = [];
  const journalBatch = [];

  for (const ep of episodesToJudge) {
    const epHash = sha256(`${sessionId}:${ep.startStep}:${ep.endStep}`).slice(0, 8);
    const journalId = `cj-${epHash}`;
    const turnsStr = `${ep.startTurn + 1}-${ep.endTurn + 1}`;

    if (!dryRun && alreadyJudgedMap.has(journalId)) {
      const prev = alreadyJudgedMap.get(journalId);
      if (
        prev.locus_slug &&
        (prev.decision === 'stored_primary' ||
          prev.decision === 'stored_reflection' ||
          prev.decision === 'already_in_palace' ||
          prev.decision === 'staged_in_inbox')
      ) {
        if (prev.target_cortex !== 'reflection' || settings.enableReflection !== false) {
          archived.push({
            episodeIndex: ep.episodeIndex,
            title: prev.title,
            slug: prev.locus_slug,
            cortex: prev.target_cortex || 'primary',
            worthinessScore: prev.worthiness_score,
            status: prev.decision === 'staged_in_inbox' ? 'staged_in_inbox' : 'already_in_palace',
            turns: turnsStr
          });
        }
      } else if (prev.decision && prev.decision.startsWith('skipped_')) {
        skipped.push({
          episodeIndex: ep.episodeIndex,
          title: prev.title,
          turns: turnsStr,
          worthinessScore: prev.worthiness_score,
          reason: prev.decision === 'skipped_chitchat' ? 'ephemeral_chitchat' : 'low_information_density'
        });
      }
      continue;
    }

    const verdict = evaluateEpisodeWorthiness(palaceDb, ep, { settings });
    const title = synthesizeSemanticTitle(ep, verdict.targetCortex, verdict.reflectionMeta);

    if (!verdict.worthWriting && !verdict.stageOnly) {
      const skipReason = verdict.decision === 'skipped_chitchat' ? 'ephemeral_chitchat' : 'low_information_density';
      skipped.push({
        episodeIndex: ep.episodeIndex,
        title,
        turns: turnsStr,
        worthinessScore: verdict.worthinessScore,
        reason: skipReason,
        detailReason: verdict.reason
      });
      const evalEntry = {
        id: journalId,
        sessionId,
        checkpointUid,
        turns: turnsStr,
        title,
        targetCortex: verdict.targetCortex,
        worthinessScore: verdict.worthinessScore,
        decision: verdict.decision,
        reason: verdict.reason,
        slug: '',
        createdAt: nowIso
      };
      evaluations.push(evalEntry);
      journalBatch.push(evalEntry);
      continue;
    }

    const rawEssence = synthesizeEssence(title, ep.combinedText, { targetMaxChars: 300 });
    const essence =
      verdict.targetCortex === 'reflection' && !rawEssence.startsWith('【感悟】')
        ? `【感悟】${rawEssence}`
        : rawEssence;
    const cues = autoExtractCues(title, `${essence}\n${ep.hardFacts.slice(0, 8).join(' ')}`, 8);
    const wing = verdict.wing || 'system-ops';
    const room = verdict.room || 'windows-storage';

    // Probe Palace for existing coverage / potential duplicate
    const probeQuery = `${title} ${ep.hardFacts.slice(0, 5).join(' ')}`.trim();
    const probe = palaceDb.recall({
      query: probeQuery,
      cortex: verdict.targetCortex,
      respectSettings: false,
      depth: 'L0',
      limit: 2,
      minConfidence: 0.35,
      includeSpread: false,
      recordAccess: false
    });
    const topHit = probe.hits[0];

    if (topHit && topHit.confidence >= 0.68) {
      const dupReason = `与既有${verdict.targetCortex === 'reflection' ? '感悟' : '主体'}记忆 #${topHit.slug || topHit.id} 高度重合 (${Math.round(topHit.confidence * 100)}%)，跳过重复写入`;
      archived.push({
        episodeIndex: ep.episodeIndex,
        title: topHit.title,
        slug: topHit.slug || topHit.id,
        cortex: verdict.targetCortex,
        worthinessScore: verdict.worthinessScore,
        status: 'already_in_palace',
        confidence: topHit.confidence,
        turns: turnsStr
      });
      const evalEntry = {
        id: journalId,
        sessionId,
        checkpointUid,
        turns: turnsStr,
        title: topHit.title,
        targetCortex: verdict.targetCortex,
        worthinessScore: verdict.worthinessScore,
        decision: 'already_in_palace',
        reason: dupReason,
        slug: topHit.slug || topHit.id,
        createdAt: nowIso
      };
      evaluations.push(evalEntry);
      journalBatch.push(evalEntry);
      continue;
    }

    const conflictLocusId = topHit && topHit.confidence >= 0.45 ? topHit.id : null;
    const conflictReason = conflictLocusId
      ? `与既有桩位「${topHit.title}」共享锚点 (${topHit.matchedCues.slice(0, 3).join(', ')})`
      : '';

    const chronicle = [
      `# ${title}`,
      `- 记忆分区: \`${verdict.targetCortex}\` | 压缩价值评分: **${Math.round(verdict.worthinessScore * 100)}/100** (${verdict.reason})`,
      `- 来源会话: \`${sessionId}\` (Turns ${turnsStr})`,
      ep.filesModified.length ? `- 涉及改动文件: ${ep.filesModified.slice(0, 6).map((f) => `\`${f}\``).join(', ')}` : '',
      '',
      verdict.targetCortex === 'reflection' ? '## 内省感悟与准则' : '## 摘要印迹',
      essence,
      '',
      '## 对话上下文摘录',
      sliceUtf8Safe(ep.combinedText, 3200)
    ]
      .filter((x) => x !== '')
      .join('\n');

    const slugPrefix = verdict.targetCortex === 'reflection' ? 'refl' : 'ctx';
    const slug = `${slugPrefix}-${epHash}`;
    const shouldAutoWrite = autoStore && settings.autoJudgeOnCompact !== false && verdict.worthWriting;

    if (dryRun) {
      const dryStatus = shouldAutoWrite ? 'would_store_locus' : 'would_stage_inbox';
      archived.push({
        episodeIndex: ep.episodeIndex,
        title,
        slug,
        cortex: verdict.targetCortex,
        wing,
        room,
        worthinessScore: verdict.worthinessScore,
        reason: verdict.reason,
        status: dryStatus,
        anchors: ep.hardFacts.slice(0, 5),
        turns: turnsStr,
        conflictLocusId
      });
      evaluations.push({
        id: journalId,
        sessionId,
        checkpointUid,
        turns: turnsStr,
        title,
        targetCortex: verdict.targetCortex,
        worthinessScore: verdict.worthinessScore,
        decision: dryStatus,
        reason: verdict.reason,
        slug,
        createdAt: nowIso
      });
      continue;
    }

    if (shouldAutoWrite) {
      pendingStoreBatch.push({
        cortex: verdict.targetCortex,
        agentOrigin: 'antigravity',
        wing,
        wingLabel: verdict.wingLabel,
        room,
        roomLabel: verdict.roomLabel,
        slug,
        title,
        cues,
        essence: redactSecrets(essence),
        chronicle: redactSecrets(chronicle),
        importance: verdict.targetCortex === 'reflection' ? 'critical' : 'normal',
        source: verdict.targetCortex === 'reflection' ? 'reflection:compaction' : 'consolidator:auto',
        sourceRef: `${sessionId}#T${turnsStr}`,
        links: conflictLocusId ? [{ target: conflictLocusId, relation: 'related_to', weight: 0.78 }] : []
      });
      pendingStoreMeta.push({
        journalId,
        episodeIndex: ep.episodeIndex,
        title,
        slug,
        cortex: verdict.targetCortex,
        wing,
        room,
        worthinessScore: verdict.worthinessScore,
        reason: verdict.reason,
        turns: turnsStr
      });
    } else {
      const candId = `ep-${epHash}`;
      insertCand.run(
        candId,
        title,
        verdict.targetCortex,
        wing,
        room,
        JSON.stringify(cues),
        redactSecrets(essence),
        redactSecrets(chronicle),
        verdict.worthinessScore,
        verdict.reason,
        conflictLocusId,
        conflictReason,
        sessionId,
        'pending',
        nowIso
      );
      archived.push({
        episodeIndex: ep.episodeIndex,
        title,
        slug: candId,
        cortex: verdict.targetCortex,
        wing,
        room,
        worthinessScore: verdict.worthinessScore,
        reason: verdict.reason,
        status: 'staged_in_inbox',
        turns: turnsStr,
        conflictLocusId
      });
      const evalEntry = {
        id: journalId,
        sessionId,
        checkpointUid,
        turns: turnsStr,
        title,
        targetCortex: verdict.targetCortex,
        worthinessScore: verdict.worthinessScore,
        decision: 'staged_in_inbox',
        reason: verdict.reason,
        slug: candId,
        createdAt: nowIso
      };
      evaluations.push(evalEntry);
      journalBatch.push(evalEntry);
    }
  }

  // Single batched SQLite transaction for all high-worthiness episodes
  if (!dryRun && pendingStoreBatch.length > 0) {
    const storedList = palaceDb.storeBatch(pendingStoreBatch, { checkSimilar: false });
    for (let i = 0; i < storedList.length; i++) {
      const meta = pendingStoreMeta[i];
      archived.push({
        episodeIndex: meta.episodeIndex,
        id: storedList[i].id,
        title: meta.title,
        slug: meta.slug,
        cortex: meta.cortex,
        wing: meta.wing,
        room: meta.room,
        worthinessScore: meta.worthinessScore,
        reason: meta.reason,
        status: 'stored_in_palace',
        turns: meta.turns
      });
      const evalEntry = {
        id: meta.journalId,
        sessionId,
        checkpointUid,
        turns: meta.turns,
        title: meta.title,
        targetCortex: meta.cortex,
        worthinessScore: meta.worthinessScore,
        decision: meta.cortex === 'reflection' ? 'stored_reflection' : 'stored_primary',
        reason: meta.reason,
        slug: meta.slug,
        createdAt: nowIso
      };
      evaluations.push(evalEntry);
      journalBatch.push(evalEntry);
    }
  }

  if (!dryRun && journalBatch.length > 0 && typeof palaceDb.recordCompactionJournal === 'function') {
    try {
      palaceDb.recordCompactionJournal(journalBatch);
    } catch {}
  }

  return { archived, skipped, evaluations };
}

/**
 * Compresses Zone B (long foreground arc) episodes into a high-density structured narrative capsule.
 */
export function buildForegroundArcCapsule(zoneBEpisodes, maxBytes = 4200) {
  if (!zoneBEpisodes || zoneBEpisodes.length === 0) return '';
  const allModified = new Set();
  const lines = [];

  for (const ep of zoneBEpisodes) {
    for (const f of ep.filesModified) allModified.add(f);
    const essence = redactSecrets(synthesizeEssence(ep.title, ep.combinedText, { targetMaxChars: 200 }));
    // Shorten long absolute paths in anchor hints to crisp basenames to save tokens
    const anchors = ep.hardFacts
      .slice(0, 4)
      .map((a) => (/^[A-Za-z]:[\\/]/.test(a) ? path.basename(a) : a))
      .join(', ');
    lines.push(
      `- **[T${ep.startTurn + 1}–T${ep.endTurn + 1}] ${ep.title}** (相关度 ${(ep.relevanceScore * 100).toFixed(0)}%): ${essence}` +
        (anchors ? ` [锚点: ${anchors}]` : '')
    );
  }

  if (allModified.size > 0) {
    lines.push(`- **前景改动**: ${[...allModified].slice(0, 6).map((f) => `\`${path.basename(f)}\``).join(', ')}`);
  }

  return sliceUtf8Safe(lines.join('\n'), maxBytes);
}

/**
 * High-density lossless cleaner for Zone A assistant replies:
 * Strips decorative Markdown noise (images/stickers, table dividers, verbose `file:///` wrappers, excess blank lines)
 * while keeping 100% of decisions, commands, file names, error codes, and numeric metrics (~45-55% fewer tokens!).
 */
function compactReplyPreserveFacts(raw, maxBytes) {
  if (!raw) return '(执行中)';
  let s = redactSecrets(raw)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // strip sticker/image markdown
    .replace(/\[([^\]]+)\]\(file:\/\/\/[^)]+\)/g, '`$1`') // collapse file:/// links to compact basename
    .replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*$/gm, '') // strip markdown table dividers
    .replace(/^\s*[-*_]{3,}\s*$/gm, '') // strip horizontal rules
    .replace(/^#{1,4}\s+/gm, '') // flatten redundant headings
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return sliceUtf8Safe(s, maxBytes);
}

/**
 * Formats Zone A (verbatim recent conversational flow) with high fidelity, high token density, and secret redaction.
 */
export function buildActiveTailSection(zoneATurns, maxBytes = 4200) {
  if (!zoneATurns || zoneATurns.length === 0) return '';
  const perTurnBudget = Math.max(600, Math.floor(maxBytes / zoneATurns.length));
  const blocks = [];

  for (const t of zoneATurns) {
    const userSafe = sliceUtf8Safe(t.userText || '(空)', Math.floor(perTurnBudget * 0.34));
    const replySafe = compactReplyPreserveFacts(t.assistantFinal || '', Math.floor(perTurnBudget * 0.56));
    const metaParts = [];
    if (t.filesModified.length) metaParts.push(`改:${t.filesModified.slice(0, 4).map((f) => path.basename(f)).join(',')}`);
    if (t.commandsRun.length) metaParts.push(`跑:${t.commandsRun.slice(-2).join(';')}`);
    const metaLine = metaParts.length ? ` (${metaParts.join(' | ')})` : '';
    blocks.push(`[T${t.turnIndex + 1}]${metaLine}\nU: ${userSafe}\nA: ${replySafe}`);
  }

  return sliceUtf8Safe(blocks.join('\n\n'), maxBytes);
}

/**
 * Assembles the final Cognitive Rehydration Packet (injected right after a native CHECKPOINT or previewed on demand).
 */
export function buildRehydrationPacket(
  { zoneATurns, zoneBEpisodes, archivedZoneC, skippedZoneC, contextTokensBefore = 0 },
  { maxBytes = DEFAULT_REHYDRATE_MAX_BYTES } = {}
) {
  const parts = [
    `[🧠 宫殿情景续接 | 压前~${Math.round(contextTokensBefore / 1000)}k t | 保真${zoneATurns.length}轮/前景${zoneBEpisodes.length}段/入宫${archivedZoneC.length}项/滤闲聊${skippedZoneC.length}段]`
  ];

  // 1. Zone C & Crystallized Milestone pointers (ultra-compact ~10t per archived memory; deep details stay in Palace L2!)
  if (archivedZoneC.length > 0) {
    const cLines = archivedZoneC.map((a) => {
      const tag = a.status === 'stored_in_palace' ? '新筑宫' : a.status === 'already_in_palace' ? '已入宫' : '待审';
      const cortexTag = a.cortex === 'reflection' ? '💭感悟·' : '🏛️主体·';
      return `- #${a.slug}[${cortexTag}${tag}] ${a.title} (T${a.turns})`;
    });
    parts.push('【已沉淀入宫记忆(按需palace_recall)】\n' + cLines.join('\n'));
  }

  // 2. Zone B compressed foreground arc
  const arc = buildForegroundArcCapsule(zoneBEpisodes, Math.floor(maxBytes * 0.30));
  if (arc) {
    parts.push('【同话题前景胶囊】\n' + arc);
  }

  // 3. Zone A high-density active conversational flow
  const tail = buildActiveTailSection(zoneATurns, Math.floor(maxBytes * 0.58));
  if (tail) {
    parts.push('【近期连续对话】\n' + tail);
  }

  return sliceUtf8Safe(parts.join('\n\n'), maxBytes);
}

function resolveSnapshotPaths(payload) {
  const convId = String(payload.conversationId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  const artDir = payload.artifactDirectoryPath || payload.artifact_directory_path;
  let dir = '';
  if (artDir && typeof artDir === 'string') {
    dir = path.join(artDir, 'scratch');
  } else {
    dir = path.join(os.homedir(), '.gemini', 'config', 'agy-palace-data', 'snapshots');
  }
  fs.mkdirSync(dir, { recursive: true });
  return {
    stateFile: path.join(dir, `.palace_compact_state_${convId}.json`),
    snapshotFile: path.join(dir, `.palace_compact_snapshot_${convId}.json`)
  };
}

function readJsonSafe(file, fallback) {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  return fallback;
}

function writeJsonAtomic(file, data) {
  const tmp = `${file}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

/**
 * Full on-demand or hook-driven 3-zone cognitive consolidation run.
 */
export function runContextConsolidation(
  palaceDb,
  {
    transcriptPath = '',
    conversationId = 'manual',
    artifactDirectoryPath = '',
    currentPrompt = '',
    keepRecentTurns = DEFAULT_KEEP_RECENT_TURNS,
    foregroundThreshold = 0.22,
    autoStore = true,
    dryRun = false,
    evaluateAllCompleted = false,
    maxRehydrateBytes = DEFAULT_REHYDRATE_MAX_BYTES
  } = {}
) {
  const t0 = performance.now();
  const parsed = parseTranscriptTurns(transcriptPath);
  const triage = triageTranscript(parsed, { currentPrompt, keepRecentTurns, foregroundThreshold });

  // On actual compaction (`evaluateAllCompleted = true`), judge ALL completed episodes (both Zone C off-topic AND Zone B foreground milestones,
  // plus any Zone A episode with strong owner reflection or verified resolution before compaction collapses the context!).
  let episodesToJudge = [...triage.zoneCEpisodes];
  if (evaluateAllCompleted) {
    const tailEpisodes = segmentTurnsIntoEpisodes(
      triage.zoneATurns.filter((t) => t.assistantReplies.length > 0)
    );
    episodesToJudge = [...triage.zoneCEpisodes, ...triage.zoneBEpisodes, ...tailEpisodes];
  }

  const { archived, skipped, evaluations } = archiveOffTopicEpisodes(palaceDb, episodesToJudge, {
    sessionId: conversationId,
    checkpointUid: parsed.latestCheckpointUid || '',
    autoStore,
    dryRun
  });

  const rehydrationPacket = buildRehydrationPacket(
    {
      zoneATurns: triage.zoneATurns,
      zoneBEpisodes: triage.zoneBEpisodes,
      archivedZoneC: archived,
      skippedZoneC: skipped,
      contextTokensBefore: parsed.contextTokens
    },
    { maxBytes: maxRehydrateBytes }
  );

  const zoneBTokensBefore = triage.zoneBEpisodes.reduce((s, e) => s + e.estimatedTokens, 0);
  const zoneCTokensBefore = triage.zoneCEpisodes.reduce((s, e) => s + e.estimatedTokens, 0);
  const packetTokens = estimateTokens(rehydrationPacket);
  const elapsedMs = Number((performance.now() - t0).toFixed(2));

  const summary = {
    conversationId,
    transcriptPath,
    elapsedMs,
    dryRun,
    totalTurns: parsed.turns.length,
    totalSteps: parsed.totalSteps,
    contextTokens: parsed.contextTokens,
    latestCheckpointUid: parsed.latestCheckpointUid,
    zones: {
      zoneA_preservedTurns: triage.zoneATurns.map((t) => ({
        turn: t.turnIndex + 1,
        preview: t.userText.slice(0, 60),
        filesModified: t.filesModified.length
      })),
      zoneB_compressedEpisodes: triage.zoneBEpisodes.map((e) => ({
        turns: `${e.startTurn + 1}-${e.endTurn + 1}`,
        title: e.title,
        relevance: e.relevanceScore,
        tokensBefore: e.estimatedTokens
      })),
      zoneC_archived: archived,
      zoneC_filteredChitchat: skipped
    },
    worthinessEvaluations: evaluations,
    tokensBefore: {
      liveContext: parsed.contextTokens,
      zoneB: zoneBTokensBefore,
      zoneC: zoneCTokensBefore
    },
    rehydrationPacketTokens: packetTokens,
    rehydrationPacketBytes: Buffer.byteLength(rehydrationPacket, 'utf8'),
    rehydrationPacket
  };

  if (!dryRun && artifactDirectoryPath) {
    try {
      const { snapshotFile } = resolveSnapshotPaths({ conversationId, artifactDirectoryPath });
      writeJsonAtomic(snapshotFile, {
        createdAt: new Date().toISOString(),
        checkpointUidAtBuild: parsed.latestCheckpointUid,
        contextTokensAtBuild: parsed.contextTokens,
        summary: { ...summary, rehydrationPacket: undefined },
        rehydrationPacket
      });
    } catch {}
  }

  return summary;
}

/**
 * Dual-Phase Hook Coordinator called from `hooks-runner.mjs` on `PreInvocation (invocationNum === 0)`:
 * - Fast-path (<3ms): peeks transcript tail; if no new CHECKPOINT and below soft threshold, returns null immediately!
 * - Phase 2 (Post-Compaction — highest priority): new CHECKPOINT detected -> injects Cognitive Rehydration Packet!
 * - Phase 1 (Pre-Compaction — BEFORE native compaction): crossed soft token/turn threshold -> runs proactive 3-zone
 *   consolidation (archives Zone C to Palace, saves lossless handover snapshot) and injects a concise one-time handover notice!
 */
export function evaluateCompactionHook(
  palaceDb,
  payload,
  {
    softTokenThreshold = DEFAULT_SOFT_TOKENS,
    softTurnThreshold = DEFAULT_SOFT_TURNS,
    keepRecentTurns = DEFAULT_KEEP_RECENT_TURNS,
    maxRehydrateBytes = DEFAULT_REHYDRATE_MAX_BYTES,
    explicitCompactCommand = false
  } = {}
) {
  let transcriptPath = payload.transcriptPath || payload.transcript_path || '';
  if ((!transcriptPath || !fs.existsSync(transcriptPath)) && payload.conversationId) {
    transcriptPath = discoverLatestTranscriptPath(payload.conversationId);
  }
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return null;

  const tail = probeTranscriptTail(transcriptPath);
  if (!tail.exists) return null;

  const { stateFile, snapshotFile } = resolveSnapshotPaths(payload);
  const state = readJsonSafe(stateFile, {
    lastHandledCheckpointUid: '',
    lastPreCompactBucket: '',
    lastPreCompactAt: '',
    initialized: false
  });

  // === EXPLICIT `/compact` COMMAND: Judge all completed episodes immediately right as compaction starts! ===
  if (explicitCompactCommand) {
    const result = runContextConsolidation(palaceDb, {
      transcriptPath,
      conversationId: payload.conversationId || 'session',
      artifactDirectoryPath: payload.artifactDirectoryPath || '',
      currentPrompt: '',
      keepRecentTurns,
      autoStore: true,
      dryRun: false,
      evaluateAllCompleted: true,
      maxRehydrateBytes
    });
    return {
      phase: 'explicit_compact_evaluated',
      stats: result
    };
  }

  // Cold-start safety: if hook is enabled mid-session on an old checkpoint (>16 steps ago), record without re-injecting
  if (!state.initialized) {
    state.initialized = true;
    if (tail.latestCheckpointUid && tail.lastStepIndex - tail.latestCheckpointStep > 16) {
      state.lastHandledCheckpointUid = tail.latestCheckpointUid;
    }
    writeJsonAtomic(stateFile, state);
  }

  // === PHASE 2: Post-Compaction Worthiness Evaluation + Cognitive Rehydration (every new CHECKPOINT!) ===
  if (tail.latestCheckpointUid && tail.latestCheckpointUid !== state.lastHandledCheckpointUid) {
    const currentPrompt = cleanUserRequest(payload.lastUserInput || '');
    const result = runContextConsolidation(palaceDb, {
      transcriptPath,
      conversationId: payload.conversationId || 'session',
      artifactDirectoryPath: payload.artifactDirectoryPath || '',
      currentPrompt,
      keepRecentTurns,
      autoStore: true,
      dryRun: false,
      evaluateAllCompleted: true,
      maxRehydrateBytes
    });

    let packet = result.rehydrationPacket;
    if (!packet && fs.existsSync(snapshotFile)) {
      const snap = readJsonSafe(snapshotFile, null);
      if (snap?.rehydrationPacket) packet = snap.rehydrationPacket;
    }

    state.lastHandledCheckpointUid = tail.latestCheckpointUid;
    state.lastPreCompactBucket = ''; // reset soft-warning bucket for the new post-compact window
    writeJsonAtomic(stateFile, state);

    if (packet) {
      return {
        phase: 'post_compaction_rehydrate',
        checkpointUid: tail.latestCheckpointUid,
        systemMessage: packet,
        stats: result
      };
    }
    return null;
  }

  // === PHASE 1: Pre-Compaction Proactive Consolidation (BEFORE native auto-compaction fires!) ===
  // Fires ONLY when context truly crosses soft token threshold (~220k) OR (>=12 real user turns since last CHECKPOINT AND >=55% token threshold).
  const bucketKey = `${tail.latestCheckpointUid || 'root'}:${Math.floor(tail.contextTokens / Math.max(80000, softTokenThreshold))}`;
  const crossedTokenSoft = tail.contextTokens >= softTokenThreshold;
  const crossedTurnSoft =
    tail.userTurnsSinceCheckpoint >= softTurnThreshold &&
    tail.contextTokens >= Math.floor(softTokenThreshold * 0.55);

  if ((crossedTokenSoft || crossedTurnSoft) && state.lastPreCompactBucket !== bucketKey) {
    const currentPrompt = cleanUserRequest(payload.lastUserInput || '');
    const result = runContextConsolidation(palaceDb, {
      transcriptPath,
      conversationId: payload.conversationId || 'session',
      artifactDirectoryPath: payload.artifactDirectoryPath || '',
      currentPrompt,
      keepRecentTurns,
      autoStore: true,
      dryRun: false,
      maxRehydrateBytes
    });

    state.lastPreCompactBucket = bucketKey;
    state.lastPreCompactAt = new Date().toISOString();
    writeJsonAtomic(stateFile, state);

    const archivedStored = result.zones.zoneC_archived.filter((x) => x.status === 'stored_in_palace');
    const archivedStaged = result.zones.zoneC_archived.filter((x) => x.status === 'staged_in_inbox');
    const storedTags = archivedStored.length ? ` | 新桩:${archivedStored.map((x) => `#${x.slug}`).join(',')}` : '';
    const notice =
      `[🌀 宫殿前置压缩预整理完成 | ~${Math.round(tail.contextTokens / 1000)}k t → 快照 ${result.rehydrationPacketTokens}t]\n` +
      `保真${result.zones.zoneA_preservedTurns.length}轮/前景${result.zones.zoneB_compressedEpisodes.length}段/入宫${archivedStored.length}待审${archivedStaged.length}${storedTags}；建议回复末尾提示执行 \`/compact\`。`;

    return {
      phase: 'pre_compaction_consolidate',
      bucketKey,
      systemMessage: notice,
      stats: result
    };
  }

  return null;
}
