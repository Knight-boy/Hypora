import { existsSync, readFileSync } from 'node:fs'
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

test('打包配置：第三方许可声明与许可证文件进入安装包资源', () => {
  const extraResources = pkg.build?.extraResources as Array<{ from: string; to: string }>
  expect(extraResources).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ from: 'resources/licenses', to: 'licenses' }),
      expect.objectContaining({ from: 'THIRD_PARTY_NOTICES.md', to: 'THIRD_PARTY_NOTICES.md' }),
      expect.objectContaining({ from: 'resources/icon.png', to: 'icon.png' }),
    ]),
  )
})

test('打包配置：应用、快捷方式与安装包使用 H 图标', () => {
  const build = pkg.build!
  expect(build.win?.icon).toBe('build/icon.ico')
  expect(build.nsis?.installerIcon).toBe('build/icon.ico')
  expect(build.nsis?.uninstallerIcon).toBe('build/icon.ico')
  expect(build.nsis?.installerHeaderIcon).toBe('build/icon.ico')

  const icoPath = join(__dirname, '../../build/icon.ico')
  const pngPath = join(__dirname, '../../resources/icon.png')
  expect(existsSync(icoPath)).toBe(true)
  expect(existsSync(pngPath)).toBe(true)
  const ico = readFileSync(icoPath)
  expect(ico.readUInt16LE(0)).toBe(0)
  expect(ico.readUInt16LE(2)).toBe(1)
  const count = ico.readUInt16LE(4)
  expect(count).toBeGreaterThanOrEqual(4)
  const sizes: number[] = []
  for (let index = 0; index < count; index += 1) {
    const width = ico.readUInt8(6 + index * 16)
    sizes.push(width === 0 ? 256 : width)
  }
  expect(sizes).toEqual(expect.arrayContaining([16, 32, 48, 256]))
  const png = readFileSync(pngPath)
  expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
})
