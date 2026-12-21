# 版本备份实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 每次覆盖保存前保留旧版本（每文件最多 20 份），并能从标签菜单查看与恢复。

**Architecture:** 纯命名/保留策略在 `src/main/lib/versionStore.ts`；备份与查询在 `src/main/versions.ts`；`writeDocumentFile` 通过回调把“替换前的磁盘快照”交给备份；渲染进程用 `VersionDialog` 展示并恢复。

**Tech Stack:** Electron + React + TypeScript + Vitest + Playwright。

**Spec:** `docs/superpowers/specs/2026-12-21-version-backups-design.md`

## Global Constraints

- 仅 UTF-8，保留 BOM；非 UTF-8 拒绝；“不动就不变”。
- 唯一最终用户；不丢数据优先；界面中文；代码、注释、提交英文。
- 提交前缀 `feat:`/`fix:`/`test:`/`chore:`/`docs:`；不合并分支；推送 `origin/main` 已获授权。
- 未经允许不运行 `npm install`；本批不新增依赖。
- 每项先写失败测试并确认失败，再实现、验证、提交。
- 非目标：定时快照、差异对比、命名版本、应用内删除单版本、恢复后自动写盘、Git 集成。

## Review Focus

1. 备份失败让保存也失败，或备份异常被吞掉却显示成功。
2. 同一内容反复备份，或版本目录无限增长。
3. 恢复后标签仍是“已保存”，用户以为磁盘已更新。
4. 版本 id 路径穿越（`../`）读到版本库之外的文件。
5. BOM/CRLF 在备份后丢失。

---

### Task 1: 版本命名与保留策略

**Files:**
- Create: `src/main/lib/versionStore.ts`
- Test: `tests/unit/versionStore.test.ts`

**Interfaces:**
- Produces:
  - `versionDirName(filePath: string): string`
  - `parseVersionTimestamp(name: string): number | null`
  - `selectExpiredVersions(names: string[], keep: number): string[]`

- [x] **Step 1: 写失败的单测**

```ts
test('versionDirName 对大小写和分隔符稳定，并清理非法字符', () => {
  expect(versionDirName('C:\\Notes\\a.md')).toBe(versionDirName('c:/notes/A.md'))
  expect(versionDirName('C:\\Notes\\a.md')).toMatch(/^a-[0-9a-f]{16}$/)
  expect(versionDirName('C:\\Notes\\b.md')).not.toBe(versionDirName('C:\\Notes\\a.md'))
  expect(versionDirName('C:\\x\\<bad>:name?.md')).not.toMatch(/[<>:"/\\|?*]/)
})

test('parseVersionTimestamp 只接受合法版本文件名', () => {
  expect(parseVersionTimestamp('1700000000000-abcd1234.md')).toBe(1700000000000)
  expect(parseVersionTimestamp('meta.json')).toBeNull()
  expect(parseVersionTimestamp('not-a-time.md')).toBeNull()
})

test('selectExpiredVersions 保留最新 N 份', () => {
  const names = ['1-a.md', '3-a.md', '2-a.md', 'meta.json', 'bad.md']
  expect(selectExpiredVersions(names, 2)).toEqual(['1-a.md'])
  expect(selectExpiredVersions(names, 0)).toEqual(['3-a.md', '2-a.md', '1-a.md'])
  expect(selectExpiredVersions([], 5)).toEqual([])
})
```

- [x] **Step 2: 运行确认失败** `npx vitest run tests/unit/versionStore.test.ts`
- [x] **Step 3: 实现**：sha1（`node:crypto`）小写化并统一分隔符；basename 去扩展名、替换非法字符、截断 40；时间戳解析 `^(\d{13})-[A-Za-z0-9]+\.md$`；过期列表按时间倒序取前 `keep` 之外的。
- [x] **Step 4: 运行确认通过**
- [x] **Step 5: 提交** `feat: add version store naming and retention`

---

### Task 2: 备份写入与版本 IPC

