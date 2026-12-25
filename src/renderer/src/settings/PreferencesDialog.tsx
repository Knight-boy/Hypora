import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import {
  AUTO_SAVE_DELAY_MAX,
  AUTO_SAVE_DELAY_MIN,
  BACKGROUND_TAB_LIMIT_MAX,
  BACKGROUND_TAB_LIMIT_MIN,
  CODE_FONT_MAX_CHARS,
  EDITOR_CONTENT_WIDTH_MAX,
  EDITOR_CONTENT_WIDTH_MIN,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  LINE_HEIGHT_MAX,
  LINE_HEIGHT_MIN,
  PRINT_TIMEOUT_MAX,
  PRINT_TIMEOUT_MIN,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  type ThemeSetting,
} from '../../../shared/settings'

export type PreferencesValues = {
  theme: ThemeSetting
  fontSize: number
  editorContentWidth: number
  autoSave: boolean
  autoSaveDelayMs: number
  lineHeight: number
  codeFontFamily: string
  sidebarWidth: number
  exportDirectory: string | null
  printTimeoutMs: number
  backgroundTabLimit: number
}

export type PreferencesDialogProps = {
  values: PreferencesValues
  onChange: (patch: Partial<PreferencesValues>) => void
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
  width: 460,
  maxHeight: '82vh',
  overflowY: 'auto',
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

const sectionStyle: CSSProperties = {
  margin: '16px 0 8px',
  fontSize: 12,
  fontWeight: 600,
  letterSpacing: 0.4,
  color: 'var(--hypora-muted)',
  textTransform: 'uppercase',
}

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minHeight: 30,
  marginBottom: 10,
  fontSize: 14,
}

const labelStyle: CSSProperties = {
  flex: '0 0 92px',
}

const valueStyle: CSSProperties = {
  flex: '0 0 56px',
  textAlign: 'right',
  color: 'var(--hypora-muted)',
  fontVariantNumeric: 'tabular-nums',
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

const smallButtonStyle: CSSProperties = {
  ...buttonStyle,
  padding: '3px 10px',
  fontSize: 13,
  whiteSpace: 'nowrap',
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
  marginTop: 8,
}

const THEMES: { value: ThemeSetting; label: string }[] = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' },
]

function RangeRow(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  display: string
  onChange: (value: number) => void
}): React.JSX.Element {
  return (
    <label style={rowStyle}>
      <span style={labelStyle}>{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        aria-label={props.label}
        style={{ flex: 1, minWidth: 0 }}
        onChange={(event) => props.onChange(Number(event.target.value))}
      />
      <span style={valueStyle}>{props.display}</span>
    </label>
  )
}

// 文本类设置先本地编辑，失焦或回车才提交，避免每次按键都写设置。
function DraftInput(props: {
  label: string
  value: string
  placeholder?: string
  onCommit: (value: string) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState(props.value)
  useEffect(() => {
    setDraft(props.value)
  }, [props.value])
  const commit = (): void => {
    if (draft !== props.value) props.onCommit(draft)
  }
  return (
    <input
      type="text"
      aria-label={props.label}
      value={draft}
      placeholder={props.placeholder}
      style={inputStyle}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          commit()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          setDraft(props.value)
        }
      }}
    />
  )
}

