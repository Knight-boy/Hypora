import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import { SIDEBAR_WIDTH_MAX, SIDEBAR_WIDTH_MIN } from '../../shared/settings'
import { AboutDialog } from './about/AboutDialog'
import { InsertTableDialog } from './editor/InsertTableDialog'
import { LinkDialog } from './editor/LinkDialog'
import { retainEditorInstances } from './editor/editorInstances'
import { EMPTY_FIND_STATUS, type FindStatus } from './editor/find/plugin'
import { MarkdownEditor, type MarkdownEditorHandle } from './editor/MarkdownEditor'
import { FindBar } from './find/FindBar'
import { Outline } from './outline/Outline'
import { QuickOpenDialog } from './quickopen/QuickOpenDialog'
import { quickOpenItems } from './quickopen/quickOpen'
import { VaultSearchDialog } from './search/VaultSearchDialog'
import { PreferencesDialog } from './settings/PreferencesDialog'
import { countDocument, readingMinutes, type SelectionStats } from './stats'
import { VersionDialog } from './versions/VersionDialog'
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
  position: 'relative',
  flex: 1,
  minHeight: 0,
}

const editorSurfaceStyle: CSSProperties = {
  height: '100%',
}

const workspaceStyle: CSSProperties = {
  display: 'flex',
  flex: 1,
  minHeight: 0,
  overflow: 'hidden',
}

const SIDEBAR_MIN_EDITOR_WIDTH = 240

const leftSidebarStyle: CSSProperties = {
  position: 'relative',
  boxSizing: 'border-box',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  overflow: 'hidden',
  borderRight: '1px solid var(--hypora-border)',
  background: 'var(--hypora-surface)',
  color: 'var(--hypora-fg)',
}

function sidebarMaxWidth(): number {
  return Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, Math.round(window.innerWidth - SIDEBAR_MIN_EDITOR_WIDTH)))
}

const mainColumnStyle: CSSProperties = {
  position: 'relative',
  display: 'flex',
  flex: 1,
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
}

const wordCountStyle: CSSProperties = {
  position: 'absolute',
  right: 12,
  bottom: 8,
  zIndex: 5,
  padding: '2px 8px',
  border: '1px solid var(--hypora-border)',
  borderRadius: 10,
  background: 'var(--hypora-surface)',
  color: 'var(--hypora-muted)',
  fontSize: 12,
  pointerEvents: 'none',
  userSelect: 'none',
}

