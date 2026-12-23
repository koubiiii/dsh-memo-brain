// Self-Contained Public Windows & Developer Engineering Corpus for CI & Reproducible Benchmarks
// Zero external files or personal data — runs cleanly on any Windows / Linux / macOS machine or GitHub Actions runner.

export const PUBLIC_BENCH_LOCI = [
  {
    wing: 'system-ops',
    room: 'windows-storage',
    roomLabel: 'Windows 磁盘与目录室',
    slug: 'windows-junction-migration-protocol',
    title: 'Windows 应用数据无损跨盘迁移（robocopy + mklink /J）标准规程',
    importance: 'critical',
    cues: ['c盘清理', 'mklink', 'robocopy', '软链接', '目录联接', '跨盘迁移'],
    essence: '迁移 C 盘大型目录四步：①退出目标软件全部后台进程；②执行 `robocopy "<Src>" "<Dst>" /E /COPYALL /XJ` 镜像复制；③重命名原目录为 `.bak` 后执行 `cmd /c mklink /J "<Src>" "<Dst>"` 建立 NTFS 目录联接；④验证读写正常后删 `.bak`。❌ 严禁在进程占用时直接覆盖。',
    chronicle: `# Windows 目录联接（Junction）跨盘迁移实测

## 执行步骤
1. 使用 \`Get-Process\` 确认关联进程已退出。
2. 执行镜像同步脚本 \`migrate-junction.ps1\`（内部调用 \`robocopy /E /COPYALL /XJ /R:2 /W:2\`）。
3. 建立联接并校验重解析点属性（\`ReparsePoint\`）。

## 回滚方案
若目标盘符变更导致联接失效，执行 \`cmd /c rmdir "<Src>"\`（仅移除联接点本身，切勿加 \`/S\` 以免误删目标数据）并将 \`.bak\` 改回原名。`
  },
  {
    wing: 'system-ops',
    room: 'windows-storage',
    roomLabel: 'Windows 磁盘与目录室',
    slug: 'windows-hiberfil-and-pagefile-governance',
    title: 'Windows 休眠文件（hiberfil.sys）限制与虚拟内存（pagefile.sys）跨盘迁移',
    importance: 'normal',
    cues: ['hiberfil.sys', 'pagefile.sys', '休眠文件', '虚拟内存', 'PagingFiles', 'powercfg'],
    essence: '①`C:\\hiberfil.sys` 受 Windows Boot Manager 内核限制必须位于系统启动分区，不可跨盘移动；仅能管理员 `powercfg /h off` 关闭或 `powercfg /h /type reduced` 减半。②`C:\\pagefile.sys` 可跨盘迁移：修改注册表 `HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management` 下 `PagingFiles` 为 `@("D:\\pagefile.sys 0 0")`，重启生效。',
    chronicle: `# 休眠文件与分页文件空间治理

- 图形界面入口：\`SystemPropertiesPerformance.exe\` → 高级 → 虚拟内存。
- 若需保留蓝屏内核小型转储（Minidump），可在 C 盘保留 \`1024 1024\` MB 分页文件，其余迁至数据盘。`
  },
  {
    wing: 'system-ops',
    room: 'powershell-sandbox',
    roomLabel: 'PowerShell 与沙箱排障室',
    slug: 'windows-low-integrity-acl-and-utf8-bom',
    title: 'Windows Low 完整性沙箱写入被拒三层根因（ACL + 完整性级别 + UTF-8 BOM）',
    importance: 'critical',
    cues: ['Low Mandatory Level', 'setintegritylevel', 'WRITE_OWNER', 'icacls', 'UTF-8 with BOM', 'powershell 5.1', 'Permission denied'],
    essence: 'Low 完整性沙箱改写旧文件报 `Permission denied` 根因：①旧文件为 Medium 完整性，强制完整性策略（MIC）优先于 DACL 拦截写入；②目录继承被关闭；③缺 `WRITE_OWNER` 致 `icacls /setintegritylevel` 静默跳过。修法：备份 DACL 至 `acl-recovery-kit` → `icacls <dir> /inheritance:e` → `icacls <dir> /setintegritylevel (OI)(CI)Low`。⚠️Windows PowerShell 5.1 含中文 `.ps1` 必须保存为 **UTF-8 with BOM (`EF BB BF`)**，否则按 ANSI 代码页解析会报假语法错误。',
    chronicle: `# 受限沙箱文件写入被拒与 PowerShell 5.1 编码排障

## 故障症状
在受限沙箱（Low Mandatory Level）中新建文件正常，但对早期中等完整性会话创建的既有文件执行原地改写或追加时均返回 \`Permission denied\`，且 \`icacls /setintegritylevel\` 显示处理 0 个文件。

## 诊断与修复
1. 运行 \`whoami /groups\` 核对当前会话完整性标签与目标目录 Mandatory Label。
2. 执行备份脚本 \`backup-dacl-state.ps1\` 将原始 SDDL 与所有者信息落盘备份至 \`acl-recovery-kit\` 目录。
3. 依次执行 \`icacls <dir> /inheritance:e\` 与 \`icacls <dir> /setintegritylevel (OI)(CI)Low\` 恢复低完整性可写权限。
4. 对所有含中文的 \`.ps1\` 脚本补充 3 字节 UTF-8 BOM 头（\`EF BB BF\`），消除 PowerShell 5.1 ANSI 误解析导致的假语法报错。

## 回滚步骤
执行 \`icacls <file> /setintegritylevel Medium\` 并通过 \`icacls <dir> /restore dacl-snapshot.txt\` 恢复原始权限表。`
  },
  {
    wing: 'system-ops',
    room: 'windows-storage',
    roomLabel: 'Windows 磁盘与目录室',
    slug: 'windows-shell-extension-bho-uninstall',
    title: 'Windows 顽固软件深度卸载：重启 Explorer 释放外壳扩展 DLL 与残余服务清理',
    importance: 'normal',
    cues: ['外壳扩展', 'ShellIconOverlayIdentifiers', 'PendingFileRenameOperations', 'Stop-Process explorer', 'sc delete'],
    essence: '卸载软件后目录仍锁死删不掉的常见根因是 Explorer 加载了右键/图标覆盖外壳扩展 DLL：①查 `HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\ShellIconOverlayIdentifiers` 定位 CLSID；②`Stop-Process -Name explorer` 释放句柄后立即删残留 DLL 并以普通用户拉起 `explorer.exe`；③检查 `PendingFileRenameOperations` 与 `sc delete` 清理孤立内核驱动（如 `LegacyFilter_old.sys` 受保护时留待重启清理，❌ 切勿强改 `System32\\drivers` ACL）。',
    chronicle: `# Windows 外壳扩展锁死与驱动残留深度清理手册

- 受限会话禁调 \`Get-CimInstance Win32_Service\` 时改用 \`sc.exe query\`；查磁盘剩余容量改用 \`[System.IO.DriveInfo]::GetDrives()\`。
- 辅助清理脚本：\`clean-shell-overlay.ps1\`、\`purge-orphan-service.ps1\`。`
  },
  {
    wing: 'code-architecture',
    room: 'toolchain-deps',
    roomLabel: '工具链与依赖室',
    slug: 'pnpm-unexpected-store-cross-drive-fix',
    title: '跨盘迁移项目后 ERR_PNPM_UNEXPECTED_STORE 修复与 Windows 网络校验准则',
    importance: 'critical',
    cues: ['ERR_PNPM_UNEXPECTED_STORE', '.pnpm-store', 'modules.yaml', 'SEC_E_NO_CREDENTIALS', 'schannel'],
    essence: '目录跨盘迁移后装包报 `ERR_PNPM_UNEXPECTED_STORE` 根因：`node_modules/.modules.yaml` 仍指向旧盘符 store 路径，与新盘默认 `.pnpm-store/v11` 不一致。修法：`robocopy /E` 备份 `node_modules` → 在项目根执行 `pnpm install` 重建硬链接 → 验证无误删备份。⚠️Windows 自带 `curl.exe` 走 schannel 偶报 `SEC_E_NO_CREDENTIALS`，判定 npm 连通性一律用 `node -e "fetch(...)"`。',
    chronicle: `# pnpm 跨盘存储不一致与包管理排障

- 相关配置键：\`storeDir\` 与 \`virtualStoreDir\`（位于 \`node_modules/.modules.yaml\`）。
- 示例复现包：\`agy-demo-widget-pack\` 安装后需刷新宿主面板方可加载前端视图。`
  },
  {
    wing: 'code-architecture',
    room: 'sqlite-storage',
    roomLabel: 'SQLite 与存储引擎室',
    slug: 'node24-sqlite-wal-fts5-concurrency',
    title: 'Node.js 22.5+/24 原生 node:sqlite WAL 并发配置与中文双粒度 FTS5 规范',
    importance: 'pinned',
    axiom: 'node:sqlite必开WAL+busy_timeout=3500;中文检索禁用裸trigram(漏2字词),须用双粒度分词+unicode61(#node24-sqlite-wal-fts5-concurrency)',
    cues: ['node:sqlite', 'DatabaseSync', 'PRAGMA journal_mode', 'busy_timeout', 'trigram', 'unicode61'],
    essence: '使用 Node 原生 `node:sqlite` (`DatabaseSync`) 多进程读写同一库时必须开启 `PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3500;`。❌ 标准 FTS5 `trigram` 无法索引 `<3` 字符的中文二字核心词（如“软链”、“权限”、“休眠”）；✅ 必须采用 CJK 2-gram/3-gram + 技术标识符双粒度预分词配合 `unicode61`。',
    chronicle: `# Node 原生 SQLite 零依赖高并发检索最佳实践

- 预编译高频查询 \`db.prepare(...)\` 并驻留复用，避免在热循环中重复编译动态 SQL。`
  },
  {
    wing: 'automation-ops',
    room: 'browser-desktop',
    roomLabel: '浏览器与桌面自动化室',
    slug: 'cdp-vs-uiautomation-division-rule',
    title: 'Windows 桌面自动化铁律：浏览器内部走 CDP，原生 Win32/UWP 走 UIAutomation',
    importance: 'critical',
    cues: ['POLICY_DENIED', 'ValuePattern', 'ShowWindow', 'SendKeys', 'UIAutomation', 'CDP'],
    essence: '①Chromium/Edge 浏览器页面内填表与点击一律走 CDP 调试端口（❌ 切勿对浏览器输入框用 UIAutomation `ad_type`，因无 `ValuePattern` 必报 `POLICY_DENIED` 且丢焦点）；②原生 Win32/UWP 窗口才走 UIAutomation；③`SendKeys` 中 `%` 代表 Alt 键，含中文或特殊字符文本必须通过剪贴板粘贴；④涉及删除/支付/发送的不可逆按钮未经用户确认严禁自动点击。',
    chronicle: `# 浏览器 CDP 与原生桌面 UIAutomation 协同规范

- 最小化窗口先调 Win32 \`ShowWindow(hwnd, SW_RESTORE)\` 还原再截图或拾取坐标。`
  },
  {
    wing: 'automation-ops',
    room: 'browser-desktop',
    roomLabel: '浏览器与桌面自动化室',
    slug: 'ui-tree-cli-wrapper-token-saver',
    title: 'UI 自动化省 Token 包装器：CLI 摘要输出替代全量无障碍树灌入上下文',
    importance: 'critical',
    cues: ['省token', '省流', 'ui-snap-wrapper.mjs', '无障碍树'],
    essence: '❌ 不要在多步自动化中直接连调返回完整无障碍树 JSON 的工具（单次耗 2k~4k tokens 且占多轮往返）。✅ 改用本地脚本 `ui-snap-wrapper.mjs` 将全量树缓存至 `%TEMP%\\ui-tree-cache.json`，终端仅回显匹配的 5~10 行控件坐标摘要，并在单条脚本内串联连续动作。',
    chronicle: `# 桌面自动化上下文省流包装模式

- 实测可将 6~8 轮工具往返压缩为 1 轮，单任务节省 80% 以上上下文 Token。`
  },
  {
    wing: 'automation-ops',
    room: 'network-dns',
    roomLabel: '网络与 DNS 排障室',
    slug: 'node-dead-dns-ip-pinning-preload',
    title: 'Node 脚本遭遇污染/死 IP 导致 ConnectTimeout 的 --require 预加载钉死方案',
    importance: 'normal',
    cues: ['ConnectTimeout', 'fetch failed', 'dns-pin-preload.cjs', 'NODE_OPTIONS', 'dns.lookup'],
    essence: '当特定 API 子域名偶发解析到死 IP 导致 Node `fetch failed / ConnectTimeout`（而主站仍通）时：编写 `dns-pin-preload.cjs` 覆写 `dns.lookup` 将目标域名钉死到已验证连通的可用 IP，运行前设置 `NODE_OPTIONS="--require ./dns-pin-preload.cjs"` 即可零侵入修复。⚠️注意区分网络超时与本地凭据文件损坏误报。',
    chronicle: `# Node.js 运行时 DNS 覆写排障记录

- 无需管理员权限修改 \`C:\\Windows\\System32\\drivers\\etc\\hosts\`，仅作用于当前子进程树。`
  },
  {
    wing: 'domain-prefs',
    room: 'security-boundaries',
    roomLabel: '安全边界与远程接入室',
    slug: 'remote-im-bridge-isolation-policy',
    title: '外部聊天软件桥接本机高权限 Agent 的四项硬隔离安全准则',
    importance: 'critical',
    cues: ['远程控制', '聊天机器人', '白名单', 'Tailscale', '二次确认', '后门风险'],
    essence: '❌ 严禁无防护地将具备本机 Shell/文件写权限的 Agent 直接暴露在公网 IM 机器人账号下。若确需远程接入必须满足：①唯一主人账号硬白名单；②删除/改注册表/装软件等高危动作在远端仅可发起申请，须本机终端二次确认；③限定独立沙箱工作目录；④优先使用 Tailscale 组网直连本地受控 Web UI。',
    chronicle: `# 远程通道接入本机 Agent 安全评估清单

- 涵盖权限逃逸、第三方协议端风控封号、云端消息中转隐私泄露与断线重连四类风险。`
  },
  {
    wing: 'agy-engineering',
    room: 'runtime-ux',
    roomLabel: '宿主机制与交互室',
    slug: 'antigravity-slash-commands-and-hook-reload',
    title: 'Antigravity 2.40 斜杠命令（/compact）富文本触发机制与 MCP 热重载注意',
    importance: 'pinned',
    axiom: '桌面端富文本框整段粘贴/compact不触发命令,须手打/从菜单点选;回合中调RefreshMcpServers仅下轮生效(#antigravity-slash-commands-and-hook-reload)',
    cues: ['/compact', '斜杠命令', 'RefreshMcpServers', 'GetAllPlugins', 'PreInvocation'],
    essence: '①Antigravity 桌面端富文本输入框直接粘贴 `/compact` 纯文本只会当普通聊天发送，必须手动键入 `/` 从弹出菜单选中 `/compact` 才会触发上下文压缩。②在当前对话回合内调用 Language Server `RefreshMcpServers` 会关闭当前回合持有的旧 stdio 句柄，新 MCP 进程将在**下一轮用户消息**自动绑定生效。',
    chronicle: `# Antigravity 2.40 插件宿主交互与生命周期细节

- Windows 下 \`hooks.json\` 命令通过 \`cmd.exe /c\` 启动，工作目录固定为插件根目录；在 \`PreInvocation\` 中对 \`invocationNum > 0\` 做 CJS 快速短路可省去 55%+ 中途钩子开销。`
  }
];

