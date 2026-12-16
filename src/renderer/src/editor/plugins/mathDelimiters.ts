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

function normalizeInlineLatex(text: string): string {
  let output = ''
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
        output += text.slice(i, end)
        i = end
      } else {
        output += fence
        i += run
      }
      continue
    }

    if (ch === '\\') {
      const next = text[i + 1]
      if (next === '(' || next === '[') {
        const closer = next === '(' ? '\\)' : '\\]'
        const close = text.indexOf(closer, i + 2)
        if (close !== -1) {
          const value = text.slice(i + 2, close).trim()
          if (value !== '') {
            output += `$${value}$`
            i = close + 2
            continue
          }
        }
        output += ch + next
        i += 2
        continue
      }
      if (next === undefined) {
        output += ch
        i += 1
      } else {
        output += ch + next
        i += 2
      }
      continue
    }

    output += ch
    i += 1
  }
  return output
}

// 把粘贴文本中的 \(...\)、\[...\] 以及独立成行的 $$...$$ 规范为 remark-math 能解析的 Markdown 公式。
export function normalizeDelimitedMath(input: string): string {
  const lines = input.replace(/\r\n?/g, '\n').split('\n')
  const output: string[] = []
  let i = 0
  while (i < lines.length) {
    const dollarBlock = matchDelimitedBlock(lines, i, '$$', '$$')
    if (dollarBlock) {
      output.push('$$', dollarBlock.value, '$$')
      i = dollarBlock.next
      continue
    }
    const latexBlock = matchDelimitedBlock(lines, i, '\\[', '\\]')
    if (latexBlock) {
      output.push('$$', latexBlock.value, '$$')
      i = latexBlock.next
      continue
    }
    output.push(normalizeInlineLatex(lines[i]))
    i += 1
  }
  return output.join('\n')
}
