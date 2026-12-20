import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { VaultSearchFileResult } from '../../../shared/ipc'
import './search.css'

export type VaultSearchDialogProps = {
  folderPath: string | null
  onSelect: (filePath: string, query: string) => void
  onClose: () => void
}

type FlatMatch = { filePath: string; line: number; text: string; start: number; end: number }

const SEARCH_DEBOUNCE_MS = 250

function relativeTo(filePath: string, folderPath: string): string {
  const normalizedFile = filePath.replace(/\\/g, '/')
  const normalizedFolder = folderPath.replace(/\\/g, '/').replace(/\/+$/, '')
  const prefix = `${normalizedFolder.toLowerCase()}/`
  if (normalizedFile.toLowerCase().startsWith(prefix)) return normalizedFile.slice(normalizedFolder.length + 1)
  return normalizedFile
}

function MatchText({ match }: { match: FlatMatch }): React.JSX.Element {
  return (
    <span className="vault-search-text">
      {match.text.slice(0, match.start)}
      <mark>{match.text.slice(match.start, match.end)}</mark>
      {match.text.slice(match.end)}
    </span>
  )
}

export function VaultSearchDialog({ folderPath, onSelect, onClose }: VaultSearchDialogProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [files, setFiles] = useState<VaultSearchFileResult[]>([])
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState(0)
  const requestRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const trimmed = query.trim()
    if (folderPath === null || trimmed.length === 0) {
      requestRef.current += 1
      setFiles([])
      setTruncated(false)
      setLoading(false)
      setError(null)
      return
    }
    // 查询一变就作废旧请求并清空旧结果：等待期间不能再用旧结果打开文件。
    requestRef.current += 1
    setFiles([])
    setTruncated(false)
    setSelected(0)
    setError(null)
    setLoading(true)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      const requestId = ++requestRef.current
      void window.hypora
        .searchVault(trimmed)
        .then((result) => {
          // 只应用最新请求的结果，避免慢的旧查询覆盖新查询。
          if (requestId !== requestRef.current) return
          setLoading(false)
          if (!result.ok) {
            setError(result.message)
            setFiles([])
            setTruncated(false)
            return
          }
          setError(null)
          setFiles(result.files)
          setTruncated(result.truncated)
          setSelected(0)
        })
        .catch((caught: unknown) => {
          if (requestId !== requestRef.current) return
          setLoading(false)
          setError(caught instanceof Error ? caught.message : String(caught))
          setFiles([])
        })
    }, SEARCH_DEBOUNCE_MS)
  }, [folderPath, query])

  // Esc 在弹窗任意焦点位置都可用（无笔记库时输入框是禁用的）。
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
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    }
  }, [])

  const flat: FlatMatch[] = []
  for (const file of files) {
    for (const match of file.matches) flat.push({ filePath: file.filePath, ...match })
  }
  const current = Math.min(selected, Math.max(0, flat.length - 1))

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${current}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [current, flat.length])

  const openMatch = (match: FlatMatch | undefined): void => {
    if (match === undefined) return
    onSelect(match.filePath, query.trim())
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    // 输入法组词期间交给输入法处理候选词。
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSelected(Math.min(flat.length - 1, current + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setSelected(Math.max(0, current - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      openMatch(flat[current])
    }
  }

  const trimmed = query.trim()
  let flatIndex = 0

  return (
    <div
      className="vault-search-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="vault-search" role="dialog" aria-modal="true" aria-label="全库搜索">
        <input
          ref={inputRef}
          className="vault-search-input"
          aria-label="搜索内容"
          placeholder="在笔记库中搜索…"
          value={query}
          disabled={folderPath === null}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleKeyDown}
        />
        <div ref={listRef} className="vault-search-results">
          {folderPath === null && <div className="vault-search-hint">请先打开一个文件夹</div>}
          {folderPath !== null && loading && <div className="vault-search-hint">搜索中…</div>}
          {folderPath !== null && !loading && error !== null && (
            <div className="vault-search-hint vault-search-error">{error}</div>
          )}
          {folderPath !== null && !loading && error === null && trimmed.length > 0 && flat.length === 0 && (
            <div className="vault-search-hint">没有匹配的内容</div>
          )}
          {files.map((file) => (
            <div key={file.filePath} className="vault-search-group">
              <div className="vault-search-file" title={file.filePath}>
                {relativeTo(file.filePath, folderPath ?? '')}
              </div>
              {file.matches.map((match) => {
                const index = flatIndex
                flatIndex += 1
                const flatMatch: FlatMatch = { filePath: file.filePath, ...match }
                return (
                  <button
                    key={`${match.line}:${match.start}`}
                    type="button"
                    data-index={index}
                    className={`vault-search-match${index === current ? ' is-selected' : ''}`}
                    onClick={() => openMatch(flatMatch)}
                  >
                    <span className="vault-search-line">{match.line}</span>
                    <MatchText match={flatMatch} />
                  </button>
                )
              })}
            </div>
          ))}
          {truncated && <div className="vault-search-hint">结果过多，只显示前 200 条</div>}
        </div>
      </div>
    </div>
  )
}
