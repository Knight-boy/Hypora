# 数据安全加固实施计划（第三批）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 保存前检测磁盘冲突、恢复索引可自愈、另存为清理旧恢复副本、设置写入合并。

**Architecture:** 文件冲突检测放在 `main/lib/documentFile.ts`，通过 `WriteDocumentResult` 的 `conflict` 分支把磁盘快照交回渲染进程；恢复 sidecar 与索引重建放在 `main/recovery.ts` + `main/lib/recoveryStore.ts`；设置合并抽成可单测的 `main/lib/settingsStore.ts`；`useDocument.ts` 只接线冲突提示与旧恢复副本清理。

**Tech Stack:** Electron + React + TypeScript + Vitest + Playwright。

**Spec:** `docs/superpowers/specs/2026-12-20-data-safety-design.md`

## 全局约束

- 仅 UTF-8，保留 BOM；非 UTF-8 拒绝；“不动就不变”。
- 唯一最终用户；不丢数据优先；界面中文；代码、注释、提交英文。
- 提交前缀 `feat:`/`fix:`/`test:`/`chore:`/`docs:`；不合并分支；推送 `origin/main` 已获授权。
- 未经允许不运行 `npm install`；本批不新增依赖。
- 中文输入法：不在组合输入期间改写内容或拦截按键。
- 每项先写失败测试并确认失败，再实现、验证、提交。
- 非目标不做：文件操作、全库搜索、撤销历史、源码模式查找、后台标签懒加载、标签拖拽。

## Review Focus

1. 保存时磁盘内容与 `diskBaseline` 不同：返回 `conflict`、原文件不变、标签保持 dirty、自动保存暂停 —— `documentFile` 单测 + `external.spec.ts`（Task 1）。
2. 文件存在但非 UTF-8：不能覆盖，返回 `conflict` 且 `disk: null` —— `documentFile` 单测（Task 1）。
3. 另存为显式选择目标：不因目标已存在而误报冲突 —— `documentFile` 未传期望内容用例 + 现有另存为 e2e（Task 1）。
4. 索引损坏后恢复副本仍能列出并恢复，`updatedAt` 来自内容文件 mtime —— `recovery.spec.ts`（Task 2）。
5. 删除恢复副本后残留 sidecar 不会让内容复活 —— 删除顺序与 `listRecoveries` 内容存在性过滤（Task 2）。
6. 连续设置更新只落盘一次最终值，读取时先冲刷，读取期间的新更新不被旧磁盘值覆盖 —— `settingsStore` 单测（Task 4）。
7. 正常关闭窗口时窗口位置与设置都已落盘 —— 现有 `window-bounds.spec.ts` + `appearance.spec.ts` 回归（Task 4）。

---

### Task 1: 保存冲突检测

**Files:**
- Modify: `src/shared/ipc.ts`
- Modify: `src/main/lib/documentFile.ts`
- Modify: `src/main/documents.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/env.d.ts`
- Modify: `src/renderer/src/useDocument.ts`
- Test: `tests/unit/documentFile.test.ts`
- Test: `tests/e2e/external.spec.ts`

**Interfaces:**
- Produces: `DocumentSnapshot = { content: string; encoding: TextEncoding; lineEnding: LineEnding }`
- Produces: `WriteDocumentResult` 增加 `{ ok: false; code: 'conflict'; message: string; disk: DocumentSnapshot | null }`
- Produces: `writeDocumentFile(filePath, content, options, expectedContent?: string)`
- Produces: `window.hypora.writeDocument(filePath, content, options, expectedContent?: string | null)`

- [x] **Step 1: 写失败的单测**

在 `tests/unit/documentFile.test.ts` 增加：

