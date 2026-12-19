import { promises as fs, readFileSync } from 'node:fs'
import * as path from 'node:path'
import { expect, test } from '@playwright/test'
import { launchApp, tmpDir } from './helpers'

const TASK_MARKDOWN = [
  '# 任务',
  '',
  '- [ ] 未完成',
  '- [x] 已完成',
  '- 普通项',
  '',
  '- [ ] 父任务',
  '  - [x] 子任务',
  '',
].join('\n')

async function writeTaskFile(name: string, content: string): Promise<string> {
  const file = path.join(tmpDir(), name)
  await fs.writeFile(file, content, 'utf8')
  return file
}

test('任务列表渲染复选框，普通列表项不受影响', async () => {
  const file = await writeTaskFile('tasks.md', TASK_MARKDOWN)
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  await expect(editor).toContainText('未完成')

  const taskItems = editor.locator("li[data-item-type='task']")
  const checkboxes = editor.locator('input[type=checkbox].milkdown-task-checkbox')
  await expect(taskItems).toHaveCount(4)
  await expect(checkboxes).toHaveCount(4)
  const checked = await checkboxes.evaluateAll((elements) =>
    elements.map((element) => (element as HTMLInputElement).checked),
  )
  expect(checked).toEqual([false, true, false, true])

  const normalItem = editor.locator('li', { hasText: '普通项' })
  await expect(normalItem).toHaveCount(1)
  await expect(normalItem.locator("input[type=checkbox]")).toHaveCount(0)

  const offsets = await taskItems.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().left),
  )
  expect(offsets[3]).toBeGreaterThan(offsets[2])
  await app.close()
})

test('点击复选框切换并保存为 [x]/[ ]，其它内容不变', async () => {
  const file = await writeTaskFile('tasks.md', TASK_MARKDOWN)
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const checkboxes = editor.locator('input[type=checkbox].milkdown-task-checkbox')
  await expect(checkboxes).toHaveCount(4)

  const nonEmptyLines = async (): Promise<string[]> =>
    (await fs.readFile(file, 'utf8'))
      .split('\n')
      .filter((line) => line.trim() !== '')

  await checkboxes.nth(0).click()
  await expect(checkboxes.nth(0)).toBeChecked()
  await expect(page).toHaveTitle('tasks * - Hypora')
  const afterFirst = TASK_MARKDOWN.replace('- [ ] 未完成', '- [x] 未完成')
  await expect.poll(nonEmptyLines).toEqual(
    afterFirst.split('\n').filter((line) => line.trim() !== ''),
  )

  await checkboxes.nth(1).click()
  await expect(checkboxes.nth(1)).not.toBeChecked()
  const afterSecond = afterFirst.replace('- [x] 已完成', '- [ ] 已完成')
  await expect.poll(nonEmptyLines).toEqual(
    afterSecond.split('\n').filter((line) => line.trim() !== ''),
  )
  const saved = await fs.readFile(file, 'utf8')
  expect(saved.startsWith('# 任务\n\n')).toBe(true)
  expect(saved).toContain('- 普通项')
  expect(saved).toContain('  - [x] 子任务')
  await app.close()
})

test('键盘空格可切换复选框', async () => {
  const file = await writeTaskFile('tasks.md', TASK_MARKDOWN)
  const app = await launchApp(file)
  const page = await app.firstWindow()
  const editor = page.locator('#app .ProseMirror')
  const first = editor.locator('input[type=checkbox].milkdown-task-checkbox').first()
  await expect(first).toBeVisible()
  await expect(first).not.toBeChecked()

  await first.focus()
  await expect(first).toBeFocused()
  await page.keyboard.press('Space')
  await expect(first).toBeChecked()
  await expect
    .poll(() => fs.readFile(file, 'utf8'))
    .toContain('- [x] 未完成')
  await app.close()
})

test('未触碰的任务文件保存后字节不变', async () => {
  const content = '- [ ] 甲\n- [x] 乙\n'
  const file = await writeTaskFile('untouched-tasks.md', content)
  const original = readFileSync(file)
  const app = await launchApp(file)
  const page = await app.firstWindow()
  await expect(page.locator('#app .ProseMirror input[type=checkbox].milkdown-task-checkbox')).toHaveCount(2)

  await page.keyboard.press('Control+S')
  await page.waitForTimeout(200)
  expect(readFileSync(file).equals(original)).toBe(true)
  await app.close()
})
