import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { InsertTableDialog } from './editor/InsertTableDialog'
import { MarkdownEditor, type MarkdownEditorHandle } from './editor/MarkdownEditor'
import { Outline } from './outline/Outline'
import { SourceEditor, type SourceEditorHandle } from './source/SourceEditor'
import { TabBar } from './tabs/TabBar'
import './sidebar.css'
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
  borderBottom: '1px solid var(--hypora-border)',
  background: 'var(--hypora-surface)',
  color: 'var(--hypora-muted)',
  fontSize: 13,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
}

const statusDirtyStyle: CSSProperties = {
  color: 'var(--hypora-warning-fg)',
}

const statusErrorStyle: CSSProperties = {
  color: 'var(--hypora-danger)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}

const statusNoticeStyle: CSSProperties = {
  color: 'var(--hypora-accent)',
}

const statusModeStyle: CSSProperties = {
  color: 'var(--hypora-accent)',
}

const openErrorStyle: CSSProperties = {
  flexShrink: 0,
  padding: '8px 16px',
  background: 'var(--hypora-danger-bg)',
  color: 'var(--hypora-danger)',
  fontSize: 14,
  borderBottom: '1px solid var(--hypora-danger-border)',
}

const externalBannerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  flexShrink: 0,
  padding: '8px 16px',
  background: 'var(--hypora-warning-bg)',
  color: 'var(--hypora-warning-fg)',
  fontSize: 14,
  borderBottom: '1px solid var(--hypora-warning-border)',
}

const externalBannerButtonStyle: CSSProperties = {
  padding: '3px 10px',
  border: '1px solid var(--hypora-warning-border)',
  borderRadius: 4,
  background: 'var(--hypora-bg)',
  color: 'var(--hypora-warning-fg)',
  fontSize: 13,
  cursor: 'pointer',
}

const recoveryBannerStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 12,
  flexShrink: 0,
  padding: '8px 16px',
  background: 'var(--hypora-warning-bg)',
  color: 'var(--hypora-warning-fg)',
  fontSize: 14,
  borderBottom: '1px solid var(--hypora-warning-border)',
}

const recoveryItemStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
}

