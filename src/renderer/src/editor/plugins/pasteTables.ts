import { $prose } from '@milkdown/kit/utils'
import { Plugin } from '@milkdown/kit/prose/state'
import { normalizePastedTableHtml } from '../paste/normalizeTables'

// 在 ProseMirror 解析剪贴板 HTML 之前规范化表格，避免合并单元格和块级内容丢失。
export const pasteTablePlugin = $prose(
  () =>
    new Plugin({
      props: {
        transformPastedHTML: (html) => normalizePastedTableHtml(html),
      },
    }),
)
