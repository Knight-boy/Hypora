import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type {
  ExportFormat,
  ExternalChange,
  LineEnding,
  MenuAction,
  RecoveryEntry,
  RecoveryWritePayload,
  TextEncoding,
  VaultListing,
  VaultMutationResult,
} from '../../shared/ipc'
import { rewritePendingImageRefs } from '../../shared/images'
import type { LinkTarget } from '../../shared/links'
import {
  addRecentDocument,
  clampEditorContentWidth,
  clampSidebarWidth,
  DEFAULT_SETTINGS,
  FONT_SIZE_DEFAULT,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  resolveExportDirectory,
  type Settings,
  type ThemeSetting,
} from '../../shared/settings'
import { isPathInside, sameVaultPath } from '../../shared/vaultOperations'
import type { MarkdownEditorHandle } from './editor/MarkdownEditor'
import type { InsertBlockKind } from './editor/insertBlock'
import type { FormatKind } from './editor/format'
import { dropEditorInstance, setEditorInstanceLimit } from './editor/editorInstances'
import { sameEditorSelection, type EditorSelection } from './editor/selection'
import { extractHeadings, type Heading } from './outline/extractHeadings'
import { loadSessionDocuments } from './session/loadSessionDocuments'
import {
  activeTabOf,
  anyDirty,
  sessionFromState,
  tabForPath,
  tabsReducer,
  tabsTitle,
  type Tab,
  type TabsAction,
  type TabsState,
} from './state/tabsStore'
import { createRecoveryTracker, type RecoverySnapshot } from './state/recoveryTracker'
import { createSettingsGate } from './state/settingsGate'

export type EditorSession = {
  key: number
  markdown: string
  selection: EditorSelection | null
  focus: boolean
}

export type UseDocument = {
  tabs: Tab[]
  activeTab: Tab | null
  editorRef: RefObject<MarkdownEditorHandle | null>
  openError: string | null
  recentDocuments: string[]
  theme: ThemeSetting
  fontSize: number
  recoveries: RecoveryEntry[]
  restoreRecovery: (entry: RecoveryEntry) => Promise<void>
  discardRecovery: (entry: RecoveryEntry) => Promise<void>
  tableDialogOpen: boolean
  closeTableDialog: () => void
  confirmInsertTable: (row: number, col: number) => void
  linkDialogOpen: boolean
  closeLinkDialog: () => void
  confirmLink: (href: string, text?: string) => void
  preferencesOpen: boolean
  closePreferences: () => void
  updatePreferences: (patch: Partial<Settings>) => void
  aboutOpen: boolean
  closeAbout: () => void
  autoSaveEnabled: boolean
  autoSaveDelayMs: number
  editorContentWidth: number
  lineHeight: number
  codeFontFamily: string
  exportDirectory: string | null
  printTimeoutMs: number
  backgroundTabLimit: number
  sourceStatsMarkdown: string
  sourceMode: boolean
  focusMode: boolean
  typewriterMode: boolean
  sidebarVisible: boolean
  sidebarWidth: number
  sourceSession: EditorSession
  toggleSourceMode: () => void
  toggleSidebar: () => void
  previewSidebarWidth: (width: number) => void
  commitSidebarWidth: (width: number) => void
  onSourceChange: (markdown: string) => void
  vault: VaultListing | null
  vaultExpandedByFolder: Record<string, string[]>
  setVaultExpanded: (folderPath: string, dirs: string[]) => void
  headings: Heading[]
  editorSession: EditorSession
  notice: string | null
  findRequest: { replace: boolean; seq: number } | null
  navigationDialog: 'quick-open' | 'search' | null
  closeNavigationDialog: () => void
  versionDialog: { tabId: string; filePath: string } | null
  openVersionHistory: (tabId: string) => void
  closeVersionDialog: () => void
  restoreVersion: (version: { content: string; encoding: TextEncoding; lineEnding: LineEnding }) => Promise<void>
  externalChange: ExternalChange | null
  openPath: (filePath: string) => void
  openLink: (target: LinkTarget) => void
  revealFile: (filePath: string) => void
  vaultCreateNote: (dirPath: string, name: string) => Promise<string | null>
  vaultRenameEntry: (entryPath: string, name: string, isDirectory: boolean) => Promise<string | null>
  vaultDeleteEntry: (entryPath: string, isDirectory: boolean) => Promise<string | null>
  vaultMoveEntry: (entryPath: string, targetDir: string, isDirectory: boolean) => Promise<string | null>
  openDialog: () => void
  openInCurrentTab: (filePath: string) => void
  createNew: () => void
  activateTab: (id: string) => void
  closeTab: (id: string) => void
  moveTab: (id: string, toIndex: number) => void
  togglePinTab: (id: string) => void
  closeOtherTabs: (id: string) => void
  closeTabsToRight: (id: string) => void
  nextTab: () => void
  prevTab: () => void
  save: () => Promise<void>
  saveAs: () => Promise<void>
  loadDiskVersion: () => void
  keepLocalVersion: () => void
  closeDocument: () => void
  onEditorChange: () => void
  markEdited: () => void
}

type SaveOutcome = 'saved' | 'saved-dirty' | 'clean' | 'failed' | 'canceled' | 'busy' | 'stale'

const DISCARD_CONFIRM_MESSAGE = '该标签有未保存的修改，确定要关闭吗？'
const EXTERNAL_RELOAD_NOTICE = '文件已在外部修改，已重新载入'
const NOTICE_DURATION_MS = 3000
const RECOVERY_INTERVAL_MS = 5000
const RECOVERY_DEBOUNCE_MS = 1000

const INSERT_BLOCK_ACTIONS: Partial<Record<MenuAction, InsertBlockKind>> = {
  insertParagraph: 'paragraph',
  insertHeading1: 'heading1',
  insertHeading2: 'heading2',
  insertHeading3: 'heading3',
  insertHeading4: 'heading4',
  insertHeading5: 'heading5',
  insertHeading6: 'heading6',
  insertCodeBlock: 'codeBlock',
  insertBlockquote: 'blockquote',
  insertBulletList: 'bulletList',
  insertOrderedList: 'orderedList',
  insertTaskList: 'taskList',
  insertMathBlock: 'mathBlock',
  insertDetails: 'details',
  insertHr: 'hr',
}

function baseNameOf(filePath: string): string {
  const lastSeparator = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'))
  return filePath.slice(lastSeparator + 1)
}

function directoryOf(filePath: string): string | undefined {
  const lastSeparator = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'))
  return lastSeparator > 0 ? filePath.slice(0, lastSeparator) : undefined
}

