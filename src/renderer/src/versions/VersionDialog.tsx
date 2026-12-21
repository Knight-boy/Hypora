import { useEffect, useState } from 'react'
import type { LineEnding, TextEncoding, VersionEntry } from '../../../shared/ipc'
import './versions.css'

export type VersionDialogProps = {
  filePath: string
  onRestore: (version: { content: string; encoding: TextEncoding; lineEnding: LineEnding }) => void
  onClose: () => void
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString('zh-CN', { hour12: false })
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function VersionDialog({ filePath, onRestore, onClose }: VersionDialogProps): React.JSX.Element {
  const [entries, setEntries] = useState<VersionEntry[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [preview, setPreview] = useState<{
    id: string
    content: string
    encoding: TextEncoding
    lineEnding: LineEnding
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let disposed = false
    void window.hypora
      .listVersions(filePath)
      .then((result) => {
        if (disposed) return
        setLoading(false)
        if (!result.ok) {
          setError(result.message)
          return
        }
        setEntries(result.versions)
        setSelectedId(result.versions[0]?.id ?? null)
      })
      .catch((caught: unknown) => {
        if (disposed) return
        setLoading(false)
        setError(caught instanceof Error ? caught.message : String(caught))
      })
    return () => {
      disposed = true
    }
  }, [filePath])

  useEffect(() => {
    if (selectedId === null) {
      setPreview(null)
      return
    }
    let disposed = false
    void window.hypora
      .readVersion(filePath, selectedId)
      .then((result) => {
        if (disposed) return
        if (!result.ok) {
          setError(result.message)
          setPreview(null)
          return
        }
        setError(null)
        setPreview({
          id: selectedId,
          content: result.content,
          encoding: result.encoding,
          lineEnding: result.lineEnding,
        })
      })
      .catch((caught: unknown) => {
        if (disposed) return
        setError(caught instanceof Error ? caught.message : String(caught))
      })
    return () => {
      disposed = true
    }
  }, [filePath, selectedId])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const fileName = filePath.split(/[\\/]/).pop() ?? filePath

  return (
    <div
      className="version-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="version-dialog" role="dialog" aria-modal="true" aria-label="历史版本">
        <div className="version-header">
          <span className="version-path" title={filePath}>
            {fileName}
          </span>
          <button type="button" className="version-close" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="version-body">
          <ul className="version-list">
            {loading && <li className="version-empty">加载中…</li>}
            {!loading && entries.length === 0 && <li className="version-empty">暂无历史版本</li>}
            {entries.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className={`version-item${entry.id === selectedId ? ' is-selected' : ''}`}
                  onClick={() => setSelectedId(entry.id)}
                >
                  <span className="version-time">{formatTime(entry.savedAt)}</span>
                  <span className="version-size">{formatSize(entry.size)}</span>
                </button>
              </li>
            ))}
          </ul>
          <pre className="version-preview">{preview?.content ?? ''}</pre>
        </div>
        {error !== null && <div className="version-error">{error}</div>}
        <div className="version-actions">
          <button
            type="button"
            className="version-action"
            disabled={preview === null || preview.id !== selectedId}
            onClick={() => {
              if (preview !== null && preview.id === selectedId) {
                onRestore({ content: preview.content, encoding: preview.encoding, lineEnding: preview.lineEnding })
              }
            }}
          >
            恢复
          </button>
          <button
            type="button"
            className="version-action"
            disabled={selectedId === null}
            onClick={() => {
              if (selectedId !== null) void window.hypora.revealVersion(filePath, selectedId)
            }}
          >
            在文件夹中显示
          </button>
          <button type="button" className="version-action" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
