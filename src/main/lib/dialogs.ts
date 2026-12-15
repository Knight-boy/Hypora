import { join } from 'node:path'
import type { SaveDialogOptions } from 'electron'

const DEFAULT_EXTENSION = '.md'

function withMarkdownExtension(name: string): string {
  return name.toLowerCase().endsWith(DEFAULT_EXTENSION) ? name : `${name}${DEFAULT_EXTENSION}`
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