```ts
test('期望内容与磁盘一致时正常写入', async () => {
  const file = path.join(dir, 'a.md')
  await fs.writeFile(file, '旧内容', 'utf8')
  const result = await writeDocumentFile(file, '新内容', { encoding: 'utf8', lineEnding: 'lf' }, '旧内容')
  expect(result).toEqual({ ok: true, content: '新内容' })
  expect(await fs.readFile(file, 'utf8')).toBe('新内容')
})

test('磁盘内容与期望不一致时返回 conflict 且不覆盖', async () => {
  const file = path.join(dir, 'a.md')
  await fs.writeFile(file, '外部内容', 'utf8')
  const result = await writeDocumentFile(file, '本地内容', { encoding: 'utf8', lineEnding: 'lf' }, '旧内容')
  expect(result).toMatchObject({
    ok: false,
    code: 'conflict',
    disk: { content: '外部内容', encoding: 'utf8', lineEnding: 'lf' },
  })
  expect(await fs.readFile(file, 'utf8')).toBe('外部内容')
  expect((await fs.readdir(dir)).filter((name) => name.includes('.hypora-tmp-'))).toEqual([])
})

test('文件不存在时允许按期望基线创建', async () => {
  const file = path.join(dir, 'new.md')
  const result = await writeDocumentFile(file, '新内容', { encoding: 'utf8', lineEnding: 'lf' }, '任意旧内容')
  expect(result).toEqual({ ok: true, content: '新内容' })
})

test('磁盘文件不是 UTF-8 时返回 conflict 且不覆盖', async () => {
  const file = path.join(dir, 'gbk.md')
  await fs.writeFile(file, Buffer.from([0xd6, 0xd0, 0xce, 0xc4]))
  const result = await writeDocumentFile(file, '本地内容', { encoding: 'utf8', lineEnding: 'lf' }, '旧内容')
  expect(result).toMatchObject({ ok: false, code: 'conflict', disk: null })
  expect(await fs.readFile(file)).toEqual(Buffer.from([0xd6, 0xd0, 0xce, 0xc4]))
})
```

在 `tests/e2e/external.spec.ts` 增加：停止 watcher 后外部写入，再 `Ctrl+S`，断言横幅出现、磁盘仍是外部内容、标题仍是 `basic * - Hypora`；点击“载入磁盘版本”后内容变为外部内容。

- [x] **Step 2: 运行单测确认失败**

Run: `npx vitest run tests/unit/documentFile.test.ts`
Expected: FAIL，`writeDocumentFile` 不接受第 4 个参数或返回结构不符。

- [x] **Step 3: 实现类型与主进程检查**

`src/shared/ipc.ts`：增加 `DocumentSnapshot`，扩展 `WriteDocumentResult`。
`src/main/lib/documentFile.ts`：在写临时文件前，若 `expectedContent !== undefined`，调用 `readDocumentFile`；`not-found` 放行，其他失败或文本不一致返回 `conflict`。
`src/main/documents.ts`：接收第 4 个参数，校验为 `string | null | undefined`，字符串时传给 `writeDocumentFile`。
`src/preload/index.ts`、`src/renderer/src/env.d.ts`：透传可选参数。

- [x] **Step 4: 接线渲染进程冲突提示**

`useDocument.ts` 的 `performSave`：
- 非另存为且原路径非空时，取 `tabNow.diskBaseline` 作为期望内容；另存为/新文件传 `undefined`。
- `result.code === 'conflict'` 且 `disk !== null`：`setExternal` 为该文件的内容变更，显示“文件已在外部修改，已取消保存”，返回 `failed`。
- `disk === null`：`saveFailed` 显示返回的 message。
- 不执行 `saveSucceeded`，保持 dirty。

- [x] **Step 5: 运行单测与定向 e2e**

Run: `npx vitest run tests/unit/documentFile.test.ts`
Expected: 全部通过。
Run: `npm run build && npx playwright test tests/e2e/external.spec.ts`
Expected: 全部通过。

- [x] **Step 6: 提交**

```powershell
git add src/shared/ipc.ts src/main/lib/documentFile.ts src/main/documents.ts src/preload/index.ts src/renderer/src/env.d.ts src/renderer/src/useDocument.ts tests/unit/documentFile.test.ts tests/e2e/external.spec.ts
git commit -m "feat: guard document saves against external changes"
```

---

### Task 2: 恢复索引自愈

**Files:**
- Modify: `src/main/lib/recoveryStore.ts`
- Modify: `src/main/recovery.ts`
- Test: `tests/unit/recoveryStore.test.ts`
- Test: `tests/e2e/recovery.spec.ts`

**Interfaces:**
- Produces: `RecoveryMeta = Omit<RecoveryEntry, 'updatedAt'>`
- Produces: `parseRecoveryMeta(value: unknown): RecoveryMeta | null`
- Produces: `sameRecoveryMeta(a: RecoveryMeta, b: RecoveryMeta): boolean`

- [x] **Step 1: 写失败的单测**

在 `tests/unit/recoveryStore.test.ts` 增加：

