#!/usr/bin/env node
// One-command idempotent installer / uninstaller / doctor for DeepSeek Harness (DSH).
// Manages ONLY the `# === dsh-memo-brain MCP BEGIN ===` ... `# === dsh-memo-brain MCP END ===`
// block inside `~/.dsh/profiles/<profile>/cordis.patch.yml` (with timestamped backup).
//
// Usage:
//   node scripts/adapt-dsh.mjs install [--shared-agy] [--include-reflection] [--profile desktop] [--patch <file>] [--dry-run]
//   node scripts/adapt-dsh.mjs uninstall [--profile desktop] [--patch <file>]
//   node scripts/adapt-dsh.mjs doctor [--shared-agy] [--profile desktop] [--patch <file>]
//   node scripts/adapt-dsh.mjs print-config [--shared-agy] [--include-reflection]

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const MCP_SCRIPT = path.join(REPO_ROOT, 'src', 'mcp-server.mjs');
const BEGIN_MARK = '# === dsh-memo-brain MCP BEGIN ===';
const END_MARK = '# === dsh-memo-brain MCP END ===';

function getHomeDir() {
  if (process.platform === 'win32') {
    const d = process.env.HOMEDRIVE && process.env.HOMEPATH ? `${process.env.HOMEDRIVE}${process.env.HOMEPATH}` : '';
    return process.env.USERPROFILE || d || process.env.HOME || os.homedir();
  }
  return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) flags[a.slice(2, eq)] = a.slice(eq + 1);
      else {
        const key = a.slice(2);
        const nxt = argv[i + 1];
        if (nxt !== undefined && !nxt.startsWith('--')) {
          flags[key] = nxt;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      pos.push(a);
    }
  }
  return { cmd: pos[0] || 'doctor', flags };
}

function resolveDshHome() {
  return process.env.DSH_HOME ? path.resolve(process.env.DSH_HOME) : path.join(getHomeDir(), '.dsh');
}

function resolvePatchPath(flags) {
  if (flags.patch) return path.resolve(String(flags.patch));
  const profile = String(flags.profile || 'desktop');
  return path.join(resolveDshHome(), 'profiles', profile, 'cordis.patch.yml');
}

