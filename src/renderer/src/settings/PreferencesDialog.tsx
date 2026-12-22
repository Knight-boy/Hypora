import type { CSSProperties } from 'react'
import {
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  type ThemeSetting,
} from '../../../shared/settings'

export type PreferencesDialogProps = {
  theme: ThemeSetting
  fontSize: number
  autoSave: boolean
  onThemeChange: (theme: ThemeSetting) => void
  onFontSizeChange: (size: number) => void
  onAutoSaveChange: (autoSave: boolean) => void
  onClose: () => void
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
  width: 360,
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
  marginBottom: 14,
  fontSize: 14,
}

const labelStyle: CSSProperties = {
  flex: '0 0 88px',
}

const choiceStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  marginRight: 12,
  cursor: 'pointer',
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

const actionsStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  marginTop: 18,
}

const THEMES: { value: ThemeSetting; label: string }[] = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' },
]

export function PreferencesDialog({
  theme,
  fontSize,
  autoSave,
  onThemeChange,
  onFontSizeChange,
  onAutoSaveChange,
  onClose,
}: PreferencesDialogProps): React.JSX.Element {
  const changeFontSize = (delta: number): void => {
    const next = Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, fontSize + delta))
    if (next !== fontSize) onFontSizeChange(next)
  }

  return (
    <div
      className="preferences-overlay"
      style={overlayStyle}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
    >
      <div
        className="preferences-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="首选项"
        style={panelStyle}
      >
        <div style={titleStyle}>首选项</div>
        <div style={fieldStyle} role="radiogroup" aria-label="主题">
          <span style={labelStyle}>主题</span>
          {THEMES.map((item) => (
            <label key={item.value} style={choiceStyle}>
              <input
                type="radio"
                name="preferences-theme"
                value={item.value}
                checked={theme === item.value}
                onChange={() => onThemeChange(item.value)}
              />
              {item.label}
            </label>
          ))}
        </div>
        <div style={fieldStyle}>
          <span style={labelStyle}>字号</span>
          <button
            type="button"
            style={buttonStyle}
            aria-label="减小字号"
            disabled={fontSize <= FONT_SIZE_MIN}
            onClick={() => changeFontSize(-1)}
          >
            −
          </button>
          <span className="preferences-font-size" style={{ minWidth: 44, textAlign: 'center' }}>
            {fontSize}px
          </span>
          <button
            type="button"
            style={buttonStyle}
            aria-label="增大字号"
            disabled={fontSize >= FONT_SIZE_MAX}
            onClick={() => changeFontSize(1)}
          >
            +
          </button>
        </div>
        <label style={fieldStyle}>
          <span style={labelStyle}>自动保存</span>
          <input
            type="checkbox"
            checked={autoSave}
            onChange={(event) => onAutoSaveChange(event.target.checked)}
          />
          <span>编辑后自动写回文件</span>
        </label>
        <div style={actionsStyle}>
          <button type="button" style={primaryButtonStyle} onClick={onClose} autoFocus>
            完成
          </button>
        </div>
      </div>
    </div>
  )
}
