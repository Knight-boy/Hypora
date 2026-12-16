export type Heading = { level: number; text: string }
export type HeadingEntry = Heading & { offset: number }

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/
const ATX_HEADING = /^ {0,3}(#{1,6})[ \t]+(.*)$/

// ATX 标题允许以空格分隔的结尾 # 序列（CommonMark），需要去掉。
function headingText(raw: string): string {
  return raw.replace(/[ \t]+#+[ \t]*$/, '').trim()
}

export function extractHeadingEntries(markdown: string): HeadingEntry[] {
  const rawLines = markdown.split('\n')
  const lines = rawLines.map((raw) => (raw.endsWith('\r') ? raw.slice(0, -1) : raw))
  const headings: HeadingEntry[] = []
  const lineOffsets: number[] = []
  let offset = 0
  for (let i = 0; i < rawLines.length; i += 1) {
    lineOffsets.push(offset)
    offset += rawLines[i].length + 1
  }
  let start = 0

  // 文件开头以 --- 包裹的 YAML 头信息不产生标题；没有闭合分隔线时按普通内容处理。
  if (lines.length > 0 && lines[0].trim() === '---') {
    let end = 1
    while (end < lines.length && lines[end].trim() !== '---' && lines[end].trim() !== '...') end += 1
    if (end < lines.length) start = end + 1
  }

  let fence: { char: string; length: number } | null = null
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i]
    if (fence !== null) {
      const close = FENCE_CLOSE.exec(line)
      if (close !== null && close[1][0] === fence.char && close[1].length >= fence.length) {
        fence = null
      }
      continue
    }
    const open = FENCE_OPEN.exec(line)
    if (open !== null && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = { char: open[1][0], length: open[1].length }
      continue
    }
    const heading = ATX_HEADING.exec(line)
    if (heading !== null) {
      headings.push({ level: heading[1].length, text: headingText(heading[2]), offset: lineOffsets[i] })
    }
  }

  return headings
}

export function extractHeadings(markdown: string): Heading[] {
  return extractHeadingEntries(markdown).map(({ level, text }) => ({ level, text }))
}
