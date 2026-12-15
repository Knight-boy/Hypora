import { useCallback } from 'react'
import type { CSSProperties } from 'react'
import { MarkdownEditor, type MarkdownEditorHandle } from './editor/MarkdownEditor'
import { useDocument } from './useDocument'

declare global {
  interface Window {
    __editor?: MarkdownEditorHandle | null
  }
}

const appStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  overflow: 'hidden',
}

const statusBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  flexShrink: 0,
  minHeight: 32,
  padding: '0 16px',
  borderBottom: '1px solid #e5e7eb',
  background: '#f8f9fa',
  color: '#57606a',
  fontSize: 13,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
}

const statusDirtyStyle: CSSProperties = {
  color: '#b45309',
}

const statusErrorStyle: CSSProperties = {
  color: '#cf222e',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}

const openErrorStyle: CSSProperties = {
  flexShrink: 0,
  padding: '8px 16px',
  background: '#ffebe9',
  color: '#cf222e',
  fontSize: 14,
  borderBottom: '1px solid #ffcecb',
}

const emptyHintStyle: CSSProperties = {
  flexShrink: 0,
  padding: '16px 16px 0',
  color: '#57606a',
  fontSize: 14,
  textAlign: 'center',
}

const editorAreaStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
}

function App(): React.JSX.Element {
  const doc = useDocument()
  const { state, editorRef } = doc

  const setEditorRef = useCallback(
    (handle: MarkdownEditorHandle | null) => {
      editorRef.current = handle
      window.__editor = handle
    },
    [editorRef],
  )

  return (
    <div id="app" style={appStyle}>
      <div className="status-bar" style={statusBarStyle}>
        {state.kind === 'doc' && (
          <>
            <span className="status-file">{state.filePath ?? '未命名'}</span>
            {state.dirty && (
              <span className="status-dirty" style={statusDirtyStyle}>
                未保存
              </span>
            )}
            {state.saveError !== null && (
              <span className="status-error" style={statusErrorStyle}>
                保存失败：{state.saveError}
              </span>
            )}
          </>
        )}
      </div>
      {doc.openError !== null ? (
        <div className="open-error" role="alert" style={openErrorStyle}>
          {doc.openError}
        </div>
      ) : state.kind === 'empty' ? (
        <div className="empty-hint" style={emptyHintStyle}>
          按 Ctrl+O 打开文件，或按 Ctrl+N 新建文档
        </div>
      ) : null}
      {/* 空状态下也保留一个可输入的编辑器，启动后即可直接输入（Task 6 会换成欢迎页）。 */}
      <div className="editor-area" style={editorAreaStyle} onInputCapture={doc.markEdited}>
        <MarkdownEditor
          key={doc.editorSession.key}
          ref={setEditorRef}
          markdown={doc.editorSession.markdown}
          onChange={doc.onEditorChange}
        />
      </div>
    </div>
  )
}

export default App
