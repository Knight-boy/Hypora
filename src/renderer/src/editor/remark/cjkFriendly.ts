import { cjkFriendlyToMarkdown } from 'mdast-util-to-markdown-cjk-friendly'
import { cjkFriendlyExtension } from 'micromark-extension-cjk-friendly'
import type { Handle, State } from 'mdast-util-to-markdown'
import type { Processor } from 'unified'

type RemarkData = {
  micromarkExtensions?: unknown[]
  toMarkdownExtensions?: unknown[]
}

type PhrasingParent = { children?: unknown } | null | undefined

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
  const data = this.data() as RemarkData
  data.micromarkExtensions ??= []
  data.micromarkExtensions.push(cjkFriendlyExtension())
  data.toMarkdownExtensions ??= []
  data.toMarkdownExtensions.push({
    handlers: {
      ...cjk,
      root: rootHandler,
    },
  })
}
