import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { FindStatus } from '../editor/find/plugin'
import './find.css'

export type FindBarProps = {
  replaceMode: boolean
  query: string
  caseSensitive: boolean
  status: FindStatus
  onQueryChange: (query: string, caseSensitive: boolean) => void
  onStep: (direction: 'next' | 'prev') => void
  onReplace: (replacement: string) => void
  onReplaceAll: (replacement: string) => void
  onClose: () => void
}

export function FindBar({
  replaceMode,
  query,
  caseSensitive,
  status,
  onQueryChange,
  onStep,
  onReplace,
  onReplaceAll,
  onClose,
}: FindBarProps): React.JSX.Element {
  const searchRef = useRef<HTMLInputElement>(null)
  const replaceRef = useRef<HTMLInputElement>(null)
  const [replacement, setReplacement] = useState('')

  useEffect(() => {
    if (replaceMode) replaceRef.current?.focus()
    else searchRef.current?.focus()
  }, [replaceMode])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return
      event.preventDefault()
      event.stopPropagation()
      onStep(event.shiftKey ? 'prev' : 'next')
    }
  }

  const countText = status.total === 0 ? '无匹配' : `${status.current + 1} / ${status.total}`

  return (
    <div className="find-bar" role="search" aria-label="查找与替换" onKeyDown={handleKeyDown}>
      <div className="find-row">
        <input
          ref={searchRef}
          className="find-input"
          type="text"
          aria-label="查找"
          placeholder="查找"
          spellCheck={false}
          value={query}
          onChange={(event) => onQueryChange(event.target.value, caseSensitive)}
        />
        <span className="find-count" aria-live="polite">
          {countText}
        </span>
        <button
          type="button"
          className="find-button"
          aria-label="上一个"
          title="上一个 (Shift+Enter)"
          onClick={() => onStep('prev')}
        >
          ↑
        </button>
        <button
          type="button"
          className="find-button"
          aria-label="下一个"
          title="下一个 (Enter)"
          onClick={() => onStep('next')}
        >
          ↓
        </button>
        <button
          type="button"
          className={`find-button find-case${caseSensitive ? ' is-active' : ''}`}
          aria-label="Aa"
          aria-pressed={caseSensitive}
          title="区分大小写"
          onClick={() => onQueryChange(query, !caseSensitive)}
        >
          Aa
        </button>
        <button
          type="button"
          className="find-button"
          aria-label="关闭查找"
          title="关闭 (Esc)"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {replaceMode && (
        <div className="find-row">
          <input
            ref={replaceRef}
            className="find-input"
            type="text"
            aria-label="替换为"
            placeholder="替换为"
            spellCheck={false}
            value={replacement}
            onChange={(event) => setReplacement(event.target.value)}
          />
          <button type="button" className="find-button find-replace-one" onClick={() => onReplace(replacement)}>
            替换
          </button>
          <button type="button" className="find-button find-replace-all" onClick={() => onReplaceAll(replacement)}>
            全部替换
          </button>
        </div>
      )}
    </div>
  )
}
