import { useId, useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'

export type LinkDialogProps = {
  onCancel: () => void
  onConfirm: (href: string, text?: string) => void
}

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1000,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'rgba(0, 0, 0, 0.35)',
}

const panelStyle: CSSProperties = {
  boxSizing: 'border-box',
  width: 380,
  padding: '18px 20px',
  borderRadius: 8,
  border: '1px solid var(--hypora-border-strong)',
  background: 'var(--hypora-bg)',
  color: 'var(--hypora-fg)',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
}

const titleStyle: CSSProperties = {
  margin: '0 0 14px',
  fontSize: 16,
  fontWeight: 600,
}

const fieldStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  marginBottom: 10,
  fontSize: 14,
}

const labelStyle: CSSProperties = {
  flex: '0 0 120px',
}

const inputStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  boxSizing: 'border-box',
  padding: '4px 8px',
  border: '1px solid var(--hypora-border-strong)',
  borderRadius: 4,
  background: 'var(--hypora-bg)',
  color: 'var(--hypora-fg)',
  font: 'inherit',
  fontSize: 14,
}

const actionsStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  marginTop: 16,
}

const buttonStyle: CSSProperties = {
  padding: '4px 14px',
  border: '1px solid var(--hypora-border-strong)',
  borderRadius: 4,
  background: 'var(--hypora-surface)',
  color: 'var(--hypora-fg)',
  fontSize: 14,
  cursor: 'pointer',
}

const primaryButtonStyle: CSSProperties = {
  ...buttonStyle,
  borderColor: 'var(--hypora-accent)',
  background: 'var(--hypora-accent)',
  color: '#ffffff',
}

export function LinkDialog({ onCancel, onConfirm }: LinkDialogProps): React.JSX.Element {
  const [href, setHref] = useState('')
  const [text, setText] = useState('')
  const hrefId = useId()
  const textId = useId()

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    const trimmed = href.trim()
    if (trimmed === '') return
    onConfirm(trimmed, text)
  }

  return (
    <div
      className="link-dialog-overlay"
      style={overlayStyle}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onCancel()
        }
      }}
    >
      <form
        className="link-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="插入链接"
        style={panelStyle}
        onSubmit={submit}
      >
        <div style={titleStyle}>插入链接</div>
        <label style={fieldStyle} htmlFor={hrefId}>
          <span style={labelStyle}>链接地址</span>
          <input
            id={hrefId}
            type="text"
            value={href}
            placeholder="https://example.com"
            style={inputStyle}
            autoFocus
            required
            onChange={(event) => setHref(event.target.value)}
          />
        </label>
        <label style={fieldStyle} htmlFor={textId}>
          <span style={labelStyle}>链接文字（可选）</span>
          <input
            id={textId}
            type="text"
            value={text}
            placeholder="未选中文本时使用，留空则显示链接地址"
            style={inputStyle}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <div style={actionsStyle}>
          <button type="button" style={buttonStyle} onClick={onCancel}>
            取消
          </button>
          <button type="submit" style={primaryButtonStyle}>
            确定
          </button>
        </div>
      </form>
    </div>
  )
}