export function PreferencesDialog({
  values,
  onChange,
  onClose,
}: PreferencesDialogProps): React.JSX.Element {
  const changeFontSize = (delta: number): void => {
    const next = Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, values.fontSize + delta))
    if (next !== values.fontSize) onChange({ fontSize: next })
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

        <div style={sectionStyle}>外观</div>
        <div style={rowStyle} role="radiogroup" aria-label="主题">
          <span style={labelStyle}>主题</span>
          {THEMES.map((item) => (
            <label key={item.value} style={choiceStyle}>
              <input
                type="radio"
                name="preferences-theme"
                value={item.value}
                checked={values.theme === item.value}
                onChange={() => onChange({ theme: item.value })}
              />
              {item.label}
            </label>
          ))}
        </div>
        <div style={rowStyle}>
          <span style={labelStyle}>字号</span>
          <button
            type="button"
            style={buttonStyle}
            aria-label="减小字号"
            disabled={values.fontSize <= FONT_SIZE_MIN}
            onClick={() => changeFontSize(-1)}
          >
            −
          </button>
          <span className="preferences-font-size" style={{ minWidth: 44, textAlign: 'center' }}>
            {values.fontSize}px
          </span>
          <button
            type="button"
            style={buttonStyle}
            aria-label="增大字号"
            disabled={values.fontSize >= FONT_SIZE_MAX}
            onClick={() => changeFontSize(1)}
          >
            +
          </button>
        </div>
        <RangeRow
          label="行距"
          value={values.lineHeight}
          min={LINE_HEIGHT_MIN}
          max={LINE_HEIGHT_MAX}
          step={0.1}
          display={values.lineHeight.toFixed(1)}
          onChange={(lineHeight) => onChange({ lineHeight })}
        />
        <RangeRow
          label="内容最大宽度"
          value={values.editorContentWidth}
          min={EDITOR_CONTENT_WIDTH_MIN}
          max={EDITOR_CONTENT_WIDTH_MAX}
          step={10}
          display={`${values.editorContentWidth}px`}
          onChange={(editorContentWidth) => onChange({ editorContentWidth })}
        />
        <div style={rowStyle}>
          <span style={labelStyle}>侧边栏宽</span>
          <input
            type="range"
            min={SIDEBAR_WIDTH_MIN}
            max={SIDEBAR_WIDTH_MAX}
            step={8}
            value={values.sidebarWidth}
            aria-label="侧边栏宽度"
            style={{ flex: 1, minWidth: 0 }}
            onChange={(event) => onChange({ sidebarWidth: Number(event.target.value) })}
          />
          <span style={valueStyle}>{values.sidebarWidth}px</span>
        </div>

        <div style={sectionStyle}>编辑器</div>
        <div style={rowStyle}>
          <span style={labelStyle}>代码字体</span>
          <DraftInput
            label="代码字体"
            value={values.codeFontFamily}
            placeholder="Consolas"
            onCommit={(codeFontFamily) => {
              if (codeFontFamily.trim().length > 0 && codeFontFamily.length <= CODE_FONT_MAX_CHARS) {
                onChange({ codeFontFamily: codeFontFamily.trim() })
              }
            }}
          />
        </div>
        <RangeRow
          label="自动保存延迟"
          value={values.autoSaveDelayMs}
          min={AUTO_SAVE_DELAY_MIN}
          max={AUTO_SAVE_DELAY_MAX}
          step={100}
          display={`${(values.autoSaveDelayMs / 1000).toFixed(1)} 秒`}
          onChange={(autoSaveDelayMs) => onChange({ autoSaveDelayMs })}
        />
        <label style={rowStyle}>
          <span style={labelStyle}>自动保存</span>
          <input
            type="checkbox"
            checked={values.autoSave}
            onChange={(event) => onChange({ autoSave: event.target.checked })}
          />
          <span>编辑后自动写回文件</span>
        </label>
        <RangeRow
          label="后台标签保留"
          value={values.backgroundTabLimit}
          min={BACKGROUND_TAB_LIMIT_MIN}
          max={BACKGROUND_TAB_LIMIT_MAX}
          step={1}
          display={`${values.backgroundTabLimit} 个`}
          onChange={(backgroundTabLimit) => onChange({ backgroundTabLimit })}
        />

        <div style={sectionStyle}>文件</div>
        <div style={rowStyle}>
          <span style={labelStyle}>导出目录</span>
          <DraftInput
            label="导出目录"
            value={values.exportDirectory ?? ''}
            placeholder="默认与文档同目录"
            onCommit={(text) =>
              onChange({ exportDirectory: text.trim() === '' ? null : text.trim() })
            }
          />
          <button
            type="button"
            style={smallButtonStyle}
            onClick={() => {
              void window.hypora.pickFolder().then((result) => {
                if (!result.canceled) onChange({ exportDirectory: result.folderPath })
              })
            }}
          >
            浏览…
          </button>
          <button
            type="button"
            style={smallButtonStyle}
            disabled={values.exportDirectory === null}
            onClick={() => onChange({ exportDirectory: null })}
          >
            清除
          </button>
        </div>
        <RangeRow
          label="打印超时"
          value={values.printTimeoutMs}
          min={PRINT_TIMEOUT_MIN}
          max={PRINT_TIMEOUT_MAX}
          step={60000}
          display={`${Math.round(values.printTimeoutMs / 60000)} 分钟`}
          onChange={(printTimeoutMs) => onChange({ printTimeoutMs })}
        />

        <div style={actionsStyle}>
          <button type="button" style={primaryButtonStyle} onClick={onClose} autoFocus>
            完成
          </button>
        </div>
      </div>
    </div>
  )
}