function resolveDshNodeExecutable() {
  const dshHome = resolveDshHome();
  const candidates = [
    path.join(dshHome, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'node', 'bin', 'node.exe'),
    path.join(dshHome, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'node', 'bin', 'node'),
    process.execPath
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return process.execPath;
}

function checkNodeSqlite(nodeBin) {
  return new Promise((resolve) => {
    const child = spawn(
      nodeBin,
      ['-e', "const s=require('node:sqlite'); const d=new s.DatabaseSync(':memory:'); d.exec(\"CREATE VIRTUAL TABLE t USING fts5(k)\"); d.close(); console.log(JSON.stringify({ok:true,node:process.version}));"],
      { windowsHide: true }
    );
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('close', (code) => {
      if (code === 0) {
        try { return resolve(JSON.parse(out.trim())); } catch {}
      }
      resolve({ ok: false, node: 'unknown', error: err.trim() || `exit ${code}` });
    });
  });
}

function buildEnvConfig(flags) {
  const sharedAgy = Boolean(flags['shared-agy']);
  const includeReflection = Boolean(flags['include-reflection']);
  if (sharedAgy) {
    const agyDb = flags['agy-db']
      ? path.resolve(String(flags['agy-db']))
      : path.join(getHomeDir(), '.gemini', 'config', 'agy-palace-data', 'palace.sqlite');
    return {
      DSH_MEMO_DB: agyDb,
      DSH_MEMO_AGENT: 'dsh',
      DSH_MEMO_DEFAULT_CORTEX: 'collateral',
      DSH_MEMO_ALLOWED_CORTICES: includeReflection ? 'primary,collateral,reflection' : 'primary,collateral',
      DSH_MEMO_WRITE_CORTICES: 'collateral',
      DSH_MEMO_HEADLESS: '1'
    };
  }
  const standaloneDb = flags.db
    ? path.resolve(String(flags.db))
    : path.join(resolveDshHome(), 'memo-brain-data', 'palace.sqlite');
  return {
    DSH_MEMO_DB: standaloneDb,
    DSH_MEMO_AGENT: 'dsh',
    DSH_MEMO_DEFAULT_CORTEX: 'primary',
    DSH_MEMO_ALLOWED_CORTICES: 'primary,collateral,reflection',
    DSH_MEMO_WRITE_CORTICES: 'primary,collateral,reflection',
    DSH_MEMO_HEADLESS: '1'
  };
}

function yamlSingleQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

function buildPatchBlock(nodeBin, envCfg, mcpScript = MCP_SCRIPT) {
  const lines = [
    BEGIN_MARK,
    '# 由 dsh-memo-brain/scripts/adapt-dsh.mjs 自动维护；删除或重装请运行 uninstall/install。',
    '- insert:',
    '    - id: mcp-dsh-memo-brain',
    "      name: '@deepseek-ai/dsh-mcp-client'",
    '      config:',
    '        serverName: memo-brain',
    '        transport: stdio',
    `        command: ${yamlSingleQuote(nodeBin)}`,
    '        args:',
    `          - ${yamlSingleQuote(mcpScript)}`,
    '        env:'
  ];
  for (const [k, v] of Object.entries(envCfg)) {
    lines.push(`          ${k}: ${yamlSingleQuote(v)}`);
  }
  lines.push('        toolCallTimeoutMs: 30000');
  lines.push(END_MARK);
  return lines.join('\n');
}

function applyManagedBlock(existingContent, newBlock) {
  const eol = existingContent.includes('\r\n') ? '\r\n' : '\n';
  const normBlock = newBlock.replace(/\r?\n/g, eol);
  const startIdx = existingContent.indexOf(BEGIN_MARK);
  const endIdx = existingContent.indexOf(END_MARK);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existingContent.slice(0, startIdx).replace(/[ \t\r\n]+$/, '');
    const after = existingContent.slice(endIdx + END_MARK.length).replace(/^[ \t\r\n]+/, '');
    const parts = [];
    if (before) parts.push(before);
    parts.push(normBlock);
    if (after) parts.push(after);
    return parts.join(`${eol}${eol}`) + eol;
  }
  const trimmed = existingContent.replace(/[ \t\r\n]+$/, '');
  return trimmed ? `${trimmed}${eol}${eol}${normBlock}${eol}` : `${normBlock}${eol}`;
}

function removeManagedBlock(existingContent) {
  const eol = existingContent.includes('\r\n') ? '\r\n' : '\n';
  const startIdx = existingContent.indexOf(BEGIN_MARK);
  const endIdx = existingContent.indexOf(END_MARK);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) return { removed: false, content: existingContent };
  const before = existingContent.slice(0, startIdx).replace(/[ \t\r\n]+$/, '');
  const after = existingContent.slice(endIdx + END_MARK.length).replace(/^[ \t\r\n]+/, '');
  const joined = [before, after].filter(Boolean).join(`${eol}${eol}`);
  return { removed: true, content: joined ? joined + eol : '' };
}

