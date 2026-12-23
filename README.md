# 🧠 dsh-memo-brain (`v1.0.0`)

**Zero-dependency Spatial Memory Palace MCP adapter & standalone memory engine for DeepSeek Harness (DSH).**

Built on the [koubiiii/agy-memo-brain](https://github.com/koubiiii/agy-memo-brain) core (`Node >= 22.13` native `node:sqlite` + FTS5 + zero-copy binary CSR Aho-Corasick `.ac.bin`). No external npm dependencies, no native compilation, sub-millisecond recall.

> 中文文档请见：[README.zh-CN.md](./README.zh-CN.md)

## Quick Start

```powershell
# Standalone DSH mode (~/.dsh/memo-brain-data/palace.sqlite)
node ./scripts/adapt-dsh.mjs install

# Shared Antigravity `agy-palace` mode (writes strictly to collateral; reads primary+collateral)
node ./scripts/adapt-dsh.mjs install --shared-agy

# Doctor / Print config / Uninstall
node ./scripts/adapt-dsh.mjs doctor
node ./scripts/adapt-dsh.mjs print-config --shared-agy
node ./scripts/adapt-dsh.mjs uninstall
```

## Key Features

- **Pure headless 5-tool MCP surface**: `palace_recall`, `palace_store`, `palace_navigate`, `palace_evolve`, `palace_consolidate` (omits Antigravity-specific `ui://` tools & `resources` capability to save prompt tokens).
- **Strict Tri-Cortex Read/Write Policy**: In shared mode, DSH writes default to `cortex: "collateral"` with `agentOrigin: "dsh"` and cannot overwrite `primary`/`reflection` or read `reflection` unless opted in (`--include-reflection`).
- **Native DSH session importer**: Reads `.jsonl` and multi-frame `.jsonl.zstd` transcripts using Node's built-in `zlib.zstdDecompressSync`.
- **Safe idempotent installer**: Automatically backs up `cordis.patch.yml` and touches only its managed `# === dsh-memo-brain MCP BEGIN/END ===` block.
- **Cross-process WAL safety**: `PRAGMA busy_timeout = 8000`, `WAL`, `data_version` coherence, and unique-temp-file atomic `.ac.bin` renames.

## Tests

```bash
npm test
```

## License

[MIT](./LICENSE) — Derived from [koubiiii/agy-memo-brain](https://github.com/koubiiii/agy-memo-brain).
