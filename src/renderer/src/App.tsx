import { useCallback } from 'react'
import type { CSSProperties } from 'react'
import { MarkdownEditor, type MarkdownEditorHandle } from './editor/MarkdownEditor'
import { useDocument } from './useDocument'
import { VaultTree } from './vault/VaultTree'
import { WelcomePage } from './welcome/WelcomePage'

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

const editorAreaStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
}

const workspaceStyle: CSSProperties = {
  display: 'flex',
  flex: 1,
  minHeight: 0,
  overflow: 'hidden',
}

const mainColumnStyle: CSSProperties = {
  display: 'flex',
  flex: 1,
  flexDirection: 'column',
  minWidth: 0,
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
      {doc.openError !== null && (
        <div className="open-error" role="alert" style={openErrorStyle}>
          {doc.openError}
        </div>
      )}
      <div className="workspace" style={workspaceStyle}>
        {doc.vault !== null && (
          <aside className="vault-sidebar">
            <VaultTree
              tree={doc.vault.entries}
              currentPath={state.kind === 'doc' ? state.filePath : null}
              onOpen={doc.openPath}
            />
          </aside>
        )}
        <div className="main-column" style={mainColumnStyle}>
          {state.kind === 'empty' ? (
            <WelcomePage
              recentDocuments={doc.recentDocuments}
              onCreateNew={doc.createNew}
              onOpenFile={doc.openDialog}
              onOpenRecent={doc.openPath}
            />
          ) : (
            <div className="editor-area" style={editorAreaStyle} onInputCapture={doc.markEdited}>
              <MarkdownEditor
                key={doc.editorSession.key}
                ref={setEditorRef}
                markdown={doc.editorSession.markdown}
                onChange={doc.onEditorChange}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default App