function runMcpHandshake(nodeBin, envCfg, mcpScript = MCP_SCRIPT) {
  return new Promise((resolve, reject) => {
    const child = spawn(nodeBin, [mcpScript], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...envCfg },
      windowsHide: true
    });
    let buf = '';
    let stderr = '';
    const got = new Map();
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`MCP handshake timeout (${stderr.trim()})`));
    }, 8000);
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.stdout.on('data', (d) => {
      buf += d.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          got.set(msg.id, msg);
          if (got.has(1) && got.has(2)) {
            clearTimeout(timer);
            child.kill();
            const init = got.get(1)?.result || {};
            const tools = got.get(2)?.result?.tools || [];
            resolve({
              serverName: init.serverInfo?.name,
              serverVersion: init.serverInfo?.version,
              capabilities: init.capabilities,
              tools: tools.map((t) => t.name)
            });
          }
        } catch {}
      }
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })}\n`);
  });
}

function timestampStamp() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2));
  const nodeBin = resolveDshNodeExecutable();
  const patchPath = resolvePatchPath(flags);
  const envCfg = buildEnvConfig(flags);
  const mcpScript = flags['mcp-script'] ? path.resolve(String(flags['mcp-script'])) : MCP_SCRIPT;

  if (cmd === 'print-config') {
    console.log(buildPatchBlock(nodeBin, envCfg, mcpScript));
    return;
  }

  if (cmd === 'uninstall') {
    if (!fs.existsSync(patchPath)) {
      console.log(`ℹ️ 未找到配置文件，无需卸载: ${patchPath}`);
      return;
    }
    const cur = fs.readFileSync(patchPath, 'utf8');
    const { removed, content } = removeManagedBlock(cur);
    if (!removed) {
      console.log(`ℹ️ 未在 ${patchPath} 中发现 dsh-memo-brain 区块`);
      return;
    }
    if (!flags['dry-run']) {
      const bak = `${patchPath}.memo-bak-${timestampStamp()}`;
      fs.copyFileSync(patchPath, bak);
      fs.writeFileSync(patchPath, content, 'utf8');
      console.log(`🗑️ 已移除 dsh-memo-brain MCP 区块（已备份: ${bak}）`);
    } else {
      console.log(`[dry-run] 将从 ${patchPath} 移除 dsh-memo-brain 区块`);
    }
    return;
  }

  if (cmd === 'install') {
    const sq = await checkNodeSqlite(nodeBin);
    if (!sq.ok) {
      throw new Error(`Node 运行时 (${nodeBin}) 不支持 node:sqlite + FTS5: ${sq.error}`);
    }
    const hs = await runMcpHandshake(nodeBin, envCfg, mcpScript);
    const block = buildPatchBlock(nodeBin, envCfg, mcpScript);
    const existing = fs.existsSync(patchPath) ? fs.readFileSync(patchPath, 'utf8') : '';
    const updated = applyManagedBlock(existing, block);

    if (flags['dry-run']) {
      console.log(JSON.stringify({ dryRun: true, patchPath, nodeBin, nodeVersion: sq.node, handshake: hs, block }, null, 2));
      return;
    }

    fs.mkdirSync(path.dirname(patchPath), { recursive: true });
    let bakPath = null;
    if (fs.existsSync(patchPath)) {
      bakPath = `${patchPath}.memo-bak-${timestampStamp()}`;
      fs.copyFileSync(patchPath, bakPath);
    }
    fs.writeFileSync(patchPath, updated, 'utf8');
    console.log(JSON.stringify({
      ok: true,
      mode: flags['shared-agy'] ? 'shared-agy' : 'standalone',
      patchPath,
      backupPath: bakPath,
      nodeBin,
      nodeVersion: sq.node,
      dbPath: envCfg.DSH_MEMO_DB,
      defaultCortex: envCfg.DSH_MEMO_DEFAULT_CORTEX,
      readCortices: envCfg.DSH_MEMO_ALLOWED_CORTICES,
      writeCortices: envCfg.DSH_MEMO_WRITE_CORTICES,
      handshake: hs
    }, null, 2));
    return;
  }

  if (cmd === 'doctor' || cmd === 'status') {
    const sq = await checkNodeSqlite(nodeBin);
    const patchExists = fs.existsSync(patchPath);
    const installedInPatch = patchExists && fs.readFileSync(patchPath, 'utf8').includes(BEGIN_MARK);
    const hs = sq.ok ? await runMcpHandshake(nodeBin, envCfg, mcpScript) : null;
    console.log(JSON.stringify({
      ok: sq.ok,
      dshHome: resolveDshHome(),
      patchPath,
      patchExists,
      installedInPatch,
      nodeBin,
      nodeSqlite: sq,
      dbExists: fs.existsSync(envCfg.DSH_MEMO_DB),
      envConfig: envCfg,
      handshake: hs
    }, null, 2));
    return;
  }

  throw new Error(`未知命令: ${cmd}（支持: install | uninstall | doctor | print-config）`);
}

main().catch((err) => {
  console.error(`❌ [adapt-dsh] ${err.message || err}`);
  process.exitCode = 1;
});
