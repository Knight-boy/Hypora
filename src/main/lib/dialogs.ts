import { join } from 'node:path'
import type { OpenDialogOptions, SaveDialogOptions } from 'electron'
import { IMAGE_EXTENSIONS } from '../../shared/images'

const DEFAULT_EXTENSION = '.md'

function withMarkdownExtension(name: string): string {
  return name.toLowerCase().endsWith(DEFAULT_EXTENSION) ? name : `${name}${DEFAULT_EXTENSION}`
}

export function imageOpenDialogOptions(): OpenDialogOptions {
  return {
    title: '插入图片',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '图片', extensions: [...IMAGE_EXTENSIONS] }],
  }
}

export function saveDialogOptions(defaultName: string, directory?: string): SaveDialogOptions {
  const fileName = withMarkdownExtension(defaultName)
  return {
    defaultPath: directory ? join(directory, fileName) : fileName,
    filters: [
      { name: 'Markdown', extensions: ['md'] },
      { name: '所有文件', extensions: ['*'] },
    ],
  }
}
