import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { filterQuickOpen, type QuickOpenItem } from './quickOpen'
import './quickopen.css'

export type QuickOpenProps = {
  items: QuickOpenItem[]
  onSelect: (filePath: string) => void
  onClose: () => void
}

export function QuickOpenDialog({ items, onSelect, onClose }: QuickOpenProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const results = useMemo(() => filterQuickOpen(query, items), [query, items])
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // Esc 在弹窗任意焦点位置都可用（包括 Tab 到选项按钮之后）。
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${selected}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selected, results])

  const choose = (index: number): void => {
    const item = results[index]
    if (item === undefined) return
    onSelect(item.filePath)
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    // 输入法组词期间交给输入法处理候选词。
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSelected((current) => Math.min(results.length - 1, current + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setSelected((current) => Math.max(0, current - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(selected)
    }
  }

  return (
    <div
      className="quick-open-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="quick-open" role="dialog" aria-modal="true" aria-label="快速打开">
        <input
          ref={inputRef}
          className="quick-open-input"
          aria-label="快速打开文件"
          placeholder="输入文件名或路径…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            // 与查询同一次渲染重置选中项，避免旧下标在结果变短时落空。
            setSelected(0)
          }}
          onKeyDown={handleKeyDown}
        />
        <div ref={listRef} className="quick-open-list" role="listbox" aria-label="文件">
          {results.map((item, index) => (
            <button
              key={item.filePath}
              type="button"
              role="option"
              aria-selected={index === selected}
              data-index={index}
              className="quick-open-item"
              title={item.filePath}
              onMouseEnter={() => setSelected(index)}
              onClick={() => choose(index)}
            >
              <span className="quick-open-name">{item.name}</span>
              {item.dir.length > 0 && <span className="quick-open-dir">{item.dir}</span>}
            </button>
          ))}
          {results.length === 0 && <div className="quick-open-empty">没有匹配的文件</div>}
        </div>
      </div>
    </div>
  )
}
