import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const read = (name: string): string =>
  readFileSync(join(__dirname, '../../.github/workflows', name), 'utf8')

test('CI 在 Windows 上安装依赖、构建并跑单测', () => {
  const ci = read('ci.yml')
  expect(ci).toContain('runs-on: windows-latest')
  expect(ci).toContain('node-version: 24')
  expect(ci).toContain('npm ci')
  expect(ci).toContain('npm run build')
  expect(ci).toContain('npm test')
})

test('e2e 工作流手动触发、分片运行完整 Playwright 测试', () => {
  const e2e = read('e2e.yml')
  expect(e2e).toContain('workflow_dispatch')
  expect(e2e).toContain('runs-on: windows-latest')
  expect(e2e).toContain('npm run build')
  expect(e2e).toContain('npx playwright test --shard=')
})
