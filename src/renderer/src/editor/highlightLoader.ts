import { collectHighlightSpans, type HighlightSpan } from './highlightTokens'

type Highlighter = ReturnType<typeof import('lowlight').createLowlight>

let highlighterPromise: Promise<Highlighter> | null = null

function loadHighlighter(): Promise<Highlighter> {
  if (highlighterPromise === null) {
    highlighterPromise = import('lowlight').then((mod) => mod.createLowlight(mod.common))
  }
  return highlighterPromise
}

export async function highlightCode(language: string, code: string): Promise<HighlightSpan[]> {
  try {
    const highlighter = await loadHighlighter()
    const normalized = language.trim().toLowerCase()
    const tree =
      normalized !== '' && highlighter.registered(normalized)
        ? highlighter.highlight(normalized, code)
        : highlighter.highlightAuto(code)
    return collectHighlightSpans(tree)
  } catch {
    return []
  }
}
