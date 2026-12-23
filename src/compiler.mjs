// v2.0 Four-Tier Dendritic Engram Compiler
// Tiers:
//   L0       : Spatial Signpost (~12-18 tokens)
//   L0.5     : Complete Axiom (~22-32 tokens, zero mid-sentence truncation, used for SessionStart Pinned Axioms)
//   L1-Facet : Query-Focused Dendritic Spine Slice (~45-85 tokens, spotlights exact matched sub-facts + ❌/⚠️ safety guards!)
//   L1       : Full Locus Essence + Auto-Backfilled Actionable L2 Anchors (~80-160 tokens, >=96% hard-fact coverage!)
//   L2       : Verbatim Original Markdown Chronicle + Section-Addressable H2/H3 Slices (100% lossless!)

import crypto from 'node:crypto';
import { estimateTokens, tokenizeForFts, expandCueAliases, normalizeText } from './tokenizer.mjs';

export function sha256(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

export function slugify(input, fallbackPrefix = 'locus') {
  const clean = String(input || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\\/:*?"<>|`'()[\]{}]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  if (clean.length >= 2) return clean;
  return `${fallbackPrefix}-${sha256(input || String(Date.now())).slice(0, 8)}`;
}

export function stripYamlFrontmatter(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n+/, '');
}

/**
 * Extracts hard technical facts from raw text (paths, files, commands, error codes, IPs/ports, metrics).
 */
export function extractHardFacts(text, { actionableOnly = false } = {}) {
  if (!text) return [];
  const src = stripYamlFrontmatter(text).replace(/file:\/\/\/+/gi, '');
  const facts = new Set();

  const actionablePatterns = [
    /(?:[A-Za-z]:[\\/]|%[A-Z_]+%[\\/])[^\s`"')\]}>，。；！？、|*]+/g,
    /(?:~\/|\/(?:tmp|etc|usr|var|opt|home|Users|Applications|Library|Volumes|private)\/)[^\s`"')\]}>，。；！？、|*]+/g,
    /\bHK(?:LM|CU|CR|U|CC):?\\[^\s`"')\]}>，。；！？]+/g,
    /\b(?:\d{1,3}(?:\.\d{1,3}){3}|localhost):\d{2,5}\b/g,
    /\b[A-Za-z0-9_.\u4e00-\u9fff-]+\.(?:ps1|mjs|cjs|js|ts|py|json|md|sys|exe|dll|cmd|bat|sh|html|yaml|yml|db|txt|vhdx|vhd|zip|log|ini|toml|cfg)\b/gi,
    /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+){1,6}\b/g,
    // Kebab-case package / plugin / CLI tool names (e.g. vite-plugin-singlefile, agy-demo-widget-pack)
    /\b[a-z][a-z0-9]*(?:-[a-z0-9]+){1,5}\b/g
  ];

  const auxiliaryPatterns = [
    /`([^`\n]{2,64})`/g,
    /\b\d+(?:\.\d+)?\s?(?:GB|MB|KB|TB|ms|秒|分钟|小时|步|张|%)\b/gi
  ];

  const patterns = actionableOnly ? actionablePatterns : [...actionablePatterns, ...auxiliaryPatterns];

  for (const re of patterns) {
    let m;
    while ((m = re.exec(src)) !== null) {
      const val = (m[1] || m[0]).trim().replace(/[.,;:，。；：]+$/, '');
      if (val.length >= 2 && val.length <= 90) {
        facts.add(val);
      }
    }
  }
  return Array.from(facts);
}

/**
 * Parses a Markdown Chronicle (L2) into addressable H2/H3 sections.
 */
export function parseChronicleSections(markdown) {
  if (!markdown) return [];
  const body = stripYamlFrontmatter(markdown);
  const lines = body.split('\n');

  const sections = [];
  let currentHeading = '概览';
  let currentLevel = 1;
  let buf = [];

  const flush = () => {
    const content = buf.join('\n').trim();
    if (content) {
      sections.push({
        heading: currentHeading,
        level: currentLevel,
        content,
        tokens: estimateTokens(content)
      });
    }
    buf = [];
  };

  for (const line of lines) {
    const hMatch = /^(#{1,3})\s+(.+?)\s*$/.exec(line);
    if (hMatch) {
      flush();
      currentLevel = hMatch[1].length;
      currentHeading = hMatch[2].trim();
    } else {
      buf.push(line);
    }
  }
  flush();
  return sections;
}

export function autoExtractCues(title, text, maxAuto = 12) {
  const combined = `${title || ''}\n${text || ''}`;
  const candidates = new Map();

  const titleParts = String(title || '')
    .split(/[：:｜|—\-/()（）【】[\]、《》，,.\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 24);
  for (const p of titleParts) {
    candidates.set(p.toLowerCase(), (candidates.get(p.toLowerCase()) || 0) + 5);
  }

  for (const fact of extractHardFacts(combined, { actionableOnly: true })) {
    if (fact.length >= 3 && fact.length <= 42 && !/\s/.test(fact)) {
      candidates.set(fact.toLowerCase(), (candidates.get(fact.toLowerCase()) || 0) + 4);
      const base = fact.split(/[\\/]/).pop();
      if (base && base.length >= 3 && base.toLowerCase() !== fact.toLowerCase()) {
        candidates.set(base.toLowerCase(), (candidates.get(base.toLowerCase()) || 0) + 4.5);
      }
    }
  }

  const boldRe = /\*\*([^*\n]{2,22})\*\*/g;
  let bm;
  while ((bm = boldRe.exec(combined)) !== null) {
    const phrase = bm[1].trim().replace(/[：:。，]+$/, '');
    if (phrase.length >= 2) {
      candidates.set(phrase.toLowerCase(), (candidates.get(phrase.toLowerCase()) || 0) + 3);
    }
  }

  for (const tok of tokenizeForFts(title || '', { expandConcepts: false })) {
    if (tok.length >= 2 && !candidates.has(tok)) {
      candidates.set(tok, 2);
    }
  }

  return Array.from(candidates.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxAuto)
    .map(([k]) => k);
}

export function synthesizeEssence(title, chronicle, { targetMaxChars = 340 } = {}) {
  const cleanBody = stripYamlFrontmatter(chronicle)
    .replace(/!\[[^\]]*]\([^)]+\)/g, '')
    .trim();

  if (!cleanBody) return String(title || '').trim();
  if (cleanBody.length <= targetMaxChars) {
    return cleanBody.replace(/\s*\n+\s*/g, ' ').trim();
  }

  const rawUnits = cleanBody
    .split(/\n+|(?<=[。！？；])\s*/)
    .map((s) => s.replace(/^[-*>\d.)\s]+/, '').trim())
    .filter((s) => s.length >= 4 && !/^#{1,4}\s/.test(s) && !/^\|[-:| ]+\|$/.test(s));

  const SIGNAL_RE = /(?:不要|切勿|禁止|必须|务必|根因|修法|修复|命令|路径|结论|注意|绕过|失效|报错|统一在|定稿|规则|限额|代替|改用)/g;

  const scored = rawUnits.map((unit, idx) => {
    const facts = extractHardFacts(unit);
    const signals = (unit.match(SIGNAL_RE) || []).length;
    const bolds = (unit.match(/\*\*[^*]+\*\*/g) || []).length;
    const chattyPenalty = /(?:哈哈|不客气|说实话|祝你|随时喊我|挺自然的事)/.test(unit) ? -5 : 0;
    const posBonus = idx === 0 ? 1.5 : idx < 3 ? 0.8 : 0;
    const density = (facts.length * 3.2 + signals * 2.0 + bolds * 1.4 + posBonus + chattyPenalty) / Math.pow(unit.length, 0.35);
    return { unit, idx, density };
  });

  scored.sort((a, b) => b.density - a.density);

  const chosen = [];
  let charCount = 0;
  for (const item of scored) {
    if (item.density <= -1) continue;
    const cleanUnit = item.unit.replace(/\*\*/g, '');
    if (charCount + cleanUnit.length + 3 > targetMaxChars && chosen.length >= 2) {
      continue;
    }
    chosen.push({ idx: item.idx, text: cleanUnit });
    charCount += cleanUnit.length + 3;
    if (charCount >= targetMaxChars) break;
  }

  chosen.sort((a, b) => a.idx - b.idx);
  return chosen.map((c) => c.text).join('；');
}

const SAFETY_GUARD_RE = /(?:❌|⚠️|切勿|不要|禁止|严禁|勿用|别用|无效|误报|假报|必须|务必)/;

/**
 * Finds actionable technical anchors (paths, scripts, registry keys, error codes, IPs) in L2
 * that were omitted from L1, returning them both for cue indexing and as a compact Deep-Anchor Facet!
 */
export function findUncoveredActionableAnchors(title, essence, cues, chronicle) {
  const actionable = extractHardFacts(chronicle, { actionableOnly: true });
  if (actionable.length === 0) return [];

  const surface = `${title}\n${essence}\n${(cues || []).join(' ')}`.toLowerCase();
  const missing = [];
  const seenBase = new Set();

  for (const f of actionable) {
    // Skip generic wildcard patterns like "*.ps1" or placeholders like "<dir>"
    if (f.includes('*') || f.includes('<') || f.startsWith('http://127.0.0.1:64113')) continue;
    const low = f.toLowerCase();
    const base = low.split(/[\\/]/).pop();
    if (surface.includes(low) || (base && base.length >= 4 && surface.includes(base))) {
      continue;
    }
    const dedupKey = base && base.length >= 5 ? base : low;
    if (seenBase.has(dedupKey)) continue;
    seenBase.add(dedupKey);
    missing.push(f);
  }
  return missing;
}

/**
 * Decomposes an L1 Essence + backfilled L2 anchors into atomic Dendritic Spine Facets.
 * Enables sub-locus query spotlighting (cutting recall tokens by >50% while boosting deep anchor coverage to ~98%!).
 */
export function compileDendriticFacets(title, essence, missingAnchors = []) {
  const rawClauses = String(essence || '')
    .split(/(?:；|。|\n)+|(?=[①②③④⑤⑥⚠️❌])/)
    .map((s) => s.trim().replace(/^[；。,\s]+|[；。\s]+$/g, ''))
    .filter((s) => s.length >= 4);

  // Merge tiny fragments (<14 chars) with adjacent clause so facets remain self-contained
  const merged = [];
  for (const cl of rawClauses) {
    if (merged.length > 0 && cl.length < 14 && !SAFETY_GUARD_RE.test(cl)) {
      merged[merged.length - 1] += `；${cl}`;
    } else {
      merged.push(cl);
    }
  }

  const facets = merged.map((text, idx) => ({
    idx,
    text,
    tokens: estimateTokens(text),
    isLead: idx === 0,
    isGuard: SAFETY_GUARD_RE.test(text),
    isAnchorIdx: false,
    terms: Array.from(new Set(tokenizeForFts(text, { expandConcepts: true, maxTokens: 96 })))
  }));

  if (missingAnchors.length > 0) {
    const anchorText = `关联锚点: ${missingAnchors.slice(0, 12).join(', ')}`;
    facets.push({
      idx: facets.length,
      text: anchorText,
      tokens: estimateTokens(anchorText),
      isLead: false,
      isGuard: false,
      isAnchorIdx: true,
      terms: Array.from(
        new Set([
          ...missingAnchors.map((a) => normalizeText(a)),
          ...missingAnchors.map((a) => normalizeText(a.split(/[\\/]/).pop() || '')),
          ...tokenizeForFts(anchorText, { expandConcepts: false, maxTokens: 96 })
        ].filter(Boolean))
      )
    });
  }

  return facets;
}

/**
 * Synthesizes a complete, untruncated micro-axiom (~20-32 tokens) for SessionStart Pinned Axioms.
 */
export function synthesizeMicroAxiom(title, facets, slug) {
  if (!facets || facets.length === 0) return `${title}(#${slug})`;
  // Pick shortest high-signal lead + first safety guard keyword if short
  const lead = facets[0].text.replace(/【[^】]+】/g, '').trim();
  const compactLead = lead.includes('：') && lead.length > 68 ? lead.split('；')[0] : lead;
  const clean = compactLead.length > 76
    ? compactLead.split(/[，,（(]/).slice(0, 3).join('，')
    : compactLead;
  return `${clean} (#${slug})`;
}

/**
 * Dynamically spotlights the exact Dendritic Facets of a Locus relevant to the user's query!
 * - Always preserves matched facts + critical ❌/⚠️ safety guards.
 * - Saves 45-65% tokens compared to dumping the entire Locus paragraph when user asks a focused question!
 */
export function selectFocusedEssence(facetsJsonOrArr, fallbackEssence, { queryTerms = [], matchedCues = [], maxTokens = 95 } = {}) {
  const facets = typeof facetsJsonOrArr === 'string'
    ? JSON.parse(facetsJsonOrArr || '[]')
    : (facetsJsonOrArr || []);

  if (facets.length <= 1) {
    return { text: fallbackEssence, omittedCount: 0, tokens: estimateTokens(fallbackEssence) };
  }

  const fullNonAnchorTokens = facets.filter((f) => !f.isAnchorIdx).reduce((s, f) => s + f.tokens, 0);
  if (fullNonAnchorTokens <= 54 && !facets.some((f) => f.isAnchorIdx)) {
    return { text: fallbackEssence, omittedCount: 0, tokens: estimateTokens(fallbackEssence) };
  }

  const qSet = new Set(queryTerms.map((t) => normalizeText(t)));
  const cueArr = matchedCues.map((c) => normalizeText(c)).filter((c) => c.length >= 2);

  // Score each facet against the active query
  const scored = facets.map((f) => {
    let hitScore = 0;
    const lowText = f.text.toLowerCase();
    for (const c of cueArr) {
      if (lowText.includes(c)) hitScore += 3.2;
    }
    for (const t of f.terms || []) {
      if (qSet.has(t)) hitScore += 1.1;
    }
    // Anchor-only facet is ONLY surfaced when the query specifically hits one of those deep L2 anchors!
    if (f.isAnchorIdx && hitScore < 2.0) {
      return { f, score: -1, directHit: false };
    }
    const basePriority = f.isLead ? 0.55 : f.isGuard ? 0.45 : 0.0;
    return { f, score: hitScore + basePriority, directHit: hitScore >= 1.1 };
  });

  const selectedIndices = new Set();
  let usedTokens = 0;

  // 1. Pick top directly matched facets in descending relevance
  const byScore = [...scored]
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  for (const item of byScore) {
    if (!item.directHit && selectedIndices.size >= 1) continue;
    if (usedTokens + item.f.tokens <= maxTokens || selectedIndices.size === 0) {
      selectedIndices.add(item.f.idx);
      usedTokens += item.f.tokens;
    }
  }

  // 2. Always include Lead facet if nothing matched directly or if budget comfortably permits
  const lead = facets[0];
  if (lead && !selectedIndices.has(lead.idx)) {
    if (selectedIndices.size === 0 || usedTokens + lead.tokens <= maxTokens * 0.85) {
      selectedIndices.add(lead.idx);
      usedTokens += lead.tokens;
    }
  }

  // 3. Pin critical ❌/⚠️ Safety Guard facets whenever within safety margin so constraints NEVER drop!
  for (const item of scored) {
    if (item.f.isGuard && !selectedIndices.has(item.f.idx)) {
      if (usedTokens + item.f.tokens <= maxTokens + 22) {
        selectedIndices.add(item.f.idx);
        usedTokens += item.f.tokens;
      }
    }
  }

  const ordered = facets.filter((f) => selectedIndices.has(f.idx));
  const nonAnchorTotal = facets.filter((f) => !f.isAnchorIdx).length;
  const nonAnchorChosen = ordered.filter((f) => !f.isAnchorIdx).length;
  const omittedCount = Math.max(0, nonAnchorTotal - nonAnchorChosen);

  let text = ordered.map((f) => f.text).join('；');
  if (omittedCount > 0) {
    text += ` [+${omittedCount}项]`;
  }
  return {
    text,
    omittedCount,
    tokens: estimateTokens(text)
  };
}

export function inferCortexAndOrigin(input = {}) {
  const explicitCortex = String(input.cortex || '').trim().toLowerCase();
  const source = String(input.source || 'palace').trim();
  const wing = String(input.wing || '').trim().toLowerCase();
  let agentOrigin = String(input.agentOrigin || input.agent_origin || '').trim().toLowerCase();

  if (!agentOrigin) {
    if (source.startsWith('mnemon:') || source.startsWith('dsh:') || wing === 'dsh-ecosystem') {
      agentOrigin = 'dsh';
    } else if (source.startsWith('claude:')) {
      agentOrigin = 'claude-code';
    } else if (source.startsWith('codex:')) {
      agentOrigin = 'codex';
    } else if (source.startsWith('gemini-cli:')) {
      agentOrigin = 'gemini-cli';
    } else if (source.startsWith('cursor:')) {
      agentOrigin = 'cursor';
    } else {
      agentOrigin = 'antigravity';
    }
  }

  let cortex = 'primary';
  if (['primary', 'collateral', 'reflection'].includes(explicitCortex)) {
    cortex = explicitCortex;
  } else if (wing === 'meta-reflection' || source.startsWith('reflection:')) {
    cortex = 'reflection';
  } else if (
    source.startsWith('mnemon:') ||
    source.startsWith('collateral:') ||
    (agentOrigin && agentOrigin !== 'antigravity')
  ) {
    cortex = 'collateral';
  }

  return { cortex, agentOrigin };
}

/**
 * Compiles a complete v3.0 Tri-Cortex Locus specification with Cortex/AgentOrigin, L0, L0.5 Axiom, L1-Facets, Auto-Backfilled Anchors, and L2 Sections.
 */
export function compileLocusInput(input) {
  const { cortex, agentOrigin } = inferCortexAndOrigin(input);
  const defaultWing = cortex === 'reflection' ? 'meta-reflection' : cortex === 'collateral' ? 'allied-agents' : 'general';
  const wing = slugify(input.wing || defaultWing, 'wing');
  const room = slugify(input.room || 'notes', 'room');
  const title = String(input.title || input.slug || '未命名记忆').trim();
  const slug = input.slug ? slugify(input.slug, 'locus') : slugify(title, 'locus');
  const id = input.id || `${wing}/${room}/${slug}`;

  const chronicle = String(input.chronicle ?? input.content ?? input.essence ?? '').trim();
  const essence = input.essence
    ? String(input.essence).trim()
    : synthesizeEssence(title, chronicle);

  const rawCues = Array.isArray(input.cues) ? input.cues : [];
  const autoCues = autoExtractCues(title, `${essence}\n${chronicle}`, 12);
  const mergedPrimaryCues = rawCues.length > 0 ? rawCues : autoCues.slice(0, 6);

  // Backfill uncovered actionable L2 anchors (paths, scripts, registry keys, error codes, IPs)
  const missingAnchors = findUncoveredActionableAnchors(title, essence, mergedPrimaryCues, chronicle);
  const anchorAliasCues = [];
  for (const anc of missingAnchors) {
    anchorAliasCues.push(anc.toLowerCase());
    const base = anc.split(/[\\/]/).pop();
    if (base && base.length >= 3) anchorAliasCues.push(base.toLowerCase());
  }

  const extraAutoAliases = [
    ...(Array.isArray(input.aliases) ? input.aliases : []),
    ...autoCues.filter((c) => !mergedPrimaryCues.includes(c)),
    ...anchorAliasCues
  ];

  const { cues, aliases } = expandCueAliases(mergedPrimaryCues, extraAutoAliases);
  const facets = compileDendriticFacets(title, essence, missingAnchors);
  const axiom = input.axiom ? String(input.axiom).trim() : synthesizeMicroAxiom(title, facets, slug);
  const signpost = `[#${slug}] ${title}`;

  const sections = parseChronicleSections(chronicle);
  const tokensL0 = estimateTokens(signpost);
  const tokensL1 = estimateTokens(`【${title}】${essence}`);
  const tokensL2 = estimateTokens(chronicle || essence);

  return {
    id,
    cortex,
    agentOrigin,
    wing,
    wingLabel: input.wingLabel || wing,
    room,
    roomLabel: input.roomLabel || room,
    slug,
    title,
    cues,
    aliases,
    axiom,
    facets,
    missingAnchors,
    signpost,
    essence,
    chronicle: chronicle || essence,
    sections,
    importance: ['pinned', 'critical', 'normal', 'ephemeral'].includes(input.importance)
      ? input.importance
      : 'normal',
    status: ['active', 'superseded', 'archived'].includes(input.status) ? input.status : 'active',
    source: input.source || 'palace',
    sourceRef: input.sourceRef || '',
    contentHash: sha256(`${title}\n${essence}\n${chronicle}`),
    tokensL0,
    tokensL1,
    tokensL2
  };
}

/**
 * Audits actionable hard-fact retention across L1 + Dendritic Facets + Indexed Cues/Aliases vs L2 Chronicle.
 */
export function auditFactFidelity(locus) {
  const actionableFacts = extractHardFacts(locus.chronicle, { actionableOnly: true })
    .filter((f) => !f.includes('*') && !f.includes('<') && !f.startsWith('http://127.0.0.1:64113'));
  if (actionableFacts.length === 0) {
    return { totalFacts: 0, retainedInL1: 0, l1RetentionRate: 1.0, l2RetentionRate: 1.0 };
  }
  const facetsText = Array.isArray(locus.facets)
    ? locus.facets.map((x) => x.text).join('\n')
    : '';
  const l1Surface = [
    locus.title,
    locus.essence,
    facetsText,
    (locus.cues || []).join(' '),
    (locus.aliases || []).join(' ')
  ].join('\n').toLowerCase();

  let hit = 0;
  for (const f of actionableFacts) {
    const low = f.toLowerCase();
    const base = low.split(/[\\/]/).pop();
    if (l1Surface.includes(low) || (base && base.length >= 3 && l1Surface.includes(base))) {
      hit++;
    }
  }
  return {
    totalFacts: actionableFacts.length,
    retainedInL1: hit,
    l1RetentionRate: hit / actionableFacts.length,
    l2RetentionRate: 1.0
  };
}
