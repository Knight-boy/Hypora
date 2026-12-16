export function createSerialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve()
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task, task)
    tail = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }
}

export type MermaidRenderResult = { ok: true; svg: string } | { ok: false; message: string }

type MermaidApi = {
  initialize: (config: Record<string, unknown>) => void
  parse: (text: string) => unknown
  render: (id: string, text: string) => Promise<{ svg: string }>
}

let mermaidPromise: Promise<MermaidApi> | null = null
const queue = createSerialQueue()

function loadMermaid(): Promise<MermaidApi> {
  if (mermaidPromise === null) {
    mermaidPromise = import('mermaid').then((mod) => {
      const mermaid = ((mod as { default?: MermaidApi }).default ?? mod) as unknown as MermaidApi
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true })
      return mermaid
    })
  }
  return mermaidPromise
}

export async function renderMermaid(source: string, id: string): Promise<MermaidRenderResult> {
  return queue(async () => {
    try {
      const mermaid = await loadMermaid()
      const parsed = await mermaid.parse(source)
      if (parsed === false) return { ok: false, message: '语法错误' }
      const { svg } = await mermaid.render(id, source)
      return { ok: true, svg }
    } catch (error) {
      try {
        document.getElementById(id)?.remove()
      } catch {
        // 忽略清理失败
      }
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
  })
}
