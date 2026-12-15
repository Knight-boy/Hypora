import { useCallback, useEffect, useState } from 'react'
import { MarkdownEditor, type MarkdownEditorHandle } from './editor/MarkdownEditor'

declare global {
  interface Window {
    __editor?: MarkdownEditorHandle | null
  }
}

function initialFileFromLocation(): string | null {
  const file = new URLSearchParams(window.location.search).get('file')
  return file ? file : null
}

function App(): React.JSX.Element {
  const [markdown, setMarkdown] = useState<string | null>(() => (initialFileFromLocation() ? null : ''))

  useEffect(() => {
    const file = initialFileFromLocation()
    if (!file) return
    let cancelled = false
    void window.hypora.readDocument(file).then((result) => {
      if (cancelled) return
      setMarkdown(result.ok ? result.content : '')
    })
    return () => {
      cancelled = true
    }
  }, [])

  const handleEditorRef = useCallback((handle: MarkdownEditorHandle | null) => {
    window.__editor = handle
  }, [])

  const handleChange = useCallback(() => {}, [])

  return (
    <div id="app">
      {markdown !== null && <MarkdownEditor ref={handleEditorRef} markdown={markdown} onChange={handleChange} />}
    </div>
  )
}

export default App
