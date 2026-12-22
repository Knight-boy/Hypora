import { forwardRef, useImperativeHandle, useRef } from 'react'
import { extractHeadingEntries } from '../outline/extractHeadings'
import { selectionStats, type SelectionStats } from '../stats'
import './source.css'

export type SourceEditorHandle = {
  scrollToHeading: (level: number, text: string, index: number) => void
}

export type SourceEditorProps = {
  sessionKey: number
  markdown: string
  onChange: (markdown: string) => void
  onSelectionStatsChange?: (stats: SelectionStats) => void
}

export const SourceEditor = forwardRef<SourceEditorHandle, SourceEditorProps>(function SourceEditor(
  { sessionKey, markdown, onChange, onSelectionStatsChange },
  ref,
) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const reportSelection = (textarea: HTMLTextAreaElement): void => {
    if (!onSelectionStatsChange) return
    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    onSelectionStatsChange(
      selectionStats(textarea.value.slice(0, start), textarea.value.slice(start, end)),
    )
  }

  useImperativeHandle(
    ref,
    () => ({
      scrollToHeading: (level: number, _text: string, index: number): void => {
        const textarea = textareaRef.current
        if (!textarea) return
        const entries = extractHeadingEntries(textarea.value)
        let levelCount = 0
        let targetOffset: number | null = null
        for (const entry of entries) {
          if (entry.level !== level) continue
          if (levelCount === index) {
            targetOffset = entry.offset
            break
          }
          levelCount += 1
        }
        if (targetOffset === null) return
        textarea.focus()
        textarea.setSelectionRange(targetOffset, targetOffset)
        const style = window.getComputedStyle(textarea)
        const lineHeight = Number.parseFloat(style.lineHeight) || 24
        const lineIndex = textarea.value.slice(0, targetOffset).split('\n').length - 1
        textarea.scrollTop = Math.max(0, lineIndex * lineHeight - 80)
      },
    }),
    [],
  )

  return (
    <div className="hypora-source-scroll">
      <textarea
        key={sessionKey}
        ref={textareaRef}
        className="hypora-source-editor"
        aria-label="Markdown 源码"
        spellCheck={false}
        autoFocus
        defaultValue={markdown}
        onChange={(event) => onChange(event.target.value)}
        onSelect={(event) => reportSelection(event.currentTarget)}
        onKeyUp={(event) => reportSelection(event.currentTarget)}
        onClick={(event) => reportSelection(event.currentTarget)}
      />
    </div>
  )
})