export const PUBLIC_BENCH_SYNAPSES = [
  { src: 'windows-junction-migration-protocol', dst: 'windows-hiberfil-and-pagefile-governance', rel: 'part_of', weight: 0.90, note: 'C 盘空间治理组合方案' },
  { src: 'windows-junction-migration-protocol', dst: 'pnpm-unexpected-store-cross-drive-fix', rel: 'causes', weight: 0.86, note: '跨盘迁移 Node 项目后需同步修复 pnpm store 盘符' },
  { src: 'pnpm-unexpected-store-cross-drive-fix', dst: 'node-dead-dns-ip-pinning-preload', rel: 'related_to', weight: 0.78, note: 'Windows 下 Node 网络连通性与 DNS 排查' },
  { src: 'windows-low-integrity-acl-and-utf8-bom', dst: 'windows-shell-extension-bho-uninstall', rel: 'shares_env', weight: 0.85, note: '受限沙箱下 Windows 服务/权限/脚本编码协同' },
  { src: 'cdp-vs-uiautomation-division-rule', dst: 'ui-tree-cli-wrapper-token-saver', rel: 'fixes', weight: 0.94, note: '原生 UIAutomation 必须配合摘要包装器省 80% Token' },
  { src: 'node24-sqlite-wal-fts5-concurrency', dst: 'antigravity-slash-commands-and-hook-reload', rel: 'part_of', weight: 0.84, note: 'Antigravity 高性能本地记忆插件工程基石' }
];

export function seedPublicBenchCorpus(palaceDb) {
  palaceDb.storeBatch(PUBLIC_BENCH_LOCI);
  for (const s of PUBLIC_BENCH_SYNAPSES) {
    palaceDb.linkLoci(s.src, s.dst, s.rel, s.weight, s.note);
  }
  palaceDb.getAutomaton();
}
