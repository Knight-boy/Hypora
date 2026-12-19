import { cjkFriendlyToMarkdown } from 'mdast-util-to-markdown-cjk-friendly'
import { cjkFriendlyExtension } from 'micromark-extension-cjk-friendly'
import type { Handle, State } from 'mdast-util-to-markdown'
import type { Processor } from 'unified'

type RemarkData = {
  micromarkExtensions?: unknown[]
  toMarkdownExtensions?: unknown[]
}

type PhrasingParent = { children?: unknown } | null | undefined

type TaskListItemLike = {
  type?: unknown
  checked?: unknown
  children?: Array<{ type?: unknown }>
}

// 与 mdast-util-gfm-task-list-item 一致：定义之后、第一个段落就是任务复选框所在段落
function isTaskParagraph(node: unknown, parent: unknown): parent is { type: 'listItem'; checked: boolean } {
  if (parent === null || typeof parent !== 'object') return false
  const item = parent as TaskListItemLike
  if (item.type !== 'listItem' || typeof item.checked !== 'boolean' || !Array.isArray(item.children)) {
    return false
  }
  for (const child of item.children) {
    if (child.type === 'paragraph') return child === node
    if (child.type !== 'definition') return false
  }
  return false
}

// cjk-friendly 会替换 state.containerPhrasing，但它的实现不接受缺少 children 的空节点
// （Milkdown 的空段落、空表格单元格会出现这种情况）；这里为其补上空 children 的兜底。
function withPhrasingFallback(state: State): State {
  return new Proxy(state, {
    set(target, property, value: unknown) {
      if (property === 'containerPhrasing' && typeof value === 'function') {
        const original = value as (parent: PhrasingParent, info: unknown) => unknown
        const wrapped = (parent: PhrasingParent, info: unknown): unknown => {
          const safeParent =
            parent !== null && typeof parent === 'object' && Array.isArray(parent.children)
              ? parent
              : { ...(parent ?? {}), children: [] }
          return original(safeParent, info)
        }
        Reflect.set(target, 'containerPhrasing', wrapped)
        return true
      }
      Reflect.set(target, property, value)
      return true
    },
  })
}

// 让中文等 CJK 字符紧邻强调标记（如 **`tree`**以...）时也能正确解析并原样序列化。
export function remarkCjkFriendly(this: Processor): void {
  const cjk = cjkFriendlyToMarkdown().handlers as Record<string, Handle> | undefined
  if (!cjk?.root || !cjk.paragraph || !cjk.heading || !cjk.strong || !cjk.emphasis) return
  const root = cjk.root
  const rootHandler: Handle = (node, parent, state, info) =>
    root(node, parent, withPhrasingFallback(state), info)
  // GFM 用 toMarkdown 的 paragraph 处理器写 `[ ]`/`[x]`；它的扩展先于本插件注册，
  // 若直接覆盖 paragraph 会丢掉任务标记。这里在 CJK 段落处理里补上同一逻辑。
  const paragraph = cjk.paragraph
  const paragraphHandler: Handle = (node, parent, state, info) => {
    if (isTaskParagraph(node, parent)) {
      const checkbox = `[${parent.checked ? 'x' : ' '}] `
      const tracker = state.createTracker(info)
      tracker.move(checkbox)
      const target =
        Array.isArray(node.children) && node.children.length > 0
          ? node
          : ({ type: 'paragraph', children: [{ type: 'text', value: ' ' }] } as typeof node)
      const value = paragraph(target, parent, state, { ...info, ...tracker.current() })
      return checkbox + value
    }
    return paragraph(node, parent, state, info)
  }
  const data = this.data() as RemarkData
  data.micromarkExtensions ??= []
  data.micromarkExtensions.push(cjkFriendlyExtension())
  data.toMarkdownExtensions ??= []
  data.toMarkdownExtensions.push({
    handlers: {
      ...cjk,
      root: rootHandler,
      paragraph: paragraphHandler,
    },
  })
}