**Files:**
- Modify: `src/main/lib/documentFile.ts`
- Create: `src/main/versions.ts`
- Modify: `src/main/documents.ts`
- Modify: `src/main/index.ts`
- Modify: `src/shared/ipc.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/env.d.ts`
- Test: `tests/unit/documentFile.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `versionDirName`、`parseVersionTimestamp`、`selectExpiredVersions`。
- Produces:
  - `writeDocumentFile(filePath, content, options, expectedContent?, onBeforeReplace?: (previous: DocumentSnapshot) => Promise<void>)`
  - `VersionEntry = { id: string; savedAt: number; size: number }`
  - `VersionListResult = { ok: true; versions: VersionEntry[] } | { ok: false; message: string }`
  - `VersionReadResult = { ok: true; content: string; savedAt: number } | { ok: false; message: string }`
  - `IPC.listVersions`、`IPC.readVersion`、`IPC.revealVersion`
  - `window.hypora.listVersions(filePath)`、`readVersion(filePath, id)`、`revealVersion(filePath, id)`

- [x] **Step 1: 写失败的单测**

在 `documentFile.test.ts`：存在旧文件时传入回调，回调收到旧内容与编码；回调抛错时保存仍成功（备份失败不阻塞）。

- [x] **Step 2: 运行确认失败**
- [x] **Step 3: 实现**
  - `writeDocumentFile`：需要备份时先读取当前文件（冲突检查已读则可复用），在 `rename` 前 `await onBeforeReplace?(snapshot)`，用 `try/catch` 包住只记录日志。
  - `versions.ts`：版本目录、`meta.json`、去重（读最近一份比较）、原子写入、清理过期；列表/读取/显示，id 必须匹配版本文件名正则。
  - `documents.ts`：保存时传入 `(previous) => backupVersion(filePath, previous)`。
  - `index.ts`：`registerVersionIpc()`。
- [x] **Step 4: 运行单测与构建** `npx vitest run tests/unit/documentFile.test.ts` + `npm run build`
- [x] **Step 5: 提交** `feat: back up the previous version before saving`

---

### Task 3: 历史版本弹窗

**Files:**
- Create: `src/renderer/src/versions/VersionDialog.tsx`
- Create: `src/renderer/src/versions/versions.css`
- Modify: `src/renderer/src/useDocument.ts`
- Modify: `src/renderer/src/tabs/TabBar.tsx`
- Modify: `src/renderer/src/App.tsx`
- Test: `tests/e2e/versions.spec.ts`

**Interfaces:**
- Consumes: Task 2 的 3 个 `window.hypora` 方法。
- Produces（`useDocument`）:
  - `openVersionHistory(tabId: string): void`
  - `versionDialog: { filePath: string } | null`、`closeVersionDialog()`

- [x] **Step 1: 写失败的 e2e**

```ts
test('保存两次后可从历史版本恢复上一版内容', async () => {
  // 打开文件，关闭自动保存，输入“第一版”，Ctrl+S
  // 再输入“第二版”，Ctrl+S
  // 标签右键 → 历史版本… → 列表至少 2 项
  // 选择最旧一项 → 预览包含“第一版” → 恢复
  // 断言：编辑器包含“第一版”、标题带 *（未保存）、磁盘仍是“第二版”
})

test('新文件首次保存没有历史版本', async () => {
  // Ctrl+N → 输入 → 保存到新路径 → 历史版本… → 显示“暂无历史版本”
})
```

- [x] **Step 2: 运行确认失败**
- [x] **Step 3: 实现**
  - `TabBar` 菜单：文件标签增加“历史版本…”。
  - `useDocument`：打开时 `listVersions`；选中时 `readVersion`；恢复时 `replaceContent`（新 key、`dirty: true`、保留 `savedMarkdown`/`diskBaseline`）+ `mountTab` + 提示。
  - `VersionDialog`：列表（时间、大小）、预览、恢复、在文件夹中显示、关闭；Esc/遮罩关闭；空状态。
- [x] **Step 4: 运行确认通过**
- [x] **Step 5: 提交** `feat: browse and restore version history`

---

### Task 4: 文档、全量验证与打包

**Files:** `README.md`、设计文档、本计划。

- [x] **Step 1: README** 数据安全特性补充版本备份与恢复。
- [x] **Step 2: 全量验证** `npm run build`、`npm test`、`npx playwright test`。
- [x] **Step 3: 打包** `npm run dist`，记录大小与 SHA256。
- [x] **Step 4: 打包版冒烟** 启动、保存两次、恢复旧版本。
- [x] **Step 5: 提交并推送** `docs: document version backups` + `git push origin main`。