```ts
test('parseRecoveryMeta 校验 sidecar 元数据', () => {
  const meta = {
    id: 'file-0123456789abcdef',
    kind: 'file',
    filePath: 'C:\\a.md',
    title: 'a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
  }
  expect(parseRecoveryMeta(meta)).toEqual(meta)
  expect(parseRecoveryMeta({ ...meta, id: '../evil' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, filePath: '' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, encoding: 'gbk' })).toBeNull()
  expect(parseRecoveryMeta({ ...meta, updatedAt: 1 })).toEqual(meta)
  expect(parseRecoveryMeta(null)).toBeNull()
})

test('sameRecoveryMeta 忽略 updatedAt', () => {
  const a = { id: 'file-0123456789abcdef', kind: 'file' as const, filePath: 'C:\\a.md', title: 'a.md', encoding: 'utf8' as const, lineEnding: 'lf' as const }
  expect(sameRecoveryMeta(a, { ...a })).toBe(true)
  expect(sameRecoveryMeta(a, { ...a, title: 'b.md' })).toBe(false)
})
```

在 `tests/e2e/recovery.spec.ts` 增加：创建恢复副本并等待列表为 1；确认 `recovery/<id>.json` 存在；杀掉应用；把 `index.json` 写成损坏 JSON；重启后仍看到 1 个恢复项，点击恢复后内容出现。

- [x] **Step 2: 运行单测确认失败**

Run: `npx vitest run tests/unit/recoveryStore.test.ts`
Expected: FAIL，找不到 `parseRecoveryMeta` / `sameRecoveryMeta`。

- [x] **Step 3: 实现 sidecar 解析与比较**

`src/main/lib/recoveryStore.ts`：导出 `RecoveryMeta`、`parseRecoveryMeta`、`sameRecoveryMeta`；`parseRecoveryMeta` 复用现有字段校验，但忽略 `updatedAt`。

- [x] **Step 4: 实现索引加载、扫描与重建**

`src/main/recovery.ts`：
- `readIndex()` 区分缺失（`[]`）与损坏/异常（`null`）。
- `loadIndex()`：首次调用扫描 sidecar；索引损坏时从 sidecar 重建；补入索引缺失条目；为索引条目补写 sidecar；有变化时写回索引。
- `writeRecovery()`：先写内容，元数据变化时写 sidecar，最后写索引；失败时标记需要重新扫描。
- `removeById()`：先删内容与 sidecar，再写索引。
- `listRecoveries()`、`readRecovery()`、`writeRecovery()` 改用 `loadIndex()`。
- 重建 `updatedAt` 使用内容文件 `stat().mtimeMs`。

- [x] **Step 5: 运行单测与定向 e2e**

Run: `npx vitest run tests/unit/recoveryStore.test.ts`
Expected: 全部通过。
Run: `npm run build && npx playwright test tests/e2e/recovery.spec.ts`
Expected: 全部通过。

- [x] **Step 6: 提交**

```powershell
git add src/main/lib/recoveryStore.ts src/main/recovery.ts tests/unit/recoveryStore.test.ts tests/e2e/recovery.spec.ts
git commit -m "fix: rebuild recovery index from metadata sidecars"
```

---

### Task 3: 另存为清理旧恢复副本

**Files:**
- Modify: `src/renderer/src/useDocument.ts`
- Test: `tests/e2e/recovery.spec.ts`

- [x] **Step 1: 写失败的 e2e**

在 `tests/e2e/recovery.spec.ts` 增加：关闭自动保存并编辑文件，等待恢复副本出现；删除原文件触发“文件已被删除”；另存为到新路径；断言新文件包含编辑内容，且 `listRecoveries()` 为 0。

- [x] **Step 2: 运行 e2e 确认失败**

Run: `npm run build && npx playwright test tests/e2e/recovery.spec.ts -g "另存为"`
Expected: FAIL，旧路径恢复副本仍存在。

- [x] **Step 3: 实现清理**

`performSave` 成功且 `latest.filePath !== null && !samePath(latest.filePath, filePath)` 时：
- 继续停止监听旧路径。
- 调用 `deleteRecovery({ kind: 'file', filePath: latest.filePath })`。
- 从 `setRecoveries` 列表中同时过滤旧路径与新路径。

- [x] **Step 4: 运行 e2e 确认通过**

