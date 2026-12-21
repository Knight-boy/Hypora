# 版本备份设计

日期：2026-12-21

目前保存是“原子覆盖”：写坏了或误改后，磁盘上只剩最新内容。本批在每次覆盖已有文件前保留一份旧版本，并提供查看与恢复入口。恢复只把旧内容放回标签（标记未保存），不直接覆盖磁盘。

## 意图

误保存、误删改之后还能找回上一版内容；不改变正常保存的速度与语义，也不让备份无限增长。

## 范围

1. **保存前备份**：成功覆盖已有文件前，把磁盘上的旧内容写入版本库；首次创建文件不备份。
2. **去重**：与最近一份备份内容相同则跳过，避免自动保存产生大量重复版本。
3. **保留策略**：每个文件最多保留 20 份，超出删除最旧的。
4. **版本库位置**：`userData/versions/<文件名>-<路径哈希>/`，含 `meta.json`（原路径）与按时间命名的 `.md` 文件；内容按原编码/换行符写回。
5. **查看与恢复**：
   - 标签右键菜单“历史版本…”（仅有文件路径的标签）。
   - 弹窗列出时间、大小；选中后预览内容；可“恢复”（载入当前标签并标记未保存）、“在文件夹中显示”、关闭。
   - 空列表显示“暂无历史版本”。

## 非目标（本批不做）

- 自动定时快照（只在保存前备份）。
- 版本差异对比、命名/收藏版本、跨文件搜索。
- 在应用内删除单个版本（交给资源管理器）。
- 恢复时自动写盘（用户确认后自行保存）。
- 与 Git 集成。

## 反面目标

- 备份失败导致保存失败（备份是尽力而为，失败只记录日志）。
- 备份文件被当成用户笔记显示在文件树里（它在 userData 下）。
- 版本文件按 UTF-8 重新编码，丢失原 BOM/CRLF。
- 恢复后标签仍是“已保存”，用户以为磁盘已更新。
- 同一内容反复备份，或版本库无限增长。
- 路径哈希冲突导致不同文件的版本混在一起（保留可读文件名 + 足够长的哈希）。

## 1. 版本库与纯逻辑

`src/main/lib/versionStore.ts`：

```ts
export function versionDirName(filePath: string): string   // `${safeBaseName}-${sha1(normalizedLowerPath).slice(0,16)}`
export function parseVersionTimestamp(name: string): number | null  // `<epochMs>-<random>.md`
export function selectExpiredVersions(names: string[], keep: number): string[]  // 按时间倒序保留 keep 个，返回其余
```

- `safeBaseName`：去掉扩展名与非法字符，限制长度（如 40）。
- 文件名：`${Date.now()}-${randomUUID().slice(0, 8)}.md`。
- `selectExpiredVersions`：忽略无法解析时间的文件；只处理 `.md`。

## 2. 主进程写入

- `documentFile.writeDocumentFile` 增加可选回调 `onBeforeReplace?: (previous: DocumentSnapshot) => Promise<void>`：在冲突检查之后、写临时文件之前，用刚读到的磁盘内容调用（没有读过时先读一次）。
- `documents.ts` 注册处理器时传入：`(previous) => backupVersion(filePath, previous)`。
- `src/main/versions.ts`：
  - `backupVersion(filePath, snapshot)`：读目录最近一份备份内容，相同则跳过；否则原子写入新版本与 `meta.json`，再按保留策略清理。
  - 失败只 `console.error`，绝不阻塞保存。
- IPC：
  - `versions:list` `(filePath)` → `{ ok: true; versions: { id: string; savedAt: number; size: number }[] } | { ok: false; message }`
  - `versions:read` `(filePath, id)` → `{ ok: true; content: string; savedAt: number } | { ok: false; message }`
  - `versions:reveal` `(filePath, id)` → `{ ok: true } | { ok: false; message }`
  - id 必须匹配版本文件名格式，防止路径穿越。

## 3. 渲染进程

- 标签右键菜单增加“历史版本…”，调用 `useDocument.openVersionHistory(tabId)`。
- `useDocument` 新增状态：`versionDialog: { tabId: string; filePath: string } | null`、`versionEntries`、`versionPreview`、`versionBusy`。
- `VersionDialog` 组件：列表 + 预览 + 恢复/显示/关闭；按 Esc 或点击遮罩关闭。
- 恢复：`replaceContent`（新 editorKey、`dirty: true`、`savedMarkdown`/`diskBaseline` 保持当前磁盘基线）并 `mountTab`，然后关闭弹窗；提示“已载入历史版本，保存后才会写入磁盘”。

## 4. 测试与验证

- 单元测试（Vitest）：
  - `versionDirName`：大小写/分隔符稳定、非法字符清理、不同路径不同。
  - `parseVersionTimestamp`：合法/非法。
  - `selectExpiredVersions`：保留最新 N、忽略非法文件、N 为 0。
- 端到端（Playwright）：
  - 编辑并保存两次，打开历史版本能看到上一版内容；恢复后正文变成旧内容且标题带未保存标记；再保存后磁盘为旧内容（且新版本又产生一份备份）。
  - 首次创建的新文件保存后没有历史版本。
  - 空历史时显示提示。
- 构建与打包：`npm run build`、`npm test`、全量 `npx playwright test`、`npm run dist`，并对打包版做“保存两次 → 恢复旧版本”冒烟。

## 风险与缓释

- **备份拖慢保存**：备份是同一磁盘上的小文件写入 + 一次目录读取（用于去重）；20 份上限控制空间。失败的备份不影响保存结果。
- **编码**：备份使用原文件的 encoding/lineEnding 重新编码，保持 BOM/CRLF。
- **并发保存**：主进程恢复写入队列之外，备份在同一保存流程内串行完成；版本目录操作按文件哈希隔离。
- **路径隐私**：`meta.json` 只存在本机 userData 下。
