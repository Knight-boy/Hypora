import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { afterAll } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'

const projectRoot = resolve(__dirname, '../..')
const mainEntry = join(projectRoot, 'out', 'main', 'index.js')
const fixturesDir = join(projectRoot, 'tests', 'fixtures')
// 每个 Electron 启动都会在 userData 里留下可观的缓存；测试文件结束后统一清理，避免长期堆积占满磁盘。
const createdDirs: string[] = []
function cleanupCreatedDirs(): void {
  for (const dir of createdDirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // 清理失败不影响测试结果
    }
  }
}
afterAll(cleanupCreatedDirs)
process.once('exit', cleanupCreatedDirs)

export async function launchAppWithUserData(
  userDataDir: string,
  ...args: string[]
): Promise<ElectronApplication> {
  const app = await electron.launch({
    args: [mainEntry, `--user-data-dir=${userDataDir}`, ...args],
    cwd: projectRoot,
  })
  // 默认确认关闭未保存文档，避免每个测试结尾关闭窗口时被原生确认框阻塞。
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1
  })
  return app
}

export async function launchApp(...args: string[]): Promise<ElectronApplication> {
  return launchAppWithUserData(tmpDir(), ...args)
}

export async function launchAppFromDirectory(
  cwd: string,
  ...args: string[]
): Promise<ElectronApplication> {
  const app = await electron.launch({
    args: [mainEntry, `--user-data-dir=${tmpDir()}`, ...args],
    cwd,
  })
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1
  })
  return app
}

export async function copyFixture(name: string): Promise<string> {
  const dir = tmpDir()
  const target = join(dir, basename(name))
  copyFileSync(join(fixturesDir, name), target)
  return target
}

export async function copyFixtureDir(name: string): Promise<string> {
  const dir = tmpDir()
  const target = join(dir, basename(name))
  await cp(join(fixturesDir, name), target, { recursive: true })
  return target
}

export function tmpDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'hypora-e2e-'))
  createdDirs.push(dir)
  return dir
}
