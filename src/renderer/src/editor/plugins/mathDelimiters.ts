export type InlineMathToken =
  | { type: 'text'; value: string }
  | { type: 'math_inline'; value: string }

export type MathPasteBlock =
  | { type: 'paragraph'; tokens: InlineMathToken[] }
  | { type: 'math_block'; value: string }

export type MathPasteResult = {
  hasMath: boolean
  blocks: MathPasteBlock[]
}

function findClosingDollar(text: string, from: number): number {
  for (let i = from; i < text.length; i += 1) {
    if (text[i] === '\\') {
      i += 1
      continue
    }
    if (text[i] === '$') return i
  }
  return -1
}

export function parseInlineMath(text: string): InlineMathToken[] {
  const tokens: InlineMathToken[] = []
  let buffer = ''

  const flush = (): void => {
    if (buffer !== '') {
      tokens.push({ type: 'text', value: buffer })
      buffer = ''
    }
  }

  const pushMath = (raw: string): boolean => {
    const value = raw.trim()
    if (value === '') return false
    flush()
    tokens.push({ type: 'math_inline', value })
    return true
  }

  let i = 0
  while (i < text.length) {
    const ch = text[i]

    if (ch === '`') {
      let run = 1
      while (text[i + run] === '`') run += 1
      const fence = '`'.repeat(run)
      const close = text.indexOf(fence, i + run)
      if (close !== -1) {
        const end = close + run
        buffer += text.slice(i, end)
        i = end
      } else {
        buffer += fence
        i += run
      }
      continue
    }

    if (ch === '\\') {
      const next = text[i + 1]
      if (next === '(' || next === '[') {
        const closer = next === '(' ? '\\)' : '\\]'
        const close = text.indexOf(closer, i + 2)
        if (close !== -1 && pushMath(text.slice(i + 2, close))) {
          i = close + 2
          continue
        }
      }
      if (next === undefined) {
        buffer += ch
        i += 1
      } else {
        buffer += ch + next
        i += 2
      }
      continue
    }

    if (ch === '$') {
      if (text[i + 1] === '$') {
        const close = text.indexOf('$$', i + 2)
        if (close > i + 2 && pushMath(text.slice(i + 2, close))) {
          i = close + 2
          continue
        }
        buffer += '$$'
        i += 2
        continue
      }
      const close = findClosingDollar(text, i + 1)
      if (close > i + 1 && pushMath(text.slice(i + 1, close))) {
        i = close + 1
        continue
      }
      buffer += '$'
      i += 1
      continue
    }

    buffer += ch
    i += 1
  }

  flush()
  return tokens
}

type DelimitedBlockMatch = { value: string; next: number }

function matchDelimitedBlock(
  lines: string[],
  start: number,
  opener: string,
  closer: string,
): DelimitedBlockMatch | null {
  const first = lines[start].trim()
  if (!first.startsWith(opener)) return null

  if (first.length > opener.length + closer.length && first.endsWith(closer)) {
    const value = first.slice(opener.length, first.length - closer.length).trim()
    if (value === '') return null
    return { value, next: start + 1 }
  }

  const openingRest = first.slice(opener.length).trim()
  for (let j = start + 1; j < lines.length; j += 1) {
    const closingLine = lines[j].trim()
    if (!closingLine.endsWith(closer)) continue
    const bodyLines = lines.slice(start + 1, j)
    const lastLine = closingLine.slice(0, closingLine.length - closer.length)
    const value = [openingRest, ...bodyLines, lastLine].join('\n').trim()
    if (value === '') return null
    return { value, next: j + 1 }
  }
  return null
}

function isBlankParagraph(block: MathPasteBlock): boolean {
  if (block.type !== 'paragraph') return false
  return block.tokens.every((token) => token.type === 'text' && token.value.trim() === '')
}

export function parseMathPaste(input: string): MathPasteResult {
  const normalized = input.replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  const blocks: MathPasteBlock[] = []
  let hasMath = false

  let i = 0
  while (i < lines.length) {
    const dollarBlock = matchDelimitedBlock(lines, i, '$$', '$$')
    if (dollarBlock) {
      blocks.push({ type: 'math_block', value: dollarBlock.value })
      hasMath = true
      i = dollarBlock.next
      continue
    }
    const latexBlock = matchDelimitedBlock(lines, i, '\\[', '\\]')
    if (latexBlock) {
      blocks.push({ type: 'math_block', value: latexBlock.value })
      hasMath = true
      i = latexBlock.next
      continue
    }
    const tokens = parseInlineMath(lines[i])
    if (tokens.some((token) => token.type === 'math_inline')) hasMath = true
    blocks.push({ type: 'paragraph', tokens })
    i += 1
  }

  while (blocks.length > 0 && isBlankParagraph(blocks[0])) blocks.shift()
  while (blocks.length > 0 && isBlankParagraph(blocks[blocks.length - 1])) blocks.pop()

  return { hasMath, blocks }
}
