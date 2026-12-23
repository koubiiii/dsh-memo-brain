# Changelog

## v1.0.0 (2026-12-24)
- Initial release of **`dsh-memo-brain`** — DeepSeek Harness (DSH) standalone & shared-mode adaptation derived from `agy-memo-brain` (`v3.0.0`).
- Added headless 5-tool MCP server (`src/mcp-server.mjs`) with strict read/write cortex isolation (`DSH_MEMO_ALLOWED_CORTICES`, `DSH_MEMO_WRITE_CORTICES`, `DSH_MEMO_DEFAULT_CORTEX`, `DSH_MEMO_AGENT`).
- Added native DSH session parser & incremental importer (`src/dsh-session-adapter.mjs`) supporting `.jsonl` and multi-frame `.jsonl.zstd`.
- Added idempotent backup-safe `cordis.patch.yml` installer/uninstaller/doctor (`scripts/adapt-dsh.mjs`, `install.ps1`, `install.bat`).
- Hardened binary `.ac.bin` atomic rename with unique nonce and failure cleanup for concurrent dual-process access (`src/palace-db.mjs`).
- Added direct CLI (`src/memo-cli.mjs`) and multi-round verification suite (`bench/test-dsh-adapter.mjs`).