function App(): React.JSX.Element {
  const doc = useDocument()
  const { activeTab, editorRef } = doc
  const showStatusBar =
    activeTab !== null &&
    (doc.sourceMode || activeTab.dirty || activeTab.saveError !== null || doc.notice !== null)
  const sourceRef = useRef<SourceEditorHandle>(null)
  const sidebarRef = useRef<HTMLDivElement>(null)
  const [sidebarTab, setSidebarTab] = useState<'files' | 'outline'>('files')
  const [findState, setFindState] = useState<{
    open: boolean
    replace: boolean
    query: string
    caseSensitive: boolean
    status: FindStatus
  }>({ open: false, replace: false, query: '', caseSensitive: false, status: { ...EMPTY_FIND_STATUS } })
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

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--hypora-editor-content-width',
      `${doc.editorContentWidth}px`,
    )
  }, [doc.editorContentWidth])

  useEffect(() => {
    const style = document.documentElement.style
    style.setProperty('--hypora-editor-line-height', String(doc.lineHeight))
    style.setProperty('--hypora-code-font', doc.codeFontFamily)
  }, [doc.lineHeight, doc.codeFontFamily])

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

  const findRequestSeq = doc.findRequest?.seq ?? null
  useEffect(() => {
    if (findRequestSeq === null || doc.findRequest === null) return
    if (doc.sourceMode || activeTab === null) return
    const replace = doc.findRequest.replace
    setFindState((previous) => ({ ...previous, open: true, replace }))
  }, [findRequestSeq])

  // 全库搜索选中的结果：等目标文件成为当前标签后再打开查找栏并填入查询词。
  const [pendingSearch, setPendingSearch] = useState<{ filePath: string; query: string } | null>(null)

  const activeTabId = activeTab?.id ?? null
  const statsMarkdown = doc.sourceMode ? doc.sourceStatsMarkdown : (activeTab?.markdown ?? '')
  const activeStats = useMemo(() => countDocument(statsMarkdown), [statsMarkdown])
  const [selectionStats, setSelectionStats] = useState<SelectionStats | null>(null)
  useEffect(() => {
    setSelectionStats(null)
  }, [activeTabId, doc.sourceMode])
  const wordCountText = useMemo(() => {
    const parts = [`字数 ${activeStats.words}`, `字符 ${activeStats.characters}`]
    if (activeStats.words > 0) parts.push(`约 ${readingMinutes(activeStats.words)} 分钟`)
    if (selectionStats && selectionStats.selectedChars > 0) {
      parts.push(`选中 ${selectionStats.selectedChars} 字`)
    }
    if (selectionStats) parts.push(`${selectionStats.line}:${selectionStats.column}`)
    if (activeTab) {
      parts.push(activeTab.encoding === 'utf8-bom' ? 'UTF-8 BOM' : 'UTF-8')
      parts.push(activeTab.lineEnding.toUpperCase())
    }
    return parts.join(' · ')
  }, [activeStats, selectionStats, activeTab])
  useEffect(() => {
    // 关闭的标签不再保留编辑器实例；实例池自身还有容量上限。
    retainEditorInstances(new Set(doc.tabs.map((tab) => tab.id)))
  }, [doc.tabs])

  useEffect(() => {
    if (!findState.open) return
    editorRef.current?.clearFind()
    setFindState({ open: false, replace: false, query: '', caseSensitive: false, status: { ...EMPTY_FIND_STATUS } })
  }, [activeTabId, doc.sourceMode])

  useEffect(() => {
    if (pendingSearch === null || activeTab === null || doc.sourceMode) return
    if (activeTab.filePath === null || activeTab.filePath.toLowerCase() !== pendingSearch.filePath.toLowerCase()) {
      return
    }
    setPendingSearch(null)
    const status = editorRef.current?.setFindQuery(pendingSearch.query, false) ?? { ...EMPTY_FIND_STATUS }
    setFindState((previous) => ({
      ...previous,
      open: true,
      replace: false,
      query: pendingSearch.query,
      caseSensitive: false,
      status: { ...status },
    }))
  }, [pendingSearch, activeTabId, doc.sourceMode])

  const vaultFolderPath = doc.vault?.folderPath ?? null
  const setVaultExpanded = doc.setVaultExpanded
  const handleVaultExpandedChange = useCallback(
    (dirs: string[]) => {
      if (vaultFolderPath !== null) setVaultExpanded(vaultFolderPath, dirs)
    },
    [setVaultExpanded, vaultFolderPath],
  )

  const closeFind = useCallback((): void => {
    editorRef.current?.clearFind()
    editorRef.current?.focus()
    setFindState({ open: false, replace: false, query: '', caseSensitive: false, status: { ...EMPTY_FIND_STATUS } })
  }, [editorRef])

  const handleFindQueryChange = useCallback(
    (query: string, caseSensitive: boolean): void => {
      const status = editorRef.current?.setFindQuery(query, caseSensitive) ?? { ...EMPTY_FIND_STATUS }
      setFindState((previous) => ({ ...previous, query, caseSensitive, status: { ...status } }))
    },
    [editorRef],
  )

  const handleFindStep = useCallback(
    (direction: 'next' | 'prev'): void => {
      const status = editorRef.current?.stepFind(direction) ?? { ...EMPTY_FIND_STATUS }
      setFindState((previous) => ({ ...previous, status: { ...status } }))
    },
    [editorRef],
  )

  const handleFindReplace = useCallback(
    (replacement: string): void => {
      const status = editorRef.current?.replaceCurrentMatch(replacement) ?? { ...EMPTY_FIND_STATUS }
      setFindState((previous) => ({ ...previous, status: { ...status } }))
    },
    [editorRef],
  )

  const handleFindReplaceAll = useCallback(
    (replacement: string): void => {
      const status = editorRef.current?.replaceAllMatches(replacement) ?? { ...EMPTY_FIND_STATUS }
      setFindState((previous) => ({ ...previous, status: { ...status } }))
    },
    [editorRef],
  )

  const handleFindStatusChange = useCallback((status: FindStatus): void => {
    setFindState((previous) => {
      if (!previous.open) return previous
      if (previous.status.total === status.total && previous.status.current === status.current) return previous
      return { ...previous, status: { ...status } }
    })
  }, [])

  const startSidebarResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = Math.round(sidebarRef.current?.getBoundingClientRect().width ?? doc.sidebarWidth)
    let latest = startWidth
    let finished = false
    const target = event.currentTarget
    const onMove = (moveEvent: PointerEvent): void => {
      const max = sidebarMaxWidth()
      latest = Math.min(max, Math.max(SIDEBAR_WIDTH_MIN, Math.round(startWidth + moveEvent.clientX - startX)))
      doc.previewSidebarWidth(latest)
    }
    const finish = (): void => {
      if (finished) return
      finished = true
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('blur', finish)
      try {
        if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId)
      } catch {
        // 指针捕获已释放时忽略。
      }
      document.body.classList.remove('hypora-resizing-sidebar')
      doc.commitSidebarWidth(latest)
    }
    try {
      target.setPointerCapture(event.pointerId)
    } catch {
      // 不支持指针捕获时仍可通过 window 监听拖动。
    }
    document.body.classList.add('hypora-resizing-sidebar')
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('blur', finish)
  }

  const handleSidebarResizerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const boxWidth = sidebarRef.current?.getBoundingClientRect().width
    const current = Math.round(boxWidth ?? doc.sidebarWidth)
    const max = sidebarMaxWidth()
    const step = event.shiftKey ? 40 : 16
    let next: number | null = null
    if (event.key === 'ArrowLeft') next = current - step
    else if (event.key === 'ArrowRight') next = current + step
    else if (event.key === 'Home') next = SIDEBAR_WIDTH_MIN
    else if (event.key === 'End') next = max
    if (next === null) return
    event.preventDefault()
    doc.commitSidebarWidth(Math.min(max, Math.max(SIDEBAR_WIDTH_MIN, next)))
  }

  return (
    <div id="app" className={doc.focusMode ? 'hypora-focus-mode' : undefined} style={appStyle}>
      {showStatusBar && activeTab !== null && (
        <div className="status-bar" style={statusBarStyle}>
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
        </div>
      )}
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
          onReveal={doc.revealFile}
          onVersionHistory={doc.openVersionHistory}
          onMove={doc.moveTab}
          onTogglePin={doc.togglePinTab}
          onCloseOthers={doc.closeOtherTabs}
          onCloseRight={doc.closeTabsToRight}
        />
      )}
      <div className="workspace" style={workspaceStyle}>
        {doc.sidebarVisible && (doc.vault !== null || activeTab !== null) && (
          <div
            className="left-sidebar"
            ref={sidebarRef}
            style={{
              ...leftSidebarStyle,
              flex: `0 0 ${doc.sidebarWidth}px`,
              width: doc.sidebarWidth,
              maxWidth: `calc(100% - ${SIDEBAR_MIN_EDITOR_WIDTH}px)`,
            }}
          >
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
                  folderPath={doc.vault.folderPath}
                  currentPath={activeTab?.filePath ?? null}
                  expandedDirs={doc.vaultExpandedByFolder[doc.vault.folderPath] ?? []}
                  onExpandedChange={handleVaultExpandedChange}
                  onOpen={doc.openPath}
                  onOpenInCurrent={doc.openInCurrentTab}
                  onReveal={doc.revealFile}
                  onCreateNote={doc.vaultCreateNote}
                  onRenameEntry={doc.vaultRenameEntry}
                  onDeleteEntry={doc.vaultDeleteEntry}
                  onMoveEntry={doc.vaultMoveEntry}
                />
              </aside>
            )}
            {activeSidebarTab === 'outline' && activeTab !== null && (
              <Outline headings={doc.headings} onSelect={scrollToHeading} />
            )}
            <div
              className="sidebar-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="调整侧边栏宽度"
              aria-valuemin={SIDEBAR_WIDTH_MIN}
              aria-valuemax={SIDEBAR_WIDTH_MAX}
              aria-valuenow={doc.sidebarWidth}
              tabIndex={0}
              title="拖动调整侧边栏宽度"
              onPointerDown={startSidebarResize}
              onKeyDown={handleSidebarResizerKeyDown}
            />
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
                onSelectionStatsChange={setSelectionStats}
              />
            </div>
          ) : (
            <div className="editor-area" style={editorAreaStyle}>
              <div className="editor-surface" style={editorSurfaceStyle} onInputCapture={doc.markEdited}>
                <MarkdownEditor
                  key={doc.editorSession.key}
                  ref={setEditorRef}
                  tabId={activeTab.id}
                  editorKey={doc.editorSession.key}
                  markdown={doc.editorSession.markdown}
                  documentPath={activeTab.filePath}
                  initialScrollTop={activeTab.scrollTop}
                  initialSelection={doc.editorSession.selection}
                  initialFocus={doc.editorSession.focus}
                  typewriterMode={doc.typewriterMode}
                  onChange={doc.onEditorChange}
                  onOpenLink={doc.openLink}
                  onFindStatusChange={handleFindStatusChange}
                  onSelectionStatsChange={setSelectionStats}
                />
              </div>
              {findState.open && (
                <FindBar
                  replaceMode={findState.replace}
                  query={findState.query}
                  caseSensitive={findState.caseSensitive}
                  status={findState.status}
                  onQueryChange={handleFindQueryChange}
                  onStep={handleFindStep}
                  onReplace={handleFindReplace}
                  onReplaceAll={handleFindReplaceAll}
                  onClose={closeFind}
                />
              )}
            </div>
          )}
          {activeTab !== null && (
            <div className="word-count" style={wordCountStyle} title="字数统计">
              {wordCountText}
            </div>
          )}
        </div>
      </div>
      {doc.navigationDialog === 'quick-open' && (
        <QuickOpenDialog
          items={quickOpenItems(doc.vault?.entries ?? null, doc.tabs)}
          onSelect={(filePath) => {
            doc.openPath(filePath)
            doc.closeNavigationDialog()
          }}
          onClose={doc.closeNavigationDialog}
        />
      )}
      {doc.navigationDialog === 'search' && (
        <VaultSearchDialog
          folderPath={doc.vault?.folderPath ?? null}
          onSelect={(filePath, query) => {
            setPendingSearch({ filePath, query })
            doc.openPath(filePath)
            doc.closeNavigationDialog()
          }}
          onClose={doc.closeNavigationDialog}
        />
      )}
      {doc.versionDialog !== null && (
        <VersionDialog
          filePath={doc.versionDialog.filePath}
          onRestore={(version) => {
            void doc.restoreVersion(version)
          }}
          onClose={doc.closeVersionDialog}
        />
      )}
      {doc.tableDialogOpen && (
        <InsertTableDialog onCancel={doc.closeTableDialog} onConfirm={doc.confirmInsertTable} />
      )}
      {doc.linkDialogOpen && <LinkDialog onCancel={doc.closeLinkDialog} onConfirm={doc.confirmLink} />}
      {doc.preferencesOpen && (
        <PreferencesDialog
          values={{
            theme: doc.theme,
            fontSize: doc.fontSize,
            editorContentWidth: doc.editorContentWidth,
            autoSave: doc.autoSaveEnabled,
            autoSaveDelayMs: doc.autoSaveDelayMs,
            lineHeight: doc.lineHeight,
            codeFontFamily: doc.codeFontFamily,
            sidebarWidth: doc.sidebarWidth,
            exportDirectory: doc.exportDirectory,
            printTimeoutMs: doc.printTimeoutMs,
            backgroundTabLimit: doc.backgroundTabLimit,
          }}
          onChange={(patch) => doc.updatePreferences(patch)}
          onClose={doc.closePreferences}
        />
      )}
      {doc.aboutOpen && <AboutDialog onClose={doc.closeAbout} />}
    </div>
  )
}

export default App