function openErrorMessage(code: 'not-found' | 'not-utf8' | 'io', message: string): string {
  return code === 'not-utf8'
    ? '这个文件不是 UTF-8 编码，Hypora 暂不支持打开。'
    : `无法打开文件：${message}`
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function samePath(a: string, b: string): boolean {
  return sameVaultPath(a, b)
}

export function useDocument(): UseDocument {
  const [state, setState] = useState<TabsState>({ kind: 'empty' })
  const [openError, setOpenError] = useState<string | null>(null)
  const [recentDocuments, setRecentDocuments] = useState<string[]>([])
  const [theme, setTheme] = useState<ThemeSetting>(DEFAULT_SETTINGS.theme)
  const [fontSize, setFontSize] = useState<number>(DEFAULT_SETTINGS.fontSize)
  const [vault, setVault] = useState<VaultListing | null>(null)
  const [vaultExpandedByFolder, setVaultExpandedByFolder] = useState<Record<string, string[]>>({})
  const [headings, setHeadings] = useState<Heading[]>([])
  const [editorSession, setEditorSession] = useState<EditorSession>({
    key: 0,
    markdown: '',
    selection: null,
    focus: false,
  })
  const [notice, setNotice] = useState<string | null>(null)
  const [recoveries, setRecoveries] = useState<RecoveryEntry[]>([])
  const [restoringRecoveryIds, setRestoringRecoveryIds] = useState<ReadonlySet<string>>(new Set())
  const [tableDialogOpen, setTableDialogOpen] = useState(false)
  const [linkDialogOpen, setLinkDialogOpen] = useState(false)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [findRequest, setFindRequest] = useState<{ replace: boolean; seq: number } | null>(null)
  const [navigationDialog, setNavigationDialog] = useState<'quick-open' | 'search' | null>(null)
  const [versionDialog, setVersionDialog] = useState<{ tabId: string; filePath: string } | null>(null)
  const [sourceMode, setSourceMode] = useState(false)
  const [focusMode, setFocusMode] = useState(false)
  const [typewriterMode, setTypewriterMode] = useState(false)
  const [sidebarVisible, setSidebarVisible] = useState(DEFAULT_SETTINGS.sidebarVisible)
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SETTINGS.sidebarWidth)
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(DEFAULT_SETTINGS.autoSave)
  const [autoSaveDelayMs, setAutoSaveDelayMs] = useState(DEFAULT_SETTINGS.autoSaveDelayMs)
  const [editorContentWidth, setEditorContentWidth] = useState(DEFAULT_SETTINGS.editorContentWidth)
  const [lineHeight, setLineHeight] = useState(DEFAULT_SETTINGS.lineHeight)
  const [codeFontFamily, setCodeFontFamily] = useState(DEFAULT_SETTINGS.codeFontFamily)
  const [exportDirectory, setExportDirectory] = useState<string | null>(DEFAULT_SETTINGS.exportDirectory)
  const [printTimeoutMs, setPrintTimeoutMs] = useState(DEFAULT_SETTINGS.printTimeoutMs)
  const [backgroundTabLimit, setBackgroundTabLimit] = useState(DEFAULT_SETTINGS.backgroundTabLimit)
  const [sourceStatsMarkdown, setSourceStatsMarkdown] = useState('')
  const [sourceSession, setSourceSession] = useState<EditorSession>({
    key: 0,
    markdown: '',
    selection: null,
    focus: false,
  })

  const stateRef = useRef<TabsState>(state)
  const editorRef = useRef<MarkdownEditorHandle | null>(null)
  const sourceModeRef = useRef(false)
  const sourceMarkdownRef = useRef('')
  const sourceChangeStatsRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nextEditorKeyRef = useRef(1)
  const nextSourceKeyRef = useRef(1)
  const openRequestRef = useRef(0)
  const findSeqRef = useRef(0)
  const initialOpenRef = useRef(false)
  const savingRef = useRef(false)
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const recoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const recoveryTrackerRef = useRef(createRecoveryTracker())
  const restoringRecoveryIdsRef = useRef(new Set<string>())
  const sessionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autosaveFnRef = useRef<() => Promise<void>>(() => Promise.resolve())
  const savingWaitersRef = useRef<Array<() => void>>([])
  const settingsRef = useRef<Settings>({ ...DEFAULT_SETTINGS })
  const settingsLoadRef = useRef<Promise<void> | null>(null)
  const settingsGateRef = useRef(createSettingsGate())

  const activeTab = activeTabOf(state)
  const isPrimaryWindow = window.hypora.isPrimaryWindow

  const apply = useCallback((action: TabsAction): TabsState => {
    const next = tabsReducer(stateRef.current, action)
    stateRef.current = next
    setState(next)
    return next
  }, [])

  const tabOf = useCallback((id: string): Tab | null => {
    const current = stateRef.current
    if (current.kind === 'empty') return null
    return current.tabs.find((tab) => tab.id === id) ?? null
  }, [])

  const readCurrentMarkdown = useCallback((): string | null => {
    if (sourceModeRef.current) return sourceMarkdownRef.current
    const editor = editorRef.current
    if (editor === null) return null
    return editor.getMarkdown()
  }, [])

  const snapshotActive = useCallback((): void => {
    const active = activeTabOf(stateRef.current)
    if (active === null) return
    if (sourceModeRef.current) {
      const markdown = sourceMarkdownRef.current
      if (markdown !== active.markdown) {
        apply({ type: 'snapshot', id: active.id, markdown, scrollTop: active.scrollTop })
      }
      return
    }
    const markdown = editorRef.current?.getMarkdown() ?? active.markdown
    const scrollTop = editorRef.current?.getScrollTop() ?? active.scrollTop
    const selection = editorRef.current?.getSelection() ?? active.selection
    if (
      markdown !== active.markdown ||
      scrollTop !== active.scrollTop ||
      !sameEditorSelection(selection, active.selection)
    ) {
      apply({ type: 'snapshot', id: active.id, markdown, scrollTop, selection })
    }
  }, [apply])

  const mountTab = useCallback(
    (markdown: string, editorKey: number, selection: EditorSelection | null = null, focus = false): void => {
      setEditorSession({ key: editorKey, markdown, selection, focus })
      sourceMarkdownRef.current = markdown
      const sourceKey = nextSourceKeyRef.current
      nextSourceKeyRef.current += 1
      setSourceSession({ key: sourceKey, markdown, selection: null, focus: false })
      // 编辑器创建前（以及创建期间）大纲直接取自即将挂载的 Markdown，避免等待首次变更通知。
      setHeadings(extractHeadings(markdown))
    },
    [],
  )

  const attachTab = useCallback(
    (tabId: string, markdown: string, selection: EditorSelection | null = null, focus = false): void => {
      const tab = tabOf(tabId)
      if (tab === null) return
      // 复用标签已有的 editorKey，让 MarkdownEditor 能取回暂存的编辑器实例（含撤销历史）。
      mountTab(markdown, tab.editorKey, selection, focus)
    },
    [mountTab, tabOf],
  )

  const buildTab = useCallback(
    (init: {
      filePath: string | null
      markdown: string
      savedMarkdown: string
      diskBaseline: string
      encoding: Tab['encoding']
      lineEnding: Tab['lineEnding']
      dirty: boolean
      untitledRecoveryId?: string | null
      fileRecoverySourceId?: string | null
    }): Tab => {
      const key = nextEditorKeyRef.current
      nextEditorKeyRef.current += 1
      return {
        id: crypto.randomUUID(),
        filePath: init.filePath,
        encoding: init.encoding,
        lineEnding: init.lineEnding,
        dirty: init.dirty,
        saveError: null,
        markdown: init.markdown,
        savedMarkdown: init.savedMarkdown,
        diskBaseline: init.diskBaseline,
        editorKey: key,
        scrollTop: 0,
        selection: null,
        externalChange: null,
        untitledRecoveryId: init.untitledRecoveryId ?? null,
        fileRecoverySourceId: init.fileRecoverySourceId ?? null,
        fileRecoverySourceRevision: 0,
        pinned: false,
      }
    },
    [],
  )

  const showNotice = useCallback((message: string): void => {
    setNotice(message)
    if (noticeTimerRef.current !== null) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null
      setNotice(null)
    }, NOTICE_DURATION_MS)
  }, [])

  const revealFile = useCallback(
    (filePath: string): void => {
      void window.hypora
        .revealDocument(filePath)
        .then((result) => {
          if (!result.ok) showNotice(result.message)
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 在文件夹中显示失败', error)
          showNotice('无法打开文件所在文件夹')
        })
    },
    [showNotice],
  )

  const applySettings = useCallback(
    (settings: Settings): void => {
      settingsRef.current = settings
      setRecentDocuments(settings.recentDocuments)
      setTheme(settings.theme)
      setFontSize(settings.fontSize)
      if (isPrimaryWindow) setSidebarVisible(settings.sidebarVisible)
      setSidebarWidth(settings.sidebarWidth)
      setVaultExpandedByFolder(settings.vaultExpandedByFolder)
      setAutoSaveEnabled(settings.autoSave)
      setAutoSaveDelayMs(settings.autoSaveDelayMs)
      setEditorContentWidth(settings.editorContentWidth)
      setLineHeight(settings.lineHeight)
      setCodeFontFamily(settings.codeFontFamily)
      setExportDirectory(settings.exportDirectory)
      setPrintTimeoutMs(settings.printTimeoutMs)
      setBackgroundTabLimit(settings.backgroundTabLimit)
      setEditorInstanceLimit(settings.backgroundTabLimit)
    },
    [isPrimaryWindow],
  )

  const beginSettingsVersion = useCallback((): number => settingsGateRef.current.nextVersion(), [])

  const applySettingsResponse = useCallback(
    (version: number, settings: Settings): boolean => {
      if (!settingsGateRef.current.isCurrent(version)) return false
      applySettings(settings)
      return true
    },
    [applySettings],
  )

  // 设置只从主进程加载一次；记录最近文件必须等它完成，避免用默认空列表覆盖已保存的记录。
  const ensureSettingsLoaded = useCallback((): Promise<void> => {
    if (settingsLoadRef.current === null) {
      settingsLoadRef.current = window.hypora
        .getSettings()
        .then((settings) => {
          applySettings(settings)
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 读取设置失败', error)
        })
    }
    return settingsLoadRef.current
  }, [applySettings])

  const refreshVault = useCallback(async (): Promise<VaultListing | null> => {
    try {
      const listing = await window.hypora.listVault()
      setVault(listing)
      return listing
    } catch (error) {
      console.error('[Hypora] 读取文件树失败', error)
      return null
    }
  }, [])

  const recordRecentDocument = useCallback(
    (filePath: string): void => {
      void ensureSettingsLoaded()
        .then(() => {
          const version = beginSettingsVersion()
          const next = addRecentDocument(settingsRef.current, filePath)
          settingsRef.current = next
          setRecentDocuments(next.recentDocuments)
          return window.hypora
            .updateSettings({ recentDocuments: next.recentDocuments })
            .then((settings) => applySettingsResponse(version, settings))
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 保存最近文件列表失败', error)
        })
    },
    [applySettingsResponse, beginSettingsVersion, ensureSettingsLoaded],
  )

  const persistSessionNow = useCallback((): Promise<void> => {
    if (!isPrimaryWindow) return Promise.resolve()
    return ensureSettingsLoaded()
      .then(() => {
        beginSettingsVersion()
        return window.hypora.updateSettings({ session: sessionFromState(stateRef.current) })
      })
      .then(() => undefined)
      .catch((error: unknown) => {
        console.error('[Hypora] 保存会话失败', error)
      })
  }, [beginSettingsVersion, ensureSettingsLoaded, isPrimaryWindow])

  const schedulePersistSession = useCallback((): void => {
    if (!isPrimaryWindow) return
    if (sessionTimerRef.current !== null) clearTimeout(sessionTimerRef.current)
    sessionTimerRef.current = setTimeout(() => {
      sessionTimerRef.current = null
      void persistSessionNow()
    }, 500)
  }, [isPrimaryWindow, persistSessionNow])

  const clearAutosaveTimer = useCallback((): void => {
    if (autosaveTimerRef.current !== null) {
      clearTimeout(autosaveTimerRef.current)
      autosaveTimerRef.current = null
    }
  }, [])

  const refreshRecoveries = useCallback((): Promise<void> => {
    return window.hypora
      .listRecoveries()
      .then((entries) => {
        setRecoveries(entries)
      })
      .catch((error: unknown) => {
        console.error('[Hypora] 读取恢复副本列表失败', error)
      })
  }, [])

  const cleanupRecoveries = useCallback(
    (filePaths: Array<string | null>, sourceId: string | null, untitledIds: Array<string | null>): Promise<void> => {
      const untitledSet = new Set<string>()
      for (const untitledId of untitledIds) {
        if (untitledId !== null) untitledSet.add(untitledId)
      }
      if (sourceId !== null || untitledSet.size > 0) {
        setRecoveries((list) =>
          list.filter((item) => item.id !== sourceId && !untitledSet.has(item.id)),
        )
      }
      const removals: Array<Promise<unknown>> = []
      const seenPaths = new Set<string>()
      for (const filePath of filePaths) {
        if (filePath === null) continue
        const key = filePath.toLowerCase()
        if (seenPaths.has(key)) continue
        seenPaths.add(key)
        removals.push(
          window.hypora.deleteRecovery({ kind: 'file', filePath }).catch((error: unknown) => {
            console.error('[Hypora] 清理恢复副本失败', error)
          }),
        )
      }
      if (sourceId !== null) {
        // 只按 ID 删除当前标签实际载入的那一条，不触碰同路径的其他遗留恢复副本。
        removals.push(
          window.hypora.discardRecovery(sourceId).catch((error: unknown) => {
            console.error('[Hypora] 清理恢复副本失败', error)
          }),
        )
      }
      for (const untitledId of untitledSet) {
        removals.push(
          window.hypora.deleteRecovery({ kind: 'untitled', untitledId }).catch((error: unknown) => {
            console.error('[Hypora] 清理恢复副本失败', error)
          }),
        )
      }
      if (removals.length === 0) return Promise.resolve()
      return Promise.all(removals).then(() => refreshRecoveries())
    },
    [refreshRecoveries],
  )

  const clearRecoveryForTab = useCallback(
    (tab: Tab): Promise<void> => {
      recoveryTrackerRef.current.forget(tab.id)
      return cleanupRecoveries([tab.filePath], tab.fileRecoverySourceId, [tab.untitledRecoveryId])
    },
    [cleanupRecoveries],
  )

  const writeRecoverySnapshot = useCallback((): void => {
    const current = stateRef.current
    if (current.kind === 'empty') return
    const tracker = recoveryTrackerRef.current
    const activeId = current.activeId
    const dirtyIds = new Set<string>()
    for (const tab of current.tabs) {
      if (tab.dirty) dirtyIds.add(tab.id)
    }
    tracker.retain(dirtyIds)
    const dispatch = (tabId: string, snapshot: RecoverySnapshot, payload: RecoveryWritePayload): void => {
      tracker.markAttempt(tabId, snapshot)
      void window.hypora
        .writeRecovery(payload)
        .then((ok) => {
          if (!ok) tracker.markFailed(tabId, snapshot)
        })
        .catch((error: unknown) => {
          tracker.markFailed(tabId, snapshot)
          console.error('[Hypora] 写入恢复副本失败', error)
        })
    }
    for (const tab of current.tabs) {
      if (!tab.dirty) continue
      const markdown =
        tab.id === activeId
          ? (readCurrentMarkdown() ?? tab.markdown)
          : tab.markdown
      if (tab.filePath !== null) {
        const snapshot: RecoverySnapshot = {
          target: tab.filePath,
          encoding: tab.encoding,
          lineEnding: tab.lineEnding,
          markdown,
        }
        if (!tracker.shouldWrite(tab.id, snapshot)) continue
        dispatch(tab.id, snapshot, {
          kind: 'file',
          filePath: tab.filePath,
          title: baseNameOf(tab.filePath),
          markdown,
          encoding: tab.encoding,
          lineEnding: tab.lineEnding,
        })
        continue
      }
      let untitledId = tab.untitledRecoveryId
      if (untitledId === null) {
        untitledId = `untitled-${crypto.randomUUID()}`
        apply({ type: 'setUntitledRecoveryId', id: tab.id, untitledRecoveryId: untitledId })
      }
      const snapshot: RecoverySnapshot = {
        target: untitledId,
        encoding: tab.encoding,
        lineEnding: tab.lineEnding,
        markdown,
      }
      if (!tracker.shouldWrite(tab.id, snapshot)) continue
      dispatch(tab.id, snapshot, {
        kind: 'untitled',
        filePath: null,
        untitledId,
        title: '未命名',
        markdown,
        encoding: tab.encoding,
        lineEnding: tab.lineEnding,
      })
    }
  },
    [apply, readCurrentMarkdown],
  )

  const scheduleRecoverySnapshot = useCallback((): void => {
    if (recoveryTimerRef.current !== null) clearTimeout(recoveryTimerRef.current)
    recoveryTimerRef.current = setTimeout(() => {
      recoveryTimerRef.current = null
      writeRecoverySnapshot()
    }, RECOVERY_DEBOUNCE_MS)
  }, [writeRecoverySnapshot])

  const forgetRecoveryForEntry = useCallback((entry: RecoveryEntry): void => {
    const current = stateRef.current
    if (current.kind === 'empty') return
    for (const tab of current.tabs) {
      if (entry.kind === 'file') {
        if (
          (tab.filePath !== null && entry.filePath !== null && samePath(tab.filePath, entry.filePath)) ||
          tab.fileRecoverySourceId === entry.id
        ) {
          recoveryTrackerRef.current.forget(tab.id)
        }
      } else if (tab.untitledRecoveryId === entry.id) {
        recoveryTrackerRef.current.forget(tab.id)
      }
    }
  }, [])

  const trackRestoredFileSnapshot = useCallback(
    (
      tabId: string,
      filePath: string,
      encoding: TextEncoding,
      lineEnding: LineEnding,
      markdown: string,
      sourceId: string,
    ): void => {
      recoveryTrackerRef.current.markAttempt(tabId, { target: filePath, encoding, lineEnding, markdown })
      const backupIfSourceUnavailable = (): void => {
        const current = tabOf(tabId)
        if (current === null || !current.dirty || current.fileRecoverySourceId !== sourceId) return
        recoveryTrackerRef.current.forget(tabId)
        // 备份当前内容，而不是恢复时读到的旧内容，避免覆盖恢复后产生的新编辑快照。
        writeRecoverySnapshot()
      }
      void window.hypora
        .readRecovery(sourceId)
        .then((content) => {
          if (content === null || content.markdown !== markdown) backupIfSourceUnavailable()
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 校验恢复来源失败', error)
          backupIfSourceUnavailable()
        })
    },
    [tabOf, writeRecoverySnapshot],
  )

  // 自动保存只作用于当前已落盘标签，未命名文档仍需走保存对话框。
  const scheduleAutosave = useCallback((): void => {
    clearAutosaveTimer()
    if (!settingsRef.current.autoSave) return
    const active = activeTabOf(stateRef.current)
    if (active === null || active.filePath === null) return
    // 有待处理的外部修改/删除时暂停自动保存，让用户先决定载入磁盘版本还是保留本地版本。
    if (active.externalChange !== null) return
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null
      void autosaveFnRef.current()
    }, settingsRef.current.autoSaveDelayMs)
  }, [clearAutosaveTimer])

  const waitForSave = useCallback((): Promise<void> => {
    return new Promise<void>((resolve) => {
      savingWaitersRef.current.push(resolve)
    })
  }, [])

  const performSave = useCallback(
    async (tabId: string, forcePicker: boolean, source: 'user' | 'auto' = 'user'): Promise<SaveOutcome> => {
      const initialTab = tabOf(tabId)
      if (initialTab === null) return 'stale'
      if (!forcePicker && !initialTab.dirty) return 'clean'
      if (savingRef.current) return 'busy'
      const isActiveAtStart = activeTabOf(stateRef.current)?.id === tabId
      if (isActiveAtStart && !sourceModeRef.current && editorRef.current === null) {
        apply({ type: 'saveFailed', id: tabId, message: '编辑器尚未就绪' })
        return 'failed'
      }
      savingRef.current = true
      let saved = false
      let newerEdits = false
      const targetId = tabId
      const savedFromUntitled = initialTab.filePath === null
      try {
        let filePath = initialTab.filePath
        let encoding = initialTab.encoding
        let lineEnding = initialTab.lineEnding
        if (filePath === null || forcePicker) {
          if (activeTabOf(stateRef.current)?.id !== targetId) return 'failed'
          const defaultName = filePath === null ? '未命名' : baseNameOf(filePath)
          const directory = filePath === null ? undefined : directoryOf(filePath)
          const picked = await window.hypora.pickSavePath(defaultName, directory)
          if (tabOf(targetId) === null) return 'stale'
          if (picked.canceled) return 'canceled'
          filePath = picked.filePath
          if (initialTab.filePath === null) {
            encoding = 'utf8'
            lineEnding = 'lf'
          }
        }
        const conflict = tabForPath(stateRef.current, filePath)
        if (conflict !== null && conflict.id !== targetId) {
          showNotice('该文件已在另一个标签页打开，请先关闭那个标签')
          return 'failed'
        }
        const isActiveNow = activeTabOf(stateRef.current)?.id === targetId
        const tabNow = tabOf(targetId)
        if (tabNow === null) return 'stale'
        let markdown: string | null
        if (isActiveNow) {
          markdown = readCurrentMarkdown()
          if (markdown === null) {
            apply({ type: 'saveFailed', id: targetId, message: '编辑器尚未就绪' })
            return 'failed'
          }
        } else {
          markdown = tabNow.markdown
        }
        const writeSourceRecoveryId = tabNow.fileRecoverySourceId
        const writeSourceRecoveryRevision = tabNow.fileRecoverySourceRevision
        const writeUntitledRecoveryId = tabNow.untitledRecoveryId
        const expectedContent =
          forcePicker || initialTab.filePath === null ? undefined : tabNow.diskBaseline
        const result = await window.hypora.writeDocument(
          filePath,
          markdown,
          { encoding, lineEnding },
          expectedContent,
        )
        const latest = tabOf(targetId)
        if (latest === null) return 'stale'
        if (!result.ok) {
          if (result.code === 'conflict') {
            if (result.disk !== null) {
              apply({ type: 'setSaveError', id: targetId, message: null })
              apply({
                type: 'setExternal',
                id: targetId,
                change: { kind: 'content', filePath, ...result.disk },
              })
              if (activeTabOf(stateRef.current)?.id === targetId) clearAutosaveTimer()
              showNotice('文件已在外部修改，已取消保存')
            } else {
              apply({ type: 'saveFailed', id: targetId, message: result.message })
            }
            return 'failed'
          }
          apply({ type: 'saveFailed', id: targetId, message: result.message })
          return 'failed'
        }
        saved = true
        const finalMarkdown = result.content
        const previousFilePath = latest.filePath
        const sourceChangedDuringSave =
          latest.fileRecoverySourceId !== writeSourceRecoveryId ||
          latest.fileRecoverySourceRevision !== writeSourceRecoveryRevision
        const currentUntitledRecoveryId = latest.untitledRecoveryId
        const untitledIdsToClear = savedFromUntitled
          ? [writeUntitledRecoveryId, currentUntitledRecoveryId]
          : []
        // 写入期间用户可能已经切到别的标签；这时编辑器里是另一个标签的内容，不能读取或改写它。
        const stillActive = activeTabOf(stateRef.current)?.id === targetId
        if (isActiveNow && stillActive && finalMarkdown !== markdown) {
          const originalPending = rewritePendingImageRefs(markdown).files
          const remainingPending = new Set(rewritePendingImageRefs(finalMarkdown).files)
          const rewrittenFiles = originalPending.filter((fileName) => !remainingPending.has(fileName))
          if (rewrittenFiles.length > 0) {
            editorRef.current?.rewritePendingImageRefs(new Set(rewrittenFiles))
          }
          if (sourceModeRef.current && sourceMarkdownRef.current === markdown) {
            sourceMarkdownRef.current = finalMarkdown
            const sourceKey = nextSourceKeyRef.current
            nextSourceKeyRef.current += 1
            setSourceSession({ key: sourceKey, markdown: finalMarkdown, selection: null, focus: false })
          }
        }
        const afterActiveMarkdown = stillActive ? readCurrentMarkdown() : null
        const newerActive = stillActive && afterActiveMarkdown !== null && afterActiveMarkdown !== finalMarkdown
        // 切到后台的标签在写入期间可能又有输入，切换时的快照已经更新到 markdown，不能丢掉。
        const newerInactive = !stillActive && latest.markdown !== markdown
        const keepTabDirty = newerActive || newerInactive
        const hadPendingExternal = latest.externalChange !== null
        apply({
          type: 'saveSucceeded',
          id: targetId,
          filePath,
          encoding,
          lineEnding,
          markdown: finalMarkdown,
          keepContent: newerInactive,
          savedFileRecoverySourceId: writeSourceRecoveryId,
          savedFileRecoverySourceRevision: writeSourceRecoveryRevision,
        })
        // 自动保存在写入期间若收到外部修改，不要把用户还没处理的提示横幅关掉；手动保存仍正常清除提示。
        if (source === 'user' || !hadPendingExternal) {
          apply({ type: 'setExternal', id: targetId, change: null })
        }
        if (previousFilePath !== null && !samePath(previousFilePath, filePath)) {
          void window.hypora.unwatchDocument(previousFilePath).catch((error: unknown) => {
            console.error('[Hypora] 停止文件监听失败', error)
          })
        }
        setNotice(null)
        recordRecentDocument(filePath)
        schedulePersistSession()
        if (untitledIdsToClear.some((id) => id !== null)) {
          apply({ type: 'setUntitledRecoveryId', id: targetId, untitledRecoveryId: null })
        }
        if (!sourceChangedDuringSave) recoveryTrackerRef.current.forget(targetId)
        // 写入期间标签已载入新的恢复来源时：跳过按路径清理（可能误删同路径的新来源或当前窗口快照），
        // 且若新来源与旧来源恰好是同一 ID（A→B→A），该 ID 仍被标签使用，不能按 ID 删除。
        const cleanupSourceId =
          sourceChangedDuringSave && latest.fileRecoverySourceId === writeSourceRecoveryId
            ? null
            : writeSourceRecoveryId
        void cleanupRecoveries(
          sourceChangedDuringSave ? [] : [previousFilePath, filePath],
          cleanupSourceId,
          untitledIdsToClear,
        )
        const activeAfter = activeTabOf(stateRef.current)
        if (activeAfter !== null && activeAfter.id !== targetId) {
          // 后台保存可能让主进程把图片目录切到该文件；恢复为当前标签的目录。
          void window.hypora.activateDocument(activeAfter.filePath).catch((error: unknown) => {
            console.error('[Hypora] 恢复当前文档目录失败', error)
          })
        }
        if (keepTabDirty) newerEdits = true
        if (newerActive && afterActiveMarkdown !== null) {
          // 写入期间内容又变了，文件里不是最新内容，仍保持未保存标记。
          apply({ type: 'edit' })
          apply({
            type: 'snapshot',
            id: targetId,
            markdown: afterActiveMarkdown,
            scrollTop: tabOf(targetId)?.scrollTop ?? latest.scrollTop,
          })
        }
        return newerEdits ? 'saved-dirty' : 'saved'
      } catch (error) {
        if (tabOf(targetId) === null) return 'stale'
        apply({ type: 'saveFailed', id: targetId, message: errorMessage(error) })
        return 'failed'
      } finally {
        savingRef.current = false
        const activeAfter = activeTabOf(stateRef.current)
        if (saved) {
          if (activeAfter !== null && activeAfter.id === targetId) {
            if (newerEdits) scheduleAutosave()
            else clearAutosaveTimer()
          }
        }
        // 后台标签的保存期间，当前标签的自动保存请求可能因为 savingRef 被占用而被跳过；这里补上。
        if (
          activeAfter !== null &&
          activeAfter.id !== targetId &&
          settingsRef.current.autoSave &&
          activeAfter.filePath !== null &&
          activeAfter.dirty &&
          activeAfter.externalChange === null &&
          activeAfter.saveError === null
        ) {
          scheduleAutosave()
        }
        const waiters = savingWaitersRef.current.splice(0)
        for (const resolve of waiters) resolve()
      }
    },
    [
      apply,
      cleanupRecoveries,
      clearAutosaveTimer,
      readCurrentMarkdown,
      recordRecentDocument,
      scheduleAutosave,
      schedulePersistSession,
      showNotice,
      tabOf,
    ],
  )

  const autosave = useCallback((): Promise<void> => {
    if (!settingsRef.current.autoSave) return Promise.resolve()
    const active = activeTabOf(stateRef.current)
    // 未命名文档不能自动保存：没有文件路径，需要用户选择保存位置。
    if (active === null || active.filePath === null || !active.dirty) return Promise.resolve()
    if (active.externalChange !== null) return Promise.resolve()
    if (savingRef.current) return Promise.resolve()
    return performSave(active.id, false, 'auto').then(() => undefined)
  }, [performSave])
  autosaveFnRef.current = autosave

  const save = useCallback((): Promise<void> => {
    const active = activeTabOf(stateRef.current)
    if (active === null) return Promise.resolve()
    return performSave(active.id, false).then(() => undefined)
  }, [performSave])

  const saveAs = useCallback((): Promise<void> => {
    const active = activeTabOf(stateRef.current)
    if (active === null) return Promise.resolve()
    return performSave(active.id, true).then(() => undefined)
  }, [performSave])

  // 切换标签/新建之前：快照当前标签；自动保存开启时先尝试保存，失败只记录在标签上，仍然继续切换。
  const leaveActiveTab = useCallback(async (): Promise<void> => {
    snapshotActive()
    const active = activeTabOf(stateRef.current)
    if (active === null) return
    const targetId = active.id
    while (true) {
      const tab = tabOf(targetId)
      if (tab === null) return
      if (!settingsRef.current.autoSave) return
      if (tab.filePath === null || tab.externalChange !== null || !tab.dirty) return
      if (savingRef.current) {
        await waitForSave()
        continue
      }
      const outcome = await performSave(targetId, false, 'auto')
      if (outcome === 'saved-dirty' || outcome === 'busy') continue
      return
    }
  }, [performSave, snapshotActive, tabOf, waitForSave])

  // MarkdownEditor 的 onChange 有防抖；输入时同步标记未保存并重置自动保存定时器，保证紧接着的 Ctrl+S 能保存刚输入的内容。
  const markEdited = useCallback((): void => {
    const active = activeTabOf(stateRef.current)
    if (active === null) return
    if (!active.dirty) apply({ type: 'edit' })
    scheduleAutosave()
    scheduleRecoverySnapshot()
  }, [apply, scheduleAutosave, scheduleRecoverySnapshot])

  // 防抖后的变更通知：保存成功后迟到的通知不应把刚保存的文档重新标记为未保存。
  const onEditorChange = useCallback((): void => {
    const active = activeTabOf(stateRef.current)
    if (active === null) return
    const markdown = editorRef.current?.getMarkdown() ?? ''
    setHeadings(extractHeadings(markdown))
    if (markdown === active.savedMarkdown) return
    if (!active.dirty) apply({ type: 'edit' })
    scheduleAutosave()
    scheduleRecoverySnapshot()
  }, [apply, scheduleAutosave, scheduleRecoverySnapshot])

  const onSourceChange = useCallback(
    (markdown: string): void => {
      sourceMarkdownRef.current = markdown
      // 源码模式不逐键重渲染 App：字数统计用防抖状态更新，避免影响输入法。
      if (sourceChangeStatsRef.current !== null) clearTimeout(sourceChangeStatsRef.current)
      sourceChangeStatsRef.current = setTimeout(() => {
        sourceChangeStatsRef.current = null
        setSourceStatsMarkdown(markdown)
      }, 200)
      const active = activeTabOf(stateRef.current)
      if (active === null) return
      setHeadings(extractHeadings(markdown))
      if (markdown === active.savedMarkdown) return
      if (!active.dirty) apply({ type: 'edit' })
      scheduleAutosave()
      scheduleRecoverySnapshot()
    },
    [apply, scheduleAutosave, scheduleRecoverySnapshot],
  )

  const toggleSourceMode = useCallback((): void => {
    const active = activeTabOf(stateRef.current)
    if (active === null) return
    if (sourceModeRef.current) {
      const markdown = sourceMarkdownRef.current
      if (sourceChangeStatsRef.current !== null) {
        clearTimeout(sourceChangeStatsRef.current)
        sourceChangeStatsRef.current = null
      }
      sourceModeRef.current = false
      setSourceMode(false)
      attachTab(active.id, markdown, active.selection, true)
      return
    }
    snapshotActive()
    const markdown = editorRef.current !== null ? editorRef.current.getMarkdown() : active.markdown
    sourceMarkdownRef.current = markdown
    setSourceStatsMarkdown(markdown)
    const sourceKey = nextSourceKeyRef.current
    nextSourceKeyRef.current += 1
    setSourceSession({ key: sourceKey, markdown, selection: null, focus: false })
    sourceModeRef.current = true
    setSourceMode(true)
    setHeadings(extractHeadings(markdown))
    setTableDialogOpen(false)
    setLinkDialogOpen(false)
  }, [attachTab, snapshotActive])

  const toggleSidebar = useCallback((): void => {
    if (!isPrimaryWindow) {
      setSidebarVisible((visible) => !visible)
      return
    }
    void ensureSettingsLoaded()
      .then(() => {
        const version = beginSettingsVersion()
        const visible = !settingsRef.current.sidebarVisible
        settingsRef.current = { ...settingsRef.current, sidebarVisible: visible }
        setSidebarVisible(visible)
        return window.hypora
          .updateSettings({ sidebarVisible: visible })
          .then((settings) => applySettingsResponse(version, settings))
      })
      .catch((error: unknown) => {
        console.error('[Hypora] 更新侧边栏设置失败', error)
      })
  }, [applySettingsResponse, beginSettingsVersion, ensureSettingsLoaded, isPrimaryWindow])

  const previewSidebarWidth = useCallback(
    (width: number): void => {
      beginSettingsVersion()
      const next = clampSidebarWidth(width)
      settingsRef.current = { ...settingsRef.current, sidebarWidth: next }
      setSidebarWidth(next)
    },
    [beginSettingsVersion],
  )

  const commitSidebarWidth = useCallback(
    (width: number): void => {
      beginSettingsVersion()
      const next = clampSidebarWidth(width)
      settingsRef.current = { ...settingsRef.current, sidebarWidth: next }
      setSidebarWidth(next)
      void ensureSettingsLoaded()
        .then(() => {
          const version = beginSettingsVersion()
          return window.hypora
            .updateSettings({ sidebarWidth: next })
            .then((settings) => applySettingsResponse(version, settings))
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 更新侧边栏宽度失败', error)
        })
    },
    [applySettingsResponse, beginSettingsVersion, ensureSettingsLoaded],
  )

  const setVaultExpanded = useCallback(
    (folderPath: string, dirs: string[]): void => {
      beginSettingsVersion()
      const optimistic = {
        ...settingsRef.current.vaultExpandedByFolder,
        [folderPath]: [...dirs],
      }
      settingsRef.current = { ...settingsRef.current, vaultExpandedByFolder: optimistic }
      setVaultExpandedByFolder(optimistic)
      void ensureSettingsLoaded()
        .then(() => {
          // 设置加载完成后基于最新磁盘状态合并，避免覆盖其他目录已记住的展开状态。
          const nextMap = {
            ...settingsRef.current.vaultExpandedByFolder,
            [folderPath]: [...dirs],
          }
          settingsRef.current = { ...settingsRef.current, vaultExpandedByFolder: nextMap }
          setVaultExpandedByFolder(nextMap)
          const version = beginSettingsVersion()
          return window.hypora
            .updateSettings({ vaultExpandedByFolder: nextMap })
            .then((settings) => applySettingsResponse(version, settings))
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 保存文件树展开状态失败', error)
        })
    },
    [applySettingsResponse, beginSettingsVersion, ensureSettingsLoaded],
  )

  const switchToTab = useCallback(
    async (id: string): Promise<void> => {
      const current = stateRef.current
      if (current.kind === 'empty') return
      if (!current.tabs.some((tab) => tab.id === id)) return
      if (current.activeId === id) return
      const requestId = ++openRequestRef.current
      await leaveActiveTab()
      if (requestId !== openRequestRef.current) return
      const target = tabOf(id)
      if (target === null) return
      apply({ type: 'activate', id })
      const active = tabOf(id)
      if (active === null) return
      attachTab(active.id, active.markdown, active.selection, true)
      schedulePersistSession()
      setTableDialogOpen(false)
      setOpenError(null)
      setNotice(null)
      void window.hypora.activateDocument(active.filePath).catch((error: unknown) => {
        console.error('[Hypora] 切换当前文档目录失败', error)
      })
    },
    [apply, attachTab, leaveActiveTab, schedulePersistSession, tabOf],
  )

  const activateTab = useCallback(
    (id: string): void => {
      void switchToTab(id)
    },
    [switchToTab],
  )

  const nextTab = useCallback((): void => {
    const current = stateRef.current
    if (current.kind === 'empty' || current.tabs.length < 2) return
    const index = current.tabs.findIndex((tab) => tab.id === current.activeId)
    if (index < 0) return
    const next = current.tabs[(index + 1) % current.tabs.length]
    activateTab(next.id)
  }, [activateTab])

  const prevTab = useCallback((): void => {
    const current = stateRef.current
    if (current.kind === 'empty' || current.tabs.length < 2) return
    const index = current.tabs.findIndex((tab) => tab.id === current.activeId)
    if (index < 0) return
    const prev = current.tabs[(index - 1 + current.tabs.length) % current.tabs.length]
    activateTab(prev.id)
  }, [activateTab])

  const openPath = useCallback(
    (filePath: string): void => {
      const existing = tabForPath(stateRef.current, filePath)
      if (existing !== null) {
        activateTab(existing.id)
        return
      }
      const requestId = ++openRequestRef.current
      void (async () => {
        await leaveActiveTab()
        if (requestId !== openRequestRef.current) return
        try {
          const result = await window.hypora.readDocument(filePath)
          if (requestId !== openRequestRef.current) return
          if (!result.ok) {
            setOpenError(openErrorMessage(result.code, result.message))
            return
          }
          const already = tabForPath(stateRef.current, filePath)
          if (already !== null) {
            activateTab(already.id)
            return
          }
          // 读取期间当前标签仍可编辑，切换前把最新输入快照下来。
          snapshotActive()
          clearAutosaveTimer()
          setOpenError(null)
          setNotice(null)
          setTableDialogOpen(false)
          const tab = buildTab({
            filePath,
            markdown: result.content,
            savedMarkdown: result.content,
            diskBaseline: result.content,
            encoding: result.encoding,
            lineEnding: result.lineEnding,
            dirty: false,
          })
          apply({ type: 'open', tab })
          mountTab(tab.markdown, tab.editorKey)
          schedulePersistSession()
          recordRecentDocument(filePath)
          void window.hypora.activateDocument(filePath).catch((error: unknown) => {
            console.error('[Hypora] 切换当前文档目录失败', error)
          })
        } catch (error) {
          if (requestId !== openRequestRef.current) return
          setOpenError(`无法打开文件：${errorMessage(error)}`)
        }
      })()
    },
    [
      activateTab,
      apply,
      buildTab,
      clearAutosaveTimer,
      leaveActiveTab,
      mountTab,
      recordRecentDocument,
      schedulePersistSession,
      snapshotActive,
    ],
  )

  const openLink = useCallback(
    (target: LinkTarget): void => {
      if (target.kind === 'external') {
        void window.hypora
          .openExternal(target.url)
          .then((ok) => {
            if (!ok) showNotice('无法打开该链接')
          })
          .catch((error: unknown) => {
            console.error('[Hypora] 打开外部链接失败', error)
            showNotice('无法打开该链接')
          })
        return
      }
      if (target.kind === 'markdown') {
        openPath(target.filePath)
        return
      }
      showNotice('仅支持打开 http、https、mailto 链接或相对路径的 Markdown 文件')
    },
    [openPath, showNotice],
  )

  const openInCurrentTab = useCallback(
    (filePath: string): void => {
      const existing = tabForPath(stateRef.current, filePath)
      if (existing !== null) {
        activateTab(existing.id)
        return
      }
      const requestId = ++openRequestRef.current
      void (async () => {
        if (activeTabOf(stateRef.current) === null) {
          // 没有当前标签时等同普通打开；openPath 会分配新的请求编号。
          openPath(filePath)
          return
        }
        let result: Awaited<ReturnType<typeof window.hypora.readDocument>>
        try {
          result = await window.hypora.readDocument(filePath)
        } catch (error) {
          if (requestId !== openRequestRef.current) return
          setOpenError(`无法打开文件：${errorMessage(error)}`)
          return
        }
        if (requestId !== openRequestRef.current) return
        if (!result.ok) {
          setOpenError(openErrorMessage(result.code, result.message))
          return
        }
        const already = tabForPath(stateRef.current, filePath)
        if (already !== null) {
          activateTab(already.id)
          return
        }
        const current = activeTabOf(stateRef.current)
        if (current === null) {
          const tab = buildTab({
            filePath,
            markdown: result.content,
            savedMarkdown: result.content,
            diskBaseline: result.content,
            encoding: result.encoding,
            lineEnding: result.lineEnding,
            dirty: false,
          })
          apply({ type: 'open', tab })
          mountTab(tab.markdown, tab.editorKey)
          schedulePersistSession()
          setOpenError(null)
          setNotice(null)
          setTableDialogOpen(false)
          recordRecentDocument(filePath)
          void window.hypora.activateDocument(filePath).catch((error: unknown) => {
            console.error('[Hypora] 切换当前文档目录失败', error)
          })
          return
        }
        // 先读完目标文件，再根据此刻标签的最新内容决定保存或确认丢弃。
        const targetId = current.id
        while (true) {
          if (requestId !== openRequestRef.current) return
          if (activeTabOf(stateRef.current)?.id !== targetId) return
          const tab = tabOf(targetId)
          if (tab === null) return
          if (settingsRef.current.autoSave && tab.filePath !== null && tab.externalChange === null) {
            if (!tab.dirty) break
            if (savingRef.current) {
              await waitForSave()
              continue
            }
            const outcome = await performSave(targetId, false, 'auto')
            if (outcome === 'saved' || outcome === 'saved-dirty' || outcome === 'busy') continue
            if (outcome === 'clean') break
            return
          }
          if (tab.dirty) {
            snapshotActive()
            if (!window.confirm(DISCARD_CONFIRM_MESSAGE)) return
          }
          break
        }
        if (requestId !== openRequestRef.current) return
        if (activeTabOf(stateRef.current)?.id !== targetId) return
        snapshotActive()
        const old = tabOf(targetId)
        if (old === null) return
        clearAutosaveTimer()
        if (old.filePath !== null) {
          void window.hypora.unwatchDocument(old.filePath).catch((error: unknown) => {
            console.error('[Hypora] 停止文件监听失败', error)
          })
        }
        void clearRecoveryForTab(old)
        apply({ type: 'close', id: old.id })
        const tab = buildTab({
          filePath,
          markdown: result.content,
          savedMarkdown: result.content,
          diskBaseline: result.content,
          encoding: result.encoding,
          lineEnding: result.lineEnding,
          dirty: false,
        })
        apply({ type: 'open', tab })
        mountTab(tab.markdown, tab.editorKey)
        schedulePersistSession()
        setOpenError(null)
        setNotice(null)
        setTableDialogOpen(false)
        recordRecentDocument(filePath)
        void window.hypora.activateDocument(filePath).catch((error: unknown) => {
          console.error('[Hypora] 切换当前文档目录失败', error)
        })
      })()
    },
    [
      activateTab,
      apply,
      buildTab,
      clearAutosaveTimer,
      clearRecoveryForTab,
      mountTab,
      openPath,
      performSave,
      recordRecentDocument,
      schedulePersistSession,
      snapshotActive,
      tabOf,
      waitForSave,
    ],
  )

  const createNew = useCallback((): void => {
    snapshotActive()
    const active = activeTabOf(stateRef.current)
    if (
      active !== null &&
      active.filePath === null &&
      !active.dirty &&
      active.markdown === '' &&
      !sourceModeRef.current
    ) {
      return
    }
    const requestId = ++openRequestRef.current
    void (async () => {
      await leaveActiveTab()
      if (requestId !== openRequestRef.current) return
      clearAutosaveTimer()
      setOpenError(null)
      setNotice(null)
      setTableDialogOpen(false)
      const tab = buildTab({
        filePath: null,
        markdown: '',
        savedMarkdown: '',
        diskBaseline: '',
        encoding: 'utf8',
        lineEnding: 'lf',
        dirty: false,
      })
      apply({ type: 'open', tab })
      mountTab('', tab.editorKey)
      schedulePersistSession()
      void window.hypora.activateDocument(null).catch((error: unknown) => {
        console.error('[Hypora] 重置图片保存位置失败', error)
      })
    })()
  }, [apply, buildTab, clearAutosaveTimer, leaveActiveTab, mountTab, schedulePersistSession, snapshotActive])

  const closeTabNow = useCallback(
    async (id: string): Promise<boolean> => {
      const initial = tabOf(id)
      if (initial === null) return false
      const isActiveInitially = activeTabOf(stateRef.current)?.id === id
      if (isActiveInitially) snapshotActive()
      let tab = tabOf(id)
      if (tab === null) return false
      if (settingsRef.current.autoSave && tab.filePath !== null && tab.externalChange === null) {
        while (true) {
          tab = tabOf(id)
          if (tab === null) return false
          if (!tab.dirty) break
          if (savingRef.current) {
            await waitForSave()
            continue
          }
          const outcome = await performSave(id, false, 'auto')
          if (outcome === 'saved' || outcome === 'saved-dirty' || outcome === 'clean' || outcome === 'busy') continue
          // 保存失败：保留标签并显示错误，不关闭。
          return false
        }
      } else if (tab.dirty) {
        if (!window.confirm(DISCARD_CONFIRM_MESSAGE)) return false
      }
      const closing = tabOf(id)
      if (closing === null) return false
      const closingActive = activeTabOf(stateRef.current)?.id === id
      if (closingActive) clearAutosaveTimer()
      if (closing.filePath !== null) {
        void window.hypora.unwatchDocument(closing.filePath).catch((error: unknown) => {
          console.error('[Hypora] 停止文件监听失败', error)
        })
      }
      apply({ type: 'close', id })
      schedulePersistSession()
      setTableDialogOpen(false)
      if (closingActive) {
        setOpenError(null)
        const next = activeTabOf(stateRef.current)
        if (next === null) {
          setHeadings([])
          sourceMarkdownRef.current = ''
          void window.hypora.activateDocument(null).catch((error: unknown) => {
            console.error('[Hypora] 重置图片保存位置失败', error)
          })
        } else {
          attachTab(next.id, next.markdown, next.selection, true)
          void window.hypora.activateDocument(next.filePath).catch((error: unknown) => {
            console.error('[Hypora] 切换当前文档目录失败', error)
          })
        }
      }
      await clearRecoveryForTab(closing)
      return true
    },
    [
      apply,
      clearAutosaveTimer,
      clearRecoveryForTab,
      performSave,
      attachTab,
      schedulePersistSession,
      snapshotActive,
      tabOf,
      waitForSave,
    ],
  )

  const closeTab = useCallback(
    (id: string): void => {
      void closeTabNow(id)
    },
    [closeTabNow],
  )

  // 批量关闭：固定标签永远跳过，目标标签本身不关闭；逐个复用保存/确认流程。
  const closeOtherTabs = useCallback(
    (id: string): void => {
      const state = stateRef.current
      if (state.kind === 'empty') return
      const targets = state.tabs.filter((tab) => tab.id !== id && !tab.pinned).map((tab) => tab.id)
      void (async () => {
        for (const target of targets) await closeTabNow(target)
      })()
    },
    [closeTabNow],
  )

  const closeTabsToRight = useCallback(
    (id: string): void => {
      const state = stateRef.current
      if (state.kind === 'empty') return
      const index = state.tabs.findIndex((tab) => tab.id === id)
      if (index < 0) return
      const targets = state.tabs
        .slice(index + 1)
        .filter((tab) => !tab.pinned)
        .map((tab) => tab.id)
      void (async () => {
        for (const target of targets) await closeTabNow(target)
      })()
    },
    [closeTabNow],
  )

  const moveTab = useCallback(
    (id: string, toIndex: number): void => {
      apply({ type: 'move', id, toIndex })
      schedulePersistSession()
    },
    [apply, schedulePersistSession],
  )

  const togglePinTab = useCallback(
    (id: string): void => {
      const tab = tabOf(id)
      if (tab === null) return
      apply({ type: 'setPinned', id, pinned: !tab.pinned })
      schedulePersistSession()
    },
    [apply, schedulePersistSession, tabOf],
  )

  const vaultPathBlocked = useCallback((targetPath: string, isDirectory: boolean): string | null => {
    const state = stateRef.current
    if (state.kind === 'empty') return null
    for (const tab of state.tabs) {
      if (tab.filePath === null) continue
      const exact = samePath(tab.filePath, targetPath)
      const inside = isDirectory && isPathInside(targetPath, tab.filePath)
      if (!exact && !inside) continue
      if (isDirectory && !exact) return '目录中有打开的文件，请先关闭'
      if (tab.dirty || tab.externalChange !== null) return '该文件有未保存的修改，请先保存或关闭'
    }
    return null
  }, [])

  const relocateTab = useCallback(
    (oldPath: string, newPath: string): void => {
      const tab = tabForPath(stateRef.current, oldPath)
      if (tab === null || tab.filePath === null) return
      const previousPath = tab.filePath
      const sourceRecoveryId = tab.fileRecoverySourceId
      if (previousPath === newPath) return
      // 路径变了，缓存的编辑器实例里的图片目录已失效。
      dropEditorInstance(tab.id)
      apply({ type: 'relocate', id: tab.id, filePath: newPath })
      // 重命名/移动期间 watcher 可能把旧路径的“已删除”事件挂到这个标签上；旧路径已失效，清掉提示。
      apply({ type: 'setExternal', id: tab.id, change: null })
      void window.hypora.unwatchDocument(previousPath).catch((error: unknown) => {
        console.error('[Hypora] 停止文件监听失败', error)
      })
      void cleanupRecoveries([previousPath], sourceRecoveryId, [])
      // 重新读取以把 watcher 挂到新路径；标签是干净的，磁盘内容与标签一致。
      void window.hypora.readDocument(newPath).catch((error: unknown) => {
        console.error('[Hypora] 重新监听文件失败', error)
      })
      if (activeTabOf(stateRef.current)?.id === tab.id) {
        void window.hypora.activateDocument(newPath).catch((error: unknown) => {
          console.error('[Hypora] 切换当前文档目录失败', error)
        })
      }
      recordRecentDocument(newPath)
      schedulePersistSession()
    },
    [apply, cleanupRecoveries, recordRecentDocument, schedulePersistSession],
  )

  const mutateVaultEntry = useCallback(
    async (
      targetPath: string,
      isDirectory: boolean,
      action: () => Promise<VaultMutationResult>,
    ): Promise<string | null> => {
      const blocked = vaultPathBlocked(targetPath, isDirectory)
      if (blocked !== null) {
        showNotice(blocked)
        return blocked
      }
      let result: VaultMutationResult
      try {
        result = await action()
      } catch (error) {
        const message = `操作失败：${errorMessage(error)}`
        showNotice(message)
        return message
      }
      if (!result.ok) {
        showNotice(result.message)
        return result.message
      }
      // 精确比较：仅大小写不同的重命名也要让标签跟随新路径。
      if (result.path !== targetPath) relocateTab(targetPath, result.path)
      await refreshVault()
      return null
    },
    [refreshVault, relocateTab, showNotice, vaultPathBlocked],
  )

  const vaultCreateNote = useCallback(
    async (dirPath: string, name: string): Promise<string | null> => {
      let result: VaultMutationResult
      try {
        result = await window.hypora.createVaultNote(dirPath, name)
      } catch (error) {
        const message = `操作失败：${errorMessage(error)}`
        showNotice(message)
        return message
      }
      if (!result.ok) {
        showNotice(result.message)
        return result.message
      }
      await refreshVault()
      openPath(result.path)
      return null
    },
    [openPath, refreshVault, showNotice],
  )

  const vaultRenameEntry = useCallback(
    (entryPath: string, name: string, isDirectory: boolean): Promise<string | null> =>
      mutateVaultEntry(entryPath, isDirectory, () => window.hypora.renameVaultEntry(entryPath, name)),
    [mutateVaultEntry],
  )

  const vaultMoveEntry = useCallback(
    (entryPath: string, targetDir: string, isDirectory: boolean): Promise<string | null> =>
      mutateVaultEntry(entryPath, isDirectory, () => window.hypora.moveVaultEntry(entryPath, targetDir)),
    [mutateVaultEntry],
  )

  const vaultDeleteEntry = useCallback(
    async (entryPath: string, isDirectory: boolean): Promise<string | null> => {
      const blocked = vaultPathBlocked(entryPath, isDirectory)
      if (blocked !== null) {
        showNotice(blocked)
        return blocked
      }
      const name = entryPath.split(/[\\/]/).pop() ?? entryPath
      const kind = isDirectory ? '目录及其内容' : '文件'
      if (!window.confirm(`确定删除“${name}”吗？${kind}会移到回收站。`)) return null
      let result: VaultMutationResult
      try {
        result = await window.hypora.deleteVaultEntry(entryPath)
      } catch (error) {
        const message = `操作失败：${errorMessage(error)}`
        showNotice(message)
        return message
      }
      if (!result.ok) {
        showNotice(result.message)
        return result.message
      }
      const tab = tabForPath(stateRef.current, entryPath)
      if (tab !== null) closeTab(tab.id)
      await refreshVault()
      return null
    },
    [closeTab, refreshVault, showNotice, vaultPathBlocked],
  )

  const openVersionHistory = useCallback(
    (tabId: string): void => {
      const tab = tabOf(tabId)
      if (tab === null || tab.filePath === null) return
      setVersionDialog({ tabId, filePath: tab.filePath })
    },
    [tabOf],
  )

  const closeVersionDialog = useCallback((): void => {
    setVersionDialog(null)
  }, [])

  const restoreVersion = useCallback(
    async (version: {
      content: string
      encoding: TextEncoding
      lineEnding: LineEnding
    }): Promise<void> => {
      const target = versionDialog
      if (target === null) return
      if (activeTabOf(stateRef.current)?.id !== target.tabId) await switchToTab(target.tabId)
      const tab = tabOf(target.tabId)
      if (tab === null || activeTabOf(stateRef.current)?.id !== tab.id) return
      if (tab.dirty && !window.confirm('当前修改尚未保存，恢复历史版本会覆盖它，继续吗？')) return
      // 恢复不应立刻被自动保存写盘。
      clearAutosaveTimer()
      const key = nextEditorKeyRef.current
      nextEditorKeyRef.current += 1
      recoveryTrackerRef.current.forget(tab.id)
      apply({
        type: 'replaceContent',
        id: tab.id,
        markdown: version.content,
        encoding: version.encoding,
        lineEnding: version.lineEnding,
        dirty: true,
        editorKey: key,
        savedMarkdown: tab.savedMarkdown,
        diskBaseline: tab.diskBaseline,
      })
      mountTab(version.content, key, null, true)
      setVersionDialog(null)
      showNotice('已载入历史版本，尚未写入磁盘')
    },
    [apply, clearAutosaveTimer, mountTab, showNotice, switchToTab, tabOf, versionDialog],
  )

  const closeDocument = useCallback((): void => {
    const active = activeTabOf(stateRef.current)
    if (active !== null) closeTab(active.id)
  }, [closeTab])

  const openDialog = useCallback((): void => {
    void window.hypora
      .pickDocument()
      .then((result) => {
        if (!result.canceled) openPath(result.filePath)
      })
      .catch((error: unknown) => {
        setOpenError(`无法打开文件：${errorMessage(error)}`)
      })
  }, [openPath])

  const openFolder = useCallback((): void => {
    void window.hypora
      .pickFolder()
      .then((result) => {
        if (result.canceled) return
        void refreshVault()
        if (result.lastFile !== null) openPath(result.lastFile)
      })
      .catch((error: unknown) => {
        setOpenError(`无法打开文件夹：${errorMessage(error)}`)
      })
  }, [openPath, refreshVault])

  // 启动或刷新页面时恢复上次打开的文件夹（主进程已静默重新打开）及其上次打开的文档。
  const restoreLastFolder = useCallback(
    async (skipRestoreFile: boolean): Promise<void> => {
      try {
        await ensureSettingsLoaded()
        const lastFolder = settingsRef.current.lastFolder ?? null
        const listing = await refreshVault()
        if (lastFolder === null) return
        if (listing === null || listing.folderPath !== lastFolder) {
          const version = beginSettingsVersion()
          settingsRef.current = { ...settingsRef.current, lastFolder: null }
          await window.hypora
            .updateSettings({ lastFolder: null })
            .then((settings) => applySettingsResponse(version, settings))
          return
        }
        if (skipRestoreFile) return
        const lastFileByFolder = settingsRef.current.lastFileByFolder ?? {}
        const lastFile = lastFileByFolder[lastFolder] ?? null
        if (lastFile !== null) openPath(lastFile)
      } catch (error) {
        console.error('[Hypora] 恢复上次打开的文件夹失败', error)
      }
    },
    [applySettingsResponse, beginSettingsVersion, ensureSettingsLoaded, openPath, refreshVault],
  )

  const restoreSession = useCallback(async (): Promise<void> => {
    const requestAtStart = openRequestRef.current
    try {
      await ensureSettingsLoaded()
      const session = settingsRef.current.session ?? null
      if (session !== null && Array.isArray(session.files) && session.files.length > 0) {
        const restored = (
          await loadSessionDocuments(session.files, (filePath) =>
            window.hypora.readDocument(filePath).catch((error: unknown) => {
              console.error('[Hypora] 读取会话文件失败', error)
              throw error
            }),
          )
        ).map((document) => ({
          filePath: document.filePath,
          tab: buildTab({
            filePath: document.filePath,
            markdown: document.content,
            savedMarkdown: document.content,
            diskBaseline: document.content,
            encoding: document.encoding,
            lineEnding: document.lineEnding,
            dirty: false,
          }),
        }))
        if (restored.length > 0) {
          // 恢复期间用户已经新建或打开了标签，不要抢走当前标签或覆盖其内容。
          if (stateRef.current.kind !== 'empty' || openRequestRef.current !== requestAtStart) return
          for (const item of restored) apply({ type: 'open', tab: item.tab })
          const pinnedFiles = session.pinnedFiles ?? []
          for (const item of restored) {
            if (item.filePath !== null && pinnedFiles.some((pinned) => samePath(pinned, item.filePath))) {
              apply({ type: 'setPinned', id: item.tab.id, pinned: true })
            }
          }
          const activeFile = session.activeFile
          const preferred =
            activeFile !== null
              ? restored.find((item) => samePath(item.filePath, activeFile))
              : undefined
          const activeItem = preferred ?? restored[restored.length - 1]
          apply({ type: 'activate', id: activeItem.tab.id })
          mountTab(activeItem.tab.markdown, activeItem.tab.editorKey)
          schedulePersistSession()
          void window.hypora.activateDocument(activeItem.filePath).catch((error: unknown) => {
            console.error('[Hypora] 切换当前文档目录失败', error)
          })
          void restoreLastFolder(true)
          return
        }
        const version = beginSettingsVersion()
        settingsRef.current = { ...settingsRef.current, session: null }
        await window.hypora
          .updateSettings({ session: null })
          .then((settings) => applySettingsResponse(version, settings))
          .catch((error: unknown) => {
            console.error('[Hypora] 清空会话失败', error)
          })
      }
    } catch (error) {
      console.error('[Hypora] 恢复上次会话失败', error)
    }
    await restoreLastFolder(false)
  }, [
    apply,
    applySettingsResponse,
    beginSettingsVersion,
    buildTab,
    ensureSettingsLoaded,
    mountTab,
    restoreLastFolder,
    schedulePersistSession,
  ])

  const applyDiskVersion = useCallback(
    (tabId: string, change: Extract<ExternalChange, { kind: 'content' }>): void => {
      clearAutosaveTimer()
      recoveryTrackerRef.current.forget(tabId)
      const sourceRecoveryId = tabOf(tabId)?.fileRecoverySourceId ?? null
      void cleanupRecoveries([change.filePath], sourceRecoveryId, [])
      const key = nextEditorKeyRef.current
      nextEditorKeyRef.current += 1
      apply({
        type: 'replaceContent',
        id: tabId,
        markdown: change.content,
        encoding: change.encoding,
        lineEnding: change.lineEnding,
        dirty: false,
        editorKey: key,
        savedMarkdown: change.content,
        diskBaseline: change.content,
        fileRecoverySourceId: null,
      })
      mountTab(change.content, key)
      setOpenError(null)
    },
    [apply, cleanupRecoveries, clearAutosaveTimer, mountTab, tabOf],
  )

  const loadDiskVersion = useCallback((): void => {
    const active = activeTabOf(stateRef.current)
    if (active === null || active.externalChange === null || active.externalChange.kind !== 'content') return
    applyDiskVersion(active.id, active.externalChange)
  }, [applyDiskVersion])

  const keepLocalVersion = useCallback((): void => {
    const active = activeTabOf(stateRef.current)
    if (active === null || active.externalChange === null || active.externalChange.kind !== 'content') return
    // 记住这份外部内容作为基线：同样的内容不再提示，之后的变化仍会提示。
    apply({ type: 'keepLocal', id: active.id, diskBaseline: active.externalChange.content })
  }, [apply])

  const discardRecovery = useCallback(async (entry: RecoveryEntry): Promise<void> => {
    if (restoringRecoveryIdsRef.current.has(entry.id)) return
    forgetRecoveryForEntry(entry)
    await window.hypora.discardRecovery(entry.id).catch((error: unknown) => {
      console.error('[Hypora] 丢弃恢复副本失败', error)
    })
    setRecoveries((list) => list.filter((item) => item.id !== entry.id))
  }, [forgetRecoveryForEntry])

  const restoreRecovery = useCallback(
    async (entry: RecoveryEntry): Promise<void> => {
      if (restoringRecoveryIdsRef.current.has(entry.id)) return
      restoringRecoveryIdsRef.current.add(entry.id)
      setRestoringRecoveryIds(new Set(restoringRecoveryIdsRef.current))
      try {
        const content = await window.hypora.readRecovery(entry.id).catch((error: unknown) => {
          console.error('[Hypora] 读取恢复副本失败', error)
          return null
        })
        if (content === null) {
          setRecoveries((list) => list.filter((item) => item.id !== entry.id))
          return
        }
        // 恢复来源条目继续保留在磁盘上作为崩溃保护；标签记住它的 ID，
        // 只有保存/关闭/另存为/重命名/加载磁盘版本时才按该 ID 精确清理。
        const entryFilePath = entry.kind === 'file' ? entry.filePath : null
        const existing = entryFilePath !== null ? tabForPath(stateRef.current, entryFilePath) : null
        if (existing !== null && entryFilePath !== null) {
          await switchToTab(existing.id)
          let diskContent: string | null = null
          let encoding = entry.encoding
          let lineEnding = entry.lineEnding
          try {
            const disk = await window.hypora.readDocument(entryFilePath)
            if (disk.ok) {
              diskContent = disk.content
              encoding = disk.encoding
              lineEnding = disk.lineEnding
            }
          } catch (error) {
            console.error('[Hypora] 读取磁盘文件失败', error)
          }
          // 读取磁盘期间用户可能切走了；恢复内容必须挂到该文件自己的标签上，不能挂到当前标签。
          if (activeTabOf(stateRef.current)?.id !== existing.id) {
            await switchToTab(existing.id)
          }
          const tab = tabOf(existing.id)
          if (tab === null || activeTabOf(stateRef.current)?.id !== tab.id) return
          const key = nextEditorKeyRef.current
          nextEditorKeyRef.current += 1
          apply({
            type: 'replaceContent',
            id: tab.id,
            markdown: content.markdown,
            encoding,
            lineEnding,
            dirty: true,
            editorKey: key,
            savedMarkdown: diskContent ?? '',
            diskBaseline: diskContent ?? '',
            fileRecoverySourceId: entry.id,
          })
          mountTab(content.markdown, key)
          // 恢复来源条目仍在磁盘上时先把它当作已写入快照，避免静置时立刻再生成同内容副本；
          // 若恢复期间来源条目被并发清理，则立刻为该标签补写当前窗口自己的快照。
          trackRestoredFileSnapshot(tab.id, entryFilePath, encoding, lineEnding, content.markdown, entry.id)
          schedulePersistSession()
          setOpenError(null)
          setNotice(null)
          setTableDialogOpen(false)
          recordRecentDocument(entryFilePath)
          return
        }
        const requestId = ++openRequestRef.current
        await leaveActiveTab()
        if (requestId !== openRequestRef.current) return
        setOpenError(null)
        setNotice(null)
        setTableDialogOpen(false)
        if (entryFilePath !== null) {
          let diskContent: string | null = null
          let encoding = entry.encoding
          let lineEnding = entry.lineEnding
          try {
            const disk = await window.hypora.readDocument(entryFilePath)
            if (disk.ok) {
              diskContent = disk.content
              encoding = disk.encoding
              lineEnding = disk.lineEnding
            }
          } catch (error) {
            console.error('[Hypora] 读取磁盘文件失败', error)
          }
          if (requestId !== openRequestRef.current) return
          snapshotActive()
          const tab = buildTab({
            filePath: entryFilePath,
            markdown: content.markdown,
            savedMarkdown: diskContent ?? '',
            diskBaseline: diskContent ?? '',
            encoding,
            lineEnding,
            dirty: true,
            fileRecoverySourceId: entry.id,
          })
          apply({ type: 'open', tab })
          mountTab(tab.markdown, tab.editorKey)
          trackRestoredFileSnapshot(tab.id, entryFilePath, encoding, lineEnding, content.markdown, entry.id)
          schedulePersistSession()
          recordRecentDocument(entryFilePath)
          void window.hypora.activateDocument(entryFilePath).catch((error: unknown) => {
            console.error('[Hypora] 切换当前文档目录失败', error)
          })
        } else {
          snapshotActive()
          const tab = buildTab({
            filePath: null,
            markdown: content.markdown,
            savedMarkdown: '',
            diskBaseline: '',
            encoding: entry.encoding,
            lineEnding: entry.lineEnding,
            dirty: true,
            untitledRecoveryId: entry.id,
          })
          apply({ type: 'open', tab })
          mountTab(tab.markdown, tab.editorKey)
          schedulePersistSession()
          void window.hypora.activateDocument(null).catch((error: unknown) => {
            console.error('[Hypora] 重置图片保存位置失败', error)
          })
        }
      } finally {
        restoringRecoveryIdsRef.current.delete(entry.id)
        setRestoringRecoveryIds(new Set(restoringRecoveryIdsRef.current))
      }
    },
    [
      apply,
      buildTab,
      leaveActiveTab,
      mountTab,
      recordRecentDocument,
      schedulePersistSession,
      snapshotActive,
      switchToTab,
      tabOf,
      trackRestoredFileSnapshot,
    ],
  )

  const toggleAutoSave = useCallback((): void => {
    void ensureSettingsLoaded()
      .then(() => {
        const version = beginSettingsVersion()
        const enabled = !settingsRef.current.autoSave
        settingsRef.current = { ...settingsRef.current, autoSave: enabled }
        setAutoSaveEnabled(enabled)
        if (enabled) scheduleAutosave()
        else clearAutosaveTimer()
        return window.hypora.updateSettings({ autoSave: enabled }).then((settings) => {
          if (applySettingsResponse(version, settings) && !settings.autoSave) clearAutosaveTimer()
        })
      })
      .catch((error: unknown) => {
        console.error('[Hypora] 更新自动保存设置失败', error)
      })
  }, [applySettingsResponse, beginSettingsVersion, clearAutosaveTimer, ensureSettingsLoaded, scheduleAutosave])

  const updatePreferences = useCallback(
    (patch: Partial<Settings>): void => {
      void ensureSettingsLoaded()
        .then(() => {
          const version = beginSettingsVersion()
          settingsRef.current = { ...settingsRef.current, ...patch }
          if (patch.theme !== undefined) setTheme(patch.theme)
          if (patch.fontSize !== undefined) setFontSize(patch.fontSize)
          if (patch.sidebarWidth !== undefined) setSidebarWidth(clampSidebarWidth(patch.sidebarWidth))
          if (patch.editorContentWidth !== undefined) {
            setEditorContentWidth(clampEditorContentWidth(patch.editorContentWidth))
          }
          if (patch.lineHeight !== undefined) setLineHeight(patch.lineHeight)
          if (patch.codeFontFamily !== undefined) setCodeFontFamily(patch.codeFontFamily)
          if (patch.exportDirectory !== undefined) setExportDirectory(patch.exportDirectory)
          if (patch.autoSaveDelayMs !== undefined) setAutoSaveDelayMs(patch.autoSaveDelayMs)
          if (patch.printTimeoutMs !== undefined) setPrintTimeoutMs(patch.printTimeoutMs)
          if (patch.backgroundTabLimit !== undefined) {
            setBackgroundTabLimit(patch.backgroundTabLimit)
            setEditorInstanceLimit(patch.backgroundTabLimit)
          }
          if (patch.autoSave !== undefined) {
            setAutoSaveEnabled(patch.autoSave)
            if (patch.autoSave) scheduleAutosave()
            else clearAutosaveTimer()
          }
          return window.hypora
            .updateSettings(patch)
            .then((settings) => applySettingsResponse(version, settings))
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 更新设置失败', error)
        })
    },
    [applySettingsResponse, beginSettingsVersion, clearAutosaveTimer, ensureSettingsLoaded, scheduleAutosave],
  )

  const changeTheme = useCallback(
    (nextTheme: ThemeSetting): void => {
      void ensureSettingsLoaded()
        .then(() => {
          const version = beginSettingsVersion()
          settingsRef.current = { ...settingsRef.current, theme: nextTheme }
          setTheme(nextTheme)
          return window.hypora
            .updateSettings({ theme: nextTheme })
            .then((settings) => applySettingsResponse(version, settings))
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 更新主题设置失败', error)
        })
    },
    [applySettingsResponse, beginSettingsVersion, ensureSettingsLoaded],
  )

  const changeFontSize = useCallback(
    (direction: 'increase' | 'decrease' | 'reset'): void => {
      void ensureSettingsLoaded()
        .then(() => {
          const version = beginSettingsVersion()
          const current = settingsRef.current.fontSize
          const next =
            direction === 'reset'
              ? FONT_SIZE_DEFAULT
              : direction === 'increase'
                ? Math.min(FONT_SIZE_MAX, current + 1)
                : Math.max(FONT_SIZE_MIN, current - 1)
          settingsRef.current = { ...settingsRef.current, fontSize: next }
          setFontSize(next)
          return window.hypora
            .updateSettings({ fontSize: next })
            .then((settings) => applySettingsResponse(version, settings))
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 更新字号设置失败', error)
        })
    },
    [applySettingsResponse, beginSettingsVersion, ensureSettingsLoaded],
  )

  const exportDocument = useCallback(
    async (format: ExportFormat): Promise<void> => {
      const active = activeTabOf(stateRef.current)
      if (active === null) return
      const markdown = readCurrentMarkdown() ?? active.markdown
      const filePath = active.filePath
      const name = filePath ? (filePath.split(/[\\/]/).pop() ?? '') : ''
      const title = filePath ? name.replace(/\.md$/i, '') : '未命名'
      const defaultName = `${title}.${format}`
      const directory = resolveExportDirectory(settingsRef.current.exportDirectory, filePath)
      try {
        const { buildExportDocument } = await import('./export/buildExportDocument')
        const html = await buildExportDocument({
          markdown,
          title,
          documentPath: filePath,
          pendingAssetsDir: window.hypora.pendingAssetsDir,
          contentMaxWidth: settingsRef.current.editorContentWidth,
        })
        const result = await window.hypora.exportDocument(format, html, defaultName, directory)
        if ('canceled' in result) return
        if (result.ok) showNotice(`已导出：${result.filePath}`)
        else showNotice(`导出失败：${result.message}`)
      } catch (error) {
        console.error('[Hypora] 导出失败', error)
        showNotice('导出失败')
      }
    },
    [readCurrentMarkdown, showNotice],
  )

  const exportWord = useCallback(async (): Promise<void> => {
    const active = activeTabOf(stateRef.current)
    if (active === null) return
    const markdown = readCurrentMarkdown() ?? active.markdown
    const filePath = active.filePath
    const name = filePath ? (filePath.split(/[\\/]/).pop() ?? '') : ''
    const title = filePath ? name.replace(/\.md$/i, '') : '未命名'
    const defaultName = `${title}.docx`
    const directory = resolveExportDirectory(settingsRef.current.exportDirectory, filePath)
    try {
      const { buildDocxModel } = await import('./export/buildExportDocument')
      const model = await buildDocxModel({
        markdown,
        title,
        documentPath: filePath,
        pendingAssetsDir: window.hypora.pendingAssetsDir,
      })
      const result = await window.hypora.exportDocx(model, defaultName, directory)
      if ('canceled' in result) return
      if (result.ok) showNotice(`已导出：${result.filePath}`)
      else showNotice(`导出失败：${result.message}`)
    } catch (error) {
      console.error('[Hypora] 导出失败', error)
      showNotice('导出失败')
    }
  }, [readCurrentMarkdown, showNotice])

  const printDocument = useCallback(async (): Promise<void> => {
    const active = activeTabOf(stateRef.current)
    if (active === null) return
    const markdown = readCurrentMarkdown() ?? active.markdown
    const filePath = active.filePath
    const name = filePath ? (filePath.split(/[\\/]/).pop() ?? '') : ''
    const title = filePath ? name.replace(/\.md$/i, '') : '未命名'
    try {
      const { buildExportDocument } = await import('./export/buildExportDocument')
      const html = await buildExportDocument({
        markdown,
        title,
        documentPath: filePath,
        pendingAssetsDir: window.hypora.pendingAssetsDir,
        contentMaxWidth: settingsRef.current.editorContentWidth,
      })
      const result = await window.hypora.printDocument(html)
      if ('canceled' in result || result.ok) return
      showNotice(`打印失败：${result.message}`)
    } catch (error) {
      console.error('[Hypora] 打印失败', error)
      showNotice('打印失败')
    }
  }, [readCurrentMarkdown, showNotice])

  const closeTableDialog = useCallback((): void => {
    setTableDialogOpen(false)
  }, [])

  const closePreferences = useCallback((): void => {
    setPreferencesOpen(false)
  }, [])

  const closeAbout = useCallback((): void => {
    setAboutOpen(false)
  }, [])

  const closeLinkDialog = useCallback((): void => {
    setLinkDialogOpen(false)
  }, [])

  const confirmInsertTable = useCallback((row: number, col: number): void => {
    setTableDialogOpen(false)
    editorRef.current?.insertTable(row, col)
  }, [])

  const confirmLink = useCallback((href: string, text?: string): void => {
    setLinkDialogOpen(false)
    if (activeTabOf(stateRef.current) === null || sourceModeRef.current) return
    editorRef.current?.applyLink(href, text)
  }, [])

  const toggleFormat = useCallback((kind: FormatKind): void => {
    if (activeTabOf(stateRef.current) === null || sourceModeRef.current) return
    editorRef.current?.toggleFormat(kind)
  }, [])

  const clearFormat = useCallback((): void => {
    if (activeTabOf(stateRef.current) === null || sourceModeRef.current) return
    editorRef.current?.clearFormat()
  }, [])

  const insertInlineMath = useCallback((): void => {
    if (activeTabOf(stateRef.current) === null || sourceModeRef.current) return
    editorRef.current?.insertInlineMath()
  }, [])

  const insertFootnote = useCallback((): void => {
    if (activeTabOf(stateRef.current) === null || sourceModeRef.current) return
    editorRef.current?.insertFootnote()
  }, [])

  const insertImageFromDialog = useCallback((): void => {
    if (activeTabOf(stateRef.current) === null || sourceModeRef.current) return
    void window.hypora
      .pickImages()
      .then(async (result) => {
        if (result.canceled) return
        for (const filePath of result.filePaths) {
          try {
            const imported = await window.hypora.importImage(filePath)
            if (!imported.ok) {
              showNotice(`插入图片失败：${imported.message}`)
              continue
            }
            if (activeTabOf(stateRef.current) === null || sourceModeRef.current) break
            const alt = baseNameOf(filePath).replace(/\.[^.]+$/, '')
            editorRef.current?.insertImage(imported.relativePath, alt)
          } catch (error) {
            console.error('[Hypora] 插入图片失败', error)
            showNotice('插入图片失败')
          }
        }
      })
      .catch((error: unknown) => {
        console.error('[Hypora] 选择图片失败', error)
        showNotice('无法选择图片')
      })
  }, [showNotice])

  const requestFind = useCallback((replace: boolean): void => {
    if (sourceModeRef.current || activeTabOf(stateRef.current) === null) return
    const seq = findSeqRef.current + 1
    findSeqRef.current = seq
    setFindRequest({ replace, seq })
  }, [])

  const closeNavigationDialog = useCallback((): void => {
    setNavigationDialog(null)
  }, [])

  const runMenuAction = useCallback(
    (action: MenuAction): void => {
      const insertKind = INSERT_BLOCK_ACTIONS[action]
      if (insertKind !== undefined) {
        if (activeTabOf(stateRef.current) !== null && !sourceModeRef.current) {
          editorRef.current?.insertBlock(insertKind)
        }
        return
      }
      if (action === 'new') createNew()
      else if (action === 'newWindow') {
        void window.hypora.newWindow().catch((error: unknown) => {
          console.error('[Hypora] 新建窗口失败', error)
          showNotice('无法新建窗口')
        })
      } else if (action === 'open') openDialog()
      else if (action === 'openFolder') openFolder()
      else if (action === 'save') void save()
      else if (action === 'saveAs') void saveAs()
      else if (action === 'closeTab') closeDocument()
      else if (action === 'find') requestFind(false)
      else if (action === 'replace') requestFind(true)
      else if (action === 'nextTab') nextTab()
      else if (action === 'prevTab') prevTab()
      else if (action === 'toggleAutoSave') toggleAutoSave()
      else if (action === 'preferences') setPreferencesOpen(true)
      else if (action === 'about') setAboutOpen(true)
      else if (action === 'formatBold') toggleFormat('bold')
      else if (action === 'formatItalic') toggleFormat('italic')
      else if (action === 'formatStrikethrough') toggleFormat('strikethrough')
      else if (action === 'formatInlineCode') toggleFormat('inlineCode')
      else if (action === 'formatHighlight') toggleFormat('highlight')
      else if (action === 'clearFormat') clearFormat()
      else if (action === 'insertInlineMath') insertInlineMath()
      else if (action === 'insertFootnote') insertFootnote()
      else if (action === 'insertImage') insertImageFromDialog()
      else if (action === 'formatLink') {
        if (activeTabOf(stateRef.current) !== null && !sourceModeRef.current) setLinkDialogOpen(true)
      } else if (action === 'insertTable') {
        if (activeTabOf(stateRef.current) !== null && !sourceModeRef.current) setTableDialogOpen(true)
      } else if (action === 'themeLight') changeTheme('light')
      else if (action === 'themeDark') changeTheme('dark')
      else if (action === 'themeSystem') changeTheme('system')
      else if (action === 'fontSizeIncrease') changeFontSize('increase')
      else if (action === 'fontSizeDecrease') changeFontSize('decrease')
      else if (action === 'fontSizeReset') changeFontSize('reset')
      else if (action === 'toggleSourceMode') toggleSourceMode()
      else if (action === 'toggleSidebar') toggleSidebar()
      else if (action === 'toggleFocusMode') setFocusMode((enabled) => !enabled)
      else if (action === 'toggleTypewriterMode') setTypewriterMode((enabled) => !enabled)
      else if (action === 'exportHtml') void exportDocument('html')
      else if (action === 'exportPdf') void exportDocument('pdf')
      else if (action === 'exportWord') void exportWord()
      else if (action === 'printDocument') void printDocument()
      else if (action === 'quickOpen') setNavigationDialog('quick-open')
      else if (action === 'searchVault') setNavigationDialog('search')
    },
    [
      changeFontSize,
      changeTheme,
      clearFormat,
      closeDocument,
      createNew,
      exportDocument,
      exportWord,
      insertFootnote,
      insertImageFromDialog,
      insertInlineMath,
      nextTab,
      openDialog,
      openFolder,
      prevTab,
      printDocument,
      requestFind,
      save,
      saveAs,
      showNotice,
      toggleAutoSave,
      toggleFormat,
      toggleSidebar,
      toggleSourceMode,
    ],
  )

  useEffect(() => {
    void ensureSettingsLoaded()
  }, [ensureSettingsLoaded])

  useEffect(() => {
    let disposed = false
    window.hypora
      .listRecoveries()
      .then((entries) => {
        if (!disposed) setRecoveries(entries)
      })
      .catch((error: unknown) => {
        console.error('[Hypora] 读取恢复副本列表失败', error)
      })
    return () => {
      disposed = true
    }
  }, [])

  useEffect(() => {
    const timer = setInterval(() => writeRecoverySnapshot(), RECOVERY_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [writeRecoverySnapshot])

  useEffect(() => {
    const title = tabsTitle(state)
    if (document.title !== title) document.title = title
  }, [state])

  useEffect(() => {
    return window.hypora.onMenu(runMenuAction)
  }, [runMenuAction])

  useEffect(() => {
    return window.hypora.onOpenRecent((filePath) => openPath(filePath))
  }, [openPath])

  useEffect(() => {
    return window.hypora.onSettingsChanged((settings) => {
      const autoSaveWasEnabled = settingsRef.current.autoSave
      applySettings(settings)
      if (!settings.autoSave) clearAutosaveTimer()
      else if (!autoSaveWasEnabled) scheduleAutosave()
    })
  }, [applySettings, clearAutosaveTimer, scheduleAutosave])

  useEffect(() => {
    return window.hypora.onVaultChanged(() => {
      void refreshVault()
    })
  }, [refreshVault])

  useEffect(() => {
    return window.hypora.onExternalChanged((change) => {
      const state = stateRef.current
      const tab = tabForPath(state, change.filePath)
      if (tab === null) return
      const active = activeTabOf(state)
      const isActive = active !== null && active.id === tab.id
      if (change.kind === 'deleted') {
        if (isActive) clearAutosaveTimer()
        apply({ type: 'setExternal', id: tab.id, change: { kind: 'deleted', filePath: change.filePath } })
        return
      }
      if (change.content === tab.savedMarkdown || change.content === tab.diskBaseline) {
        // 磁盘又回到已保存/已接受的内容，之前挂起的提示已过时。
        if (tab.externalChange !== null) {
          apply({ type: 'setExternal', id: tab.id, change: null })
          if (isActive) scheduleAutosave()
        }
        return
      }
      if (!tab.dirty) {
        if (isActive) {
          applyDiskVersion(tab.id, change)
          showNotice(EXTERNAL_RELOAD_NOTICE)
        } else {
          apply({
            type: 'replaceContent',
            id: tab.id,
            markdown: change.content,
            encoding: change.encoding,
            lineEnding: change.lineEnding,
            dirty: false,
            editorKey: tab.editorKey,
            savedMarkdown: change.content,
            diskBaseline: change.content,
            fileRecoverySourceId: null,
          })
        }
        return
      }
      if (isActive) clearAutosaveTimer()
      const previous = tab.externalChange
      if (previous !== null && previous.kind === 'content' && previous.content === change.content) return
      apply({ type: 'setExternal', id: tab.id, change })
    })
  }, [apply, applyDiskVersion, clearAutosaveTimer, scheduleAutosave, showNotice])

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) clearTimeout(noticeTimerRef.current)
      if (autosaveTimerRef.current !== null) clearTimeout(autosaveTimerRef.current)
      if (recoveryTimerRef.current !== null) clearTimeout(recoveryTimerRef.current)
      if (sessionTimerRef.current !== null) clearTimeout(sessionTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (initialOpenRef.current) return
    initialOpenRef.current = true
    if (!isPrimaryWindow) {
      void ensureSettingsLoaded()
        .then(() => refreshVault())
        .then((listing) => {
          if (listing !== null) setSidebarVisible(true)
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 初始化次级窗口失败', error)
        })
      return
    }
    const file = window.hypora.initialFile
    if (file) {
      openPath(file)
      void restoreLastFolder(true)
      return
    }
    // 页面刷新（开发调试或测试里用于重置界面）沿用旧行为，不恢复上次会话。
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (navigation?.type === 'reload') {
      void restoreLastFolder(false)
      return
    }
    void restoreSession()
  }, [ensureSettingsLoaded, isPrimaryWindow, openPath, refreshVault, restoreLastFolder, restoreSession])

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (sessionTimerRef.current !== null) {
        clearTimeout(sessionTimerRef.current)
        sessionTimerRef.current = null
      }
      void persistSessionNow()
      if (!anyDirty(stateRef.current)) return
      // 由主进程监听 will-prevent-unload 弹出原生确认框；这里只阻止卸载。
      event.preventDefault()
      event.returnValue = ''
    }
    const previous = window.onbeforeunload
    window.onbeforeunload = handleBeforeUnload
    return () => {
      if (window.onbeforeunload === handleBeforeUnload) window.onbeforeunload = previous
    }
  }, [persistSessionNow])

  // 已载入标签的恢复条目在标签打开期间不再横幅提示（条目本身仍在磁盘上，直到保存/关闭等显式清理）；
  // 正在恢复中的条目暂时隐藏，避免恢复尚未完成时被同一条目上的丢弃操作删除。
  const heldRecoveryIds = new Set<string>(restoringRecoveryIds)
  if (state.kind === 'tabs') {
    for (const tab of state.tabs) {
      if (tab.untitledRecoveryId !== null) heldRecoveryIds.add(tab.untitledRecoveryId)
      if (tab.fileRecoverySourceId !== null) heldRecoveryIds.add(tab.fileRecoverySourceId)
    }
  }
  const visibleRecoveries =
    heldRecoveryIds.size === 0
      ? recoveries
      : recoveries.filter((entry) => !heldRecoveryIds.has(entry.id))

  return {
    tabs: state.kind === 'tabs' ? state.tabs : [],
    activeTab,
    editorRef,
    openError,
    recentDocuments,
    theme,
    fontSize,
    recoveries: visibleRecoveries,
    restoreRecovery,
    discardRecovery,
    tableDialogOpen,
    closeTableDialog,
    confirmInsertTable,
    linkDialogOpen,
    closeLinkDialog,
    confirmLink,
    preferencesOpen,
    closePreferences,
    updatePreferences,
    aboutOpen,
    closeAbout,
    autoSaveEnabled,
    autoSaveDelayMs,
    editorContentWidth,
    lineHeight,
    codeFontFamily,
    exportDirectory,
    printTimeoutMs,
    backgroundTabLimit,
    sourceStatsMarkdown,
    sourceMode,
    focusMode,
    typewriterMode,
    sidebarVisible,
    sidebarWidth,
    sourceSession,
    toggleSourceMode,
    toggleSidebar,
    previewSidebarWidth,
    commitSidebarWidth,
    onSourceChange,
    vault,
    vaultExpandedByFolder,
    setVaultExpanded,
    headings,
    editorSession,
    notice,
    findRequest,
    navigationDialog,
    closeNavigationDialog,
    versionDialog,
    openVersionHistory,
    closeVersionDialog,
    restoreVersion,
    externalChange: activeTab?.externalChange ?? null,
    openPath,
    openLink,
    revealFile,
    vaultCreateNote,
    vaultRenameEntry,
    vaultDeleteEntry,
    vaultMoveEntry,
    openDialog,
    openInCurrentTab,
    createNew,
    activateTab,
    closeTab,
    moveTab,
    togglePinTab,
    closeOtherTabs,
    closeTabsToRight,
    nextTab,
    prevTab,
    save,
    saveAs,
    loadDiskVersion,
    keepLocalVersion,
    closeDocument,
    onEditorChange,
    markEdited,
  }
}
