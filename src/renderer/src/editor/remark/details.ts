import type { Processor } from 'unified'

type MdastNode = {
  type: string
  value?: string
  children?: MdastNode[]
}

const OPEN_SUMMARY_PATTERN = /^\s*<summary>([^<]*)<\/summary>\s*$/i
const INLINE_SUMMARY_PATTERN = /^([\s\S]*?)<summary>([^<]*)<\/summary>([\s\S]*)$/i

function parseDetailsOpen(value: string): { summary: string | null } | null {
  const lines = value.split('\n')
  if (lines[0].trim() !== '<details>') return null
  const rest = lines.slice(1).join('\n')
  if (rest.trim() === '') return { summary: null }
  const match = INLINE_SUMMARY_PATTERN.exec(rest)
  if (!match || match[1].trim() !== '' || match[3].trim() !== '') return null
  return { summary: match[2] }
}

function htmlValueOf(node: MdastNode): string | null {
  if (node.type === 'html' && typeof node.value === 'string') return node.value
  if (node.type === 'paragraph' && node.children?.length === 1) {
    const only = node.children[0]
    if (only.type === 'html' && typeof only.value === 'string') return only.value
  }
  return null
}

function isDetailsClose(node: MdastNode): boolean {
  const value = htmlValueOf(node)
  return value !== null && value.trim() === '</details>'
}

function containsNestedOpen(node: MdastNode): boolean {
  const value = htmlValueOf(node)
  return value !== null && /<details/i.test(value)
}

function transformNode(node: MdastNode): void {
  if (!Array.isArray(node.children)) return
  for (const child of node.children) transformNode(child)
  node.children = transformList(node.children)
}

function transformList(children: MdastNode[]): MdastNode[] {
  const result: MdastNode[] = []
  let index = 0
  while (index < children.length) {
    const child = children[index]
    const childHtml = htmlValueOf(child)
    if (childHtml !== null) {
      const open = parseDetailsOpen(childHtml)
      if (open !== null) {
        let closeIndex = -1
        let nested = false
        for (let cursor = index + 1; cursor < children.length; cursor += 1) {
          const candidate = children[cursor]
          if (isDetailsClose(candidate)) {
            closeIndex = cursor
            break
          }
          if (containsNestedOpen(candidate)) {
            nested = true
            break
          }
        }
        if (!nested && closeIndex !== -1) {
          let inner = children.slice(index + 1, closeIndex)
          let summary = open.summary
          if (summary === null && inner.length > 0) {
            const firstValue = htmlValueOf(inner[0])
            if (firstValue !== null) {
              const match = OPEN_SUMMARY_PATTERN.exec(firstValue)
              if (match) {
                summary = match[1]
                inner = inner.slice(1)
              }
            }
          }
          for (const innerNode of inner) transformNode(innerNode)
          const summaryText = summary ?? ''
          result.push({
            type: 'html_details',
            children: [
              {
                type: 'html_summary',
                children: summaryText === '' ? [] : [{ type: 'text', value: summaryText }],
              },
              ...inner,
            ],
          })
          index = closeIndex + 1
          continue
        }
      }
    }
    result.push(child)
    index += 1
  }
  return result
}

export function transformDetails(tree: MdastNode): void {
  transformNode(tree)
}

type ToMarkdownTracker = {
  move(value: string): string
  current(): Record<string, unknown>
}

type ToMarkdownState = {
  createTracker(info: unknown): ToMarkdownTracker
  enter(name: string): () => void
  containerPhrasing(node: unknown, info: unknown): string
  containerFlow(node: unknown, info: unknown): string
}

type DetailsNode = { children?: MdastNode[] }

function handleDetails(node: DetailsNode, _parent: unknown, state: ToMarkdownState, info: unknown): string {
  const tracker = state.createTracker(info)
  const exit = state.enter('html_details')
  const children = node.children ?? []
  const summaryNode = children.find((child) => child.type === 'html_summary')
  const body = children.filter((child) => child.type !== 'html_summary')
  const safeSummary = summaryNode
    ? Array.isArray(summaryNode.children)
      ? summaryNode
      : { ...summaryNode, children: [] }
    : null
  const summaryText = safeSummary
    ? state.containerPhrasing(safeSummary, { ...tracker.current(), before: '<summary>', after: '</summary>' })
    : ''
  let value = tracker.move(`<details>\n<summary>${summaryText}</summary>`)
  if (body.length > 0) {
    value += tracker.move('\n\n')
    value += state.containerFlow({ type: 'root', children: body }, tracker.current())
    value += tracker.move('\n\n</details>')
  } else {
    value += tracker.move('\n\n</details>')
  }
  exit()
  return value
}

export function remarkDetails(this: Processor): (tree: MdastNode) => void {
  const data = this.data() as { toMarkdownExtensions?: unknown[] }
  data.toMarkdownExtensions ??= []
  data.toMarkdownExtensions.push({ handlers: { html_details: handleDetails } })
  return transformDetails
}
