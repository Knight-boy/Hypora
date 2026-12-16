import type { Processor } from 'unified'

export const INLINE_HTML_TAGS = {
  u: 'html_u',
  sub: 'html_sub',
  sup: 'html_sup',
  kbd: 'html_kbd',
  mark: 'html_mark',
} as const

type TagName = keyof typeof INLINE_HTML_TAGS
type TagNodeType = (typeof INLINE_HTML_TAGS)[TagName]

type MdastNode = {
  type: string
  value?: string
  children?: MdastNode[]
}

const TAG_NAMES = Object.keys(INLINE_HTML_TAGS) as TagName[]
const BR_PATTERN = /^<br\s*\/?>$/i

function openTag(tag: TagName): string {
  return `<${tag}>`
}

function closeTag(tag: TagName): string {
  return `</${tag}>`
}

function tagFromOpenHtml(value: string): TagName | null {
  for (const tag of TAG_NAMES) {
    if (value === openTag(tag)) return tag
  }
  return null
}

function findMatchingClose(children: MdastNode[], start: number, tag: TagName): number {
  let depth = 0
  const open = openTag(tag)
  const close = closeTag(tag)
  for (let index = start + 1; index < children.length; index += 1) {
    const node = children[index]
    if (node.type !== 'html' || typeof node.value !== 'string') continue
    const trimmed = node.value.trim()
    if (trimmed === open) depth += 1
    else if (trimmed === close) {
      if (depth === 0) return index
      depth -= 1
    }
  }
  return -1
}

function transformChildren(children: MdastNode[]): MdastNode[] {
  const result: MdastNode[] = []
  let index = 0
  while (index < children.length) {
    const child = children[index]
    if (child.type === 'html' && typeof child.value === 'string') {
      const trimmed = child.value.trim()
      const tag = tagFromOpenHtml(trimmed)
      if (tag !== null) {
        const closeIndex = findMatchingClose(children, index, tag)
        if (closeIndex !== -1) {
          result.push({
            type: INLINE_HTML_TAGS[tag],
            children: transformChildren(children.slice(index + 1, closeIndex)),
          })
          index = closeIndex + 1
          continue
        }
      }
      if (BR_PATTERN.test(trimmed) && children.length > 1) {
        result.push({ type: 'html_br' })
        index += 1
        continue
      }
      result.push(child)
      index += 1
      continue
    }
    if (Array.isArray(child.children)) {
      child.children = transformChildren(child.children)
    }
    result.push(child)
    index += 1
  }
  return result
}

export function transformInlineHtml(tree: MdastNode): void {
  if (Array.isArray(tree.children)) {
    tree.children = transformChildren(tree.children)
  }
}

type ToMarkdownTracker = {
  move(value: string): string
  current(): Record<string, unknown>
}

type ToMarkdownState = {
  createTracker(info: unknown): ToMarkdownTracker
  enter(name: string): () => void
  containerPhrasing(node: unknown, info: unknown): string
}

function createTagHandler(tag: TagName, waitFor: string): unknown {
  return (node: unknown, _parent: unknown, state: ToMarkdownState, info: unknown): string => {
    const tracker = state.createTracker(info)
    const exit = state.enter(`html_${tag}`)
    let value = tracker.move(openTag(tag))
    value += state.containerPhrasing(node, { ...tracker.current(), before: value, after: waitFor })
    value += tracker.move(closeTag(tag))
    exit()
    return value
  }
}

function createHandlers(): Record<string, unknown> {
  const handlers: Record<string, unknown> = {}
  for (const tag of TAG_NAMES) {
    const type: TagNodeType = INLINE_HTML_TAGS[tag]
    handlers[type] = createTagHandler(tag, closeTag(tag))
  }
  handlers.html_br = (): string => '<br>'
  return handlers
}

export function remarkInlineHtml(this: Processor): (tree: MdastNode) => void {
  const data = this.data() as { toMarkdownExtensions?: unknown[] }
  data.toMarkdownExtensions ??= []
  data.toMarkdownExtensions.push({ handlers: createHandlers() })
  return transformInlineHtml
}
