let katexPromise: Promise<typeof import('katex').default> | null = null

export function loadKatex(): Promise<typeof import('katex').default> {
  if (katexPromise === null) {
    katexPromise = Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(
      ([mod]) => mod.default ?? (mod as unknown as typeof import('katex').default),
    )
  }
  return katexPromise
}

export async function renderMathHtml(source: string, displayMode: boolean): Promise<string> {
  if (source.trim() === '') return ''
  const katex = await loadKatex()
  return katex.renderToString(source, { displayMode, throwOnError: false })
}
