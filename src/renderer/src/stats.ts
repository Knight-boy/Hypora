export type DocumentStats = {
  words: number // 中日韩文字各计 1，连续的英文/数字计 1
  characters: number // 非空白字符数
  lines: number
  paragraphs: number
}

const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/
const WORD_CHAR = /[\p{L}\p{N}_]/u
const WHITESPACE = /\s/

export const readingMinutes = (words: number): number => {
  if (words <= 0) return 0
  return Math.max(1, Math.ceil(words / 300))
}

export type SelectionStats = {
  selectedChars: number
  selectedWords: number
  line: number
  column: number
}

// prefix 是选区起点之前的全文，selectedText 是选中的内容（可能为空）。
export function selectionStats(prefix: string, selectedText: string): SelectionStats {
  const normalized = prefix.replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  const selected = countDocument(selectedText)
  return {
    selectedChars: selected.characters,
    selectedWords: selected.words,
    line: lines.length,
    column: (lines[lines.length - 1] ?? '').length + 1,
  }
}

export function countDocument(text: string): DocumentStats {
  const normalized = text.replace(/\r\n?/g, '\n')
  let words = 0
  let characters = 0
  let inWord = false
  for (const char of normalized) {
    if (WHITESPACE.test(char)) {
      inWord = false
      continue
    }
    characters += 1
    if (CJK.test(char)) {
      words += 1
      inWord = false
      continue
    }
    if (WORD_CHAR.test(char)) {
      if (!inWord) {
        words += 1
        inWord = true
      }
      continue
    }
    inWord = false
  }
  const lines = normalized.length === 0 ? 0 : normalized.split('\n').length
  const paragraphs = normalized.split(/\n\s*\n/).filter((part) => part.trim() !== '').length
  return { words, characters, lines, paragraphs }
}