const recoveryButtonStyle: CSSProperties = {
  padding: '3px 10px',
  border: '1px solid var(--hypora-warning-border)',
  borderRadius: 4,
  background: 'var(--hypora-bg)',
  color: 'var(--hypora-warning-fg)',
  fontSize: 13,
  cursor: 'pointer',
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

const leftSidebarStyle: CSSProperties = {
  boxSizing: 'border-box',
  display: 'flex',
  flex: '0 0 240px',
  flexDirection: 'column',
  width: 240,
  minHeight: 0,
  overflow: 'hidden',
  borderRight: '1px solid var(--hypora-border)',
  background: 'var(--hypora-surface)',
  color: 'var(--hypora-fg)',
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
  const { activeTab, editorRef } = doc
  const sourceRef = useRef<SourceEditorHandle>(null)
  const [sidebarTab, setSidebarTab] = useState<'files' | 'outline'>('files')
  const hasFiles = doc.vault !== null
  const hasOutline = activeTab !== null
  const activeSidebarTab: 'files' | 'outline' =
    sidebarTab === 'files'
      ? hasFiles
        ? 'files'
        : 'outline'
      : hasOutline
        ? 'outline'
        : 'files'

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      const resolved = doc.theme === 'system' ? (media.matches ? 'dark' : 'light') : doc.theme
      document.documentElement.dataset.theme = resolved
    }
    apply()
    if (doc.theme !== 'system') return
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [doc.theme])

  useEffect(() => {
    document.documentElement.style.setProperty('--hypora-editor-font-size', `${doc.fontSize}px`)
  }, [doc.fontSize])

  const setEditorRef = useCallback(
    (handle: MarkdownEditorHandle | null) => {
      editorRef.current = handle
      window.__editor = handle
    },
    [editorRef],
  )

  const scrollToHeading = useCallback(
    (level: number, text: string, index: number) => {
      if (doc.sourceMode) sourceRef.current?.scrollToHeading(level, text, index)
      else editorRef.current?.scrollToHeading(level, text, index)
    },
    [doc.sourceMode, editorRef],
  )

  return (
    <div id="app" style={appStyle}>
      <div className="status-bar" style={statusBarStyle}>
        {activeTab !== null && (
          <>
            <span className="status-file">{activeTab.filePath ?? '未命名'}</span>
            {doc.sourceMode && (
              <span className="status-mode" style={statusModeStyle}>
                源码模式
              </span>
            )}
            {activeTab.dirty && (
              <span className="status-dirty" style={statusDirtyStyle}>
                未保存
              </span>
            )}
            {activeTab.saveError !== null && (
              <span className="status-error" style={statusErrorStyle}>
                保存失败：{activeTab.saveError}
              </span>
            )}
            {doc.notice !== null && (
              <span className="status-notice" style={statusNoticeStyle}>
                {doc.notice}
              </span>
            )}
          </>
        )}
      </div>
      {doc.recoveries.length > 0 && (
        <div className="recovery-banner" role="alert" style={recoveryBannerStyle}>
          <span>发现未保存的内容：</span>
          {doc.recoveries.map((entry) => (
            <span key={entry.id} className="recovery-item" style={recoveryItemStyle}>
              <span className="recovery-title">{entry.title}</span>
              <button
                type="button"
                style={recoveryButtonStyle}
                onClick={() => {
                  void doc.restoreRecovery(entry)
                }}
              >
                恢复
              </button>
              <button
                type="button"
                style={recoveryButtonStyle}
                onClick={() => {
                  void doc.discardRecovery(entry)
                }}
              >
                丢弃
              </button>
            </span>
          ))}
        </div>
      )}
      {doc.externalChange !== null && activeTab !== null && (
        <div className="external-banner" role="alert" style={externalBannerStyle}>
          {doc.externalChange.kind === 'deleted' ? (
            <>
              <span>文件已被删除</span>
              <button
                type="button"
                style={externalBannerButtonStyle}
                onClick={() => {
                  void doc.saveAs()
                }}
              >
                另存为
              </button>
              <button type="button" style={externalBannerButtonStyle} onClick={doc.closeDocument}>
                关闭文档
              </button>
            </>
          ) : (
            <>
              <span>文件已被其他程序修改</span>
              <button type="button" style={externalBannerButtonStyle} onClick={doc.loadDiskVersion}>
                载入磁盘版本
              </button>
              <button type="button" style={externalBannerButtonStyle} onClick={doc.keepLocalVersion}>
                保留我的版本
              </button>
            </>
          )}
        </div>
      )}
      {doc.openError !== null && (
        <div className="open-error" role="alert" style={openErrorStyle}>
          {doc.openError}
        </div>
      )}
      {doc.tabs.length > 0 && activeTab !== null && (
        <TabBar
          tabs={doc.tabs}
          activeId={activeTab.id}
          onActivate={doc.activateTab}
          onClose={doc.closeTab}
          onNew={doc.createNew}
        />
      )}
      <div className="workspace" style={workspaceStyle}>
        {doc.sidebarVisible && (doc.vault !== null || activeTab !== null) && (
          <div className="left-sidebar" style={leftSidebarStyle}>
            <div className="sidebar-tabs" role="tablist" aria-label="侧边栏">
              {hasFiles && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSidebarTab === 'files'}
                  className="sidebar-tab"
                  onClick={() => setSidebarTab('files')}
                >
                  文件
                </button>
              )}
              {hasOutline && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSidebarTab === 'outline'}
                  className="sidebar-tab"
                  onClick={() => setSidebarTab('outline')}
                >
                  大纲
                </button>
              )}
            </div>
            {activeSidebarTab === 'files' && doc.vault !== null && (
              <aside className="vault-sidebar">
                <VaultTree
                  tree={doc.vault.entries}
                  currentPath={activeTab?.filePath ?? null}
                  onOpen={doc.openPath}
                  onOpenInCurrent={doc.openInCurrentTab}
                />
              </aside>
            )}
            {activeSidebarTab === 'outline' && activeTab !== null && (
              <Outline headings={doc.headings} onSelect={scrollToHeading} />
            )}
          </div>
        )}
        <div className="main-column" style={mainColumnStyle}>
          {activeTab === null ? (
            <WelcomePage
              recentDocuments={doc.recentDocuments}
              onCreateNew={doc.createNew}
              onOpenFile={doc.openDialog}
              onOpenRecent={doc.openPath}
            />
          ) : doc.sourceMode ? (
            <div className="editor-area" style={editorAreaStyle}>
              <SourceEditor
                ref={sourceRef}
                sessionKey={doc.sourceSession.key}
                markdown={doc.sourceSession.markdown}
                onChange={doc.onSourceChange}
              />
            </div>
          ) : (
            <div className="editor-area" style={editorAreaStyle} onInputCapture={doc.markEdited}>
              <MarkdownEditor
                key={doc.editorSession.key}
                ref={setEditorRef}
                markdown={doc.editorSession.markdown}
                documentPath={activeTab.filePath}
                initialScrollTop={activeTab.scrollTop}
                onChange={doc.onEditorChange}
              />
            </div>
          )}
        </div>
      </div>
      {doc.tableDialogOpen && (
        <InsertTableDialog onCancel={doc.closeTableDialog} onConfirm={doc.confirmInsertTable} />
      )}
    </div>
  )
}

export default App