Run: `npm run build && npx playwright test tests/e2e/recovery.spec.ts -g "另存为"`
Expected: 通过。

- [x] **Step 5: 提交**

```powershell
git add src/renderer/src/useDocument.ts tests/e2e/recovery.spec.ts
git commit -m "fix: remove stale recovery copy after save as"
```

---

### Task 4: 设置写入合并

**Files:**
- Create: `src/main/lib/settingsStore.ts`
- Modify: `src/main/settings.ts`
- Modify: `src/main/index.ts`
- Test: `tests/unit/settingsStore.test.ts`

**Interfaces:**
- Produces: `createSettingsStore<T>(options: { read; write; delayMs?; onChange? }): { load; update; flush }`
- Produces: `flushSettings(): Promise<void>`（`src/main/settings.ts`）

- [x] **Step 1: 写失败的单测**

创建 `tests/unit/settingsStore.test.ts`，使用内存设置与记录写入：

```ts
type State = { count: number; label: string }

test('连续更新只写一次最终值', async () => {
  const writes: State[] = []
  const store = createSettingsStore<State>({
    read: async () => ({ count: 0, label: 'a' }),
    write: async (value) => { writes.push(value) },
    delayMs: 5,
  })
  const first = store.update((s) => ({ ...s, count: s.count + 1 }))
  const second = store.update((s) => ({ ...s, count: s.count + 1, label: 'b' }))
  await Promise.all([first, second])
  expect(writes).toEqual([{ count: 2, label: 'b' }])
})

test('读取时冲刷待写内容并重新读盘', async () => { ... })
test('读取期间的新更新不会被磁盘旧值覆盖', async () => { ... })
test('写入失败拒绝等待者，后续更新可重试', async () => { ... })
test('flush 立即写入，不等防抖', async () => { ... })
```

- [x] **Step 2: 运行单测确认失败**

Run: `npx vitest run tests/unit/settingsStore.test.ts`
Expected: FAIL，找不到模块。

- [x] **Step 3: 实现 `createSettingsStore`**

实现内存缓存、串行 `updateQueue`、150ms 防抖、等待者数组、串行写入链、`flush`、读取冲刷与版本计数防覆盖。更新应用后立即调用 `onChange`。

- [x] **Step 4: 接入 `settings.ts` 与退出流程**

`settings.ts`：用 `createSettingsStore` 替换现有 `updateQueue`；保留 `readSettings`、`writeSettings`、`mergeSettings` 校验与菜单同步；导出 `flushSettings`。
`index.ts`：`window-all-closed` 中先 `flushPendingBounds()`，再 `flushSettings()`，最后 `app.quit()`。

- [x] **Step 5: 运行单测与设置相关 e2e**

Run: `npx vitest run tests/unit/settingsStore.test.ts`
Expected: 全部通过。
Run: `npm run build && npx playwright test tests/e2e/appearance.spec.ts tests/e2e/view.spec.ts tests/e2e/window-bounds.spec.ts`
Expected: 全部通过。

- [x] **Step 6: 提交**

```powershell
git add src/main/lib/settingsStore.ts src/main/settings.ts src/main/index.ts tests/unit/settingsStore.test.ts
git commit -m "perf: coalesce settings writes"
```

---

### Task 5: 文档、全量验证与打包

**Files:**
- Modify: `README.md`
- Modify: `docs/superpowers/specs/2026-12-20-data-safety-design.md`（如实现有偏差）
- Modify: `docs/superpowers/plans/2026-12-20-data-safety.md`（勾选完成项）

- [x] **Step 1: 更新 README**

在功能说明中补充：保存冲突检测、恢复索引自愈、另存为清理旧恢复副本、设置写入合并。

- [x] **Step 2: 全量验证**

Run: `npm run build`
Run: `npm test`
Run: `npx playwright test`
Expected: 全部通过。

- [x] **Step 3: 重新打包**

Run: `npm run dist`
记录安装包大小与 SHA256。

- [x] **Step 4: 打包版冒烟**

至少验证：启动、保存冲突提示、恢复索引损坏后重启恢复、另存为后无旧恢复提示、设置修改后重启保留。

- [x] **Step 5: 提交并推送**

```powershell
git add README.md docs/superpowers/specs/2026-12-20-data-safety-design.md docs/superpowers/plans/2026-12-20-data-safety.md
git commit -m "docs: document data safety hardening"
git push origin main
```
