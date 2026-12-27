import { expect, test } from 'vitest'
import { IMAGE_EXTENSIONS } from '../../src/shared/images'
import { imageOpenDialogOptions, saveDialogOptions } from '../../src/main/lib/dialogs'

test('保存对话框只列出 Markdown 和所有文件两个过滤器', () => {
  const options = saveDialogOptions('未命名')
  expect(options.filters?.[0]).toEqual({ name: 'Markdown', extensions: ['md'] })
  expect(options.filters?.[1]).toEqual({ name: '所有文件', extensions: ['*'] })
})

test('默认文件名补上 .md 扩展名', () => {
  expect(saveDialogOptions('未命名').defaultPath).toMatch(/未命名\.md$/)
  expect(saveDialogOptions('已有.md').defaultPath).toMatch(/已有\.md$/)
})

test('给出目录时默认路径在目录之下', () => {
  expect(saveDialogOptions('未命名', 'D:\\notes').defaultPath).toBe('D:\\notes\\未命名.md')
})

test('图片选择对话框支持多选并列出所有支持的图片扩展名', () => {
  const options = imageOpenDialogOptions()
  expect(options.properties).toEqual(expect.arrayContaining(['openFile', 'multiSelections']))
  expect(options.filters).toEqual([{ name: '图片', extensions: [...IMAGE_EXTENSIONS] }])
})
