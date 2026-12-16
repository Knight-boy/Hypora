export type HighlightSpan = { start: number; end: number; className: string }

type HastNode = {
  type?: string
  value?: string
  properties?: { className?: unknown }
  children?: HastNode[]
}

export function collectHighlightSpans(tree: unknown): HighlightSpan[] {
  const spans: HighlightSpan[] = []
  let offset = 0

  const walk = (node: HastNode, className: string | null): void => {
    if (node.type === 'text' && typeof node.value === 'string') {
      const length = node.value.length
      if (className !== null && length > 0) {
        spans.push({ start: offset, end: offset + length, className })
      }
      offset += length
      return
    }
    let ownClass = className
    if (node.type === 'element') {
      const classes = node.properties?.className
      if (Array.isArray(classes) && classes.length > 0) {
        const joined = classes.filter((item): item is string => typeof item === 'string').join(' ')
        if (joined !== '') ownClass = joined
      }
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) walk(child, ownClass)
    }
  }

  walk(tree as HastNode, null)
  return spans
}
