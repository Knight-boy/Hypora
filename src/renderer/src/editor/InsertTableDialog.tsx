import { useId, useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import {
  TABLE_COL_MAX,
  TABLE_COL_MIN,
  TABLE_DEFAULT_COLS,
  TABLE_DEFAULT_ROWS,
  TABLE_ROW_MAX,
  TABLE_ROW_MIN,
  clampTableSize,
} from './MarkdownEditor'

export type InsertTableDialogProps = {
  onCancel: () => void
  onConfirm: (row: number, col: number) => void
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
  width: 320,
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
  flex: '0 0 110px',
}

const inputStyle: CSSProperties = {
  flex: 1,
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

export function InsertTableDialog({ onCancel, onConfirm }: InsertTableDialogProps): React.JSX.Element {
  const [rows, setRows] = useState(String(TABLE_DEFAULT_ROWS))
  const [cols, setCols] = useState(String(TABLE_DEFAULT_COLS))
  const rowsId = useId()
  const colsId = useId()

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    const row = clampTableSize(Number(rows), TABLE_ROW_MIN, TABLE_ROW_MAX)
    const col = clampTableSize(Number(cols), TABLE_COL_MIN, TABLE_COL_MAX)
    onConfirm(row, col)
  }

  return (
    <div
      className="insert-table-overlay"
      style={overlayStyle}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onCancel()
        }
      }}
    >
      <form
        className="insert-table-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="插入表格"
        style={panelStyle}
        onSubmit={submit}
      >
        <div style={titleStyle}>插入表格</div>
        <label style={fieldStyle} htmlFor={rowsId}>
          <span style={labelStyle}>行数（含表头）</span>
          <input
            id={rowsId}
            type="number"
            min={TABLE_ROW_MIN}
            max={TABLE_ROW_MAX}
            value={rows}
            style={inputStyle}
            autoFocus
            onChange={(event) => setRows(event.target.value)}
          />
        </label>
        <label style={fieldStyle} htmlFor={colsId}>
          <span style={labelStyle}>列数</span>
          <input
            id={colsId}
            type="number"
            min={TABLE_COL_MIN}
            max={TABLE_COL_MAX}
            value={cols}
            style={inputStyle}
            onChange={(event) => setCols(event.target.value)}
          />
        </label>
        <div style={actionsStyle}>
          <button type="button" style={buttonStyle} onClick={onCancel}>
            取消
          </button>
          <button type="submit" style={primaryButtonStyle}>
            插入
          </button>
        </div>
      </form>
    </div>
  )
}
