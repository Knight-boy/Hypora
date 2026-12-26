import { useEffect, useState } from 'react'
import './about.css'

export type AboutDialogProps = {
  onClose: () => void
}

export function AboutDialog({ onClose }: AboutDialogProps): React.JSX.Element {
  const [version, setVersion] = useState<string | null>(null)

  useEffect(() => {
    let disposed = false
    void window.hypora
      .getAppVersion()
      .then((value) => {
        if (!disposed) setVersion(value)
      })
      .catch((error: unknown) => {
        if (disposed) return
        console.error('[Hypora] 读取版本号失败', error)
        setVersion('未知')
      })
    return () => {
      disposed = true
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <div
      className="about-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="about-dialog" role="dialog" aria-modal="true" aria-label="关于 Hypora">
        <div className="about-header">
          <h2 className="about-title">Hypora</h2>
          <button type="button" className="about-close" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </div>
        <p className="about-description">
          一个轻量的本地 Markdown 桌面编辑器，提供所见即所得的写作体验，适合日常中文写作与本地笔记管理。
        </p>
        <dl className="about-details">
          <div className="about-row">
            <dt>版本</dt>
            <dd className="about-version">{version ?? '读取中…'}</dd>
          </div>
        </dl>
        <div className="about-footer">
          <button type="button" className="about-button" onClick={onClose} autoFocus>
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
