import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const pkg = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as {
  main: string
  scripts: Record<string, string>
  devDependencies: Record<string, string>
  build?: Record<string, any>
}

test('打包配置：NSIS 安装包、可选安装目录与 .md 文件关联', () => {
  expect(pkg.main).toBe('./out/main/index.js')
  expect(pkg.scripts.dist).toContain('electron-builder')
  expect(pkg.scripts.dist).toContain('--win nsis')
  expect(pkg.devDependencies['electron-builder']).toBeTruthy()
  expect(pkg.build).toBeDefined()
  const build = pkg.build!
  expect(build.productName).toBe('Hypora')
  expect(build.appId).toBe('com.hypora.app')
  expect(build.directories?.output).toBe('dist')
  expect(build.files).toContain('out/**/*')
  expect(build.win?.target).toEqual([{ target: 'nsis', arch: ['x64'] }])
  expect(build.win?.artifactName).toBe('Hypora-Setup-${version}.${ext}')
  expect(build.nsis?.oneClick).toBe(false)
  expect(build.nsis?.allowToChangeInstallationDirectory).toBe(true)
  expect(build.fileAssociations).toEqual(expect.arrayContaining([expect.objectContaining({ ext: 'md' })]))
})
