# 🧠 dsh-memo-brain (`v1.0.0`)

**专为 DeepSeek Harness (DSH) 打造的零依赖空间记忆宫殿 MCP 适配器与独立记忆引擎**

基于 [koubiiii/agy-memo-brain](https://github.com/koubiiii/agy-memo-brain) 核心引擎（`Node >= 22.13` 原生 `node:sqlite` + FTS5 + 零拷贝二进制 CSR Aho-Corasick `.ac.bin` 自动机），零外部 npm 依赖、亚毫秒级检出、支持 **独立运行** 或 **与 Antigravity `agy-palace` 安全共享记忆库**。

---

## 核心特性

- **零依赖 · 原生直跑**：直接使用 DSH 内置 `node.exe`（`v24.21.0` 原生支持 `node:sqlite` + FTS5），无需编译 C++ 扩展、无需 Python/VectorDB。
- **双模式架构**：
  1. **独立模式（默认）**：记忆库落盘 `~/.dsh/memo-brain-data/palace.sqlite`，适合纯 DSH 用户开箱即用。
  2. **与 Antigravity 共享模式（`--shared-agy`）**：直连 `~/.gemini/config/agy-palace-data/palace.sqlite`，**默认严格读写隔离**：
     - DSH 写入自动绑定 `agentOrigin: 'dsh'`、`cortex: 'collateral'`（旁体记忆），**禁止越权覆盖反重力 `primary`/`reflection`**；
     - DSH 读取默认仅开放 `primary,collateral`（隔离反重力私人 `reflection` 感悟；如需开放可加 `--include-reflection`）；
     - 跨进程基于 SQLite `WAL` + `busy_timeout=8000` + `data_version` 热感知 + `.ac.bin` 随机临时文件原子重命名。
- **无头 5 工具精简协议**：自动裁剪 Antigravity 专属 `ui://` MCP App 工具（`palace_panel` / `ui_*`），仅暴露 `palace_recall`、`palace_store`、`palace_navigate`、`palace_evolve`、`palace_consolidate`，大幅节省工具 Schema Token。
- **原生 DSH 会话解析器**：内置 `src/dsh-session-adapter.mjs`，直接读取 `~/.dsh/sessions/` 下的 `.jsonl` 与多帧 `.jsonl.zstd` 会话（基于 Node 内置 `zlib.zstdDecompressSync`），自动过滤低信号闲聊并幂等增量归档。
- **安全可逆安装器**：`scripts/adapt-dsh.mjs` 自动检测 `~/.dsh`（含 NTFS Junction）、自动备份 `cordis.patch.yml`，仅维护 `# === dsh-memo-brain MCP BEGIN/END ===` 区块，绝不碰 `snowluma`、`bili-tools`、`dsh-mnemon` 等现有插件。

---

## 快速安装

### 1. 与 Antigravity `agy-palace` 共享记忆库（推荐双端用户）
```powershell
node ./scripts/adapt-dsh.mjs install --shared-agy
# 或 Windows PowerShell：
.\install.ps1 -SharedAgy
```
*(可选加 `--include-reflection` 开放 DSH 只读 `reflection` 分区。)*

### 2. 独立运行（纯 DSH 用户）
```powershell
node ./scripts/adapt-dsh.mjs install
# 或 Windows PowerShell：
.\install.ps1
```

### 3. 体检 / 卸载 / 查看配置
```powershell
node ./scripts/adapt-dsh.mjs doctor
node ./scripts/adapt-dsh.mjs print-config --shared-agy
node ./scripts/adapt-dsh.mjs uninstall
```

> 装完重启一下 DeepSeek Harness 即可加载 `memo-brain` MCP 工具。  
> **与 `dsh-mnemon` 分工建议**：继续保留 `dsh-mnemon` 管理 QQ 日常与角色人设，`dsh-memo-brain` 负责跨会话技术排障、路径台账与双端共享记忆底座。

---

## 多轮测试验证

```bash
npm run test:core   # 核心引擎回归套件（FTS5 / CSR 自动机 / 树突棘压缩 / 突触追踪）
npm run test:dsh    # DSH 适配器套件（无头5工具 / 分区读写隔离 / zstd解析 / YAML幂等 / 双进程并发压测 / DSH内置Node握手）
npm test            # 全部运行
```

## 协议与致谢

- 许可协议：[MIT](./LICENSE)
- 核心引擎派生自 [koubiiii/agy-memo-brain](https://github.com/koubiiii/agy-memo-brain)（`v3.0.0`）
