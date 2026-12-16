import { copyFileSync, mkdtempSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { _electron as electron, type ElectronApplication } from 'playwright'

const projectRoot = resolve(__dirname, '../..')
const mainEntry = join(projectRoot, 'out', 'main', 'index.js')
const fixturesDir = join(projectRoot, 'tests', 'fixtures')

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
  return mkdtempSync(join(tmpdir(), 'hypora-e2e-'))
}
