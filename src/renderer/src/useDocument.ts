import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { ExportFormat, ExternalChange, MenuAction, RecoveryEntry, VaultListing } from '../../shared/ipc'
import { rewritePendingImageRefs } from '../../shared/images'
import {
  addRecentDocument,
  DEFAULT_SETTINGS,
  FONT_SIZE_DEFAULT,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  type Settings,
  type ThemeSetting,
} from '../../shared/settings'
import type { MarkdownEditorHandle } from './editor/MarkdownEditor'
import { extractHeadings, type Heading } from './outline/extractHeadings'
import {
  documentReducer,
  documentTitle,
  shouldConfirmClose,
  shouldSave,
  type DocumentState,
} from './state/documentStore'

export type EditorSession = { key: number; markdown: string }

export type UseDocument = {
  state: DocumentState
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
  sourceMode: boolean
  sidebarVisible: boolean
  sourceSession: EditorSession
  toggleSourceMode: () => void
  toggleSidebar: () => void
  onSourceChange: (markdown: string) => void
  vault: VaultListing | null
  headings: Heading[]
  editorSession: EditorSession
  notice: string | null
  externalChange: ExternalChange | null
  openPath: (filePath: string) => void
  openDialog: () => void
  createNew: () => void
  save: () => Promise<void>
  saveAs: () => Promise<void>
  loadDiskVersion: () => void
  keepLocalVersion: () => void
  closeDocument: () => void
  onEditorChange: () => void
  markEdited: () => void
}

type SaveOutcome = 'saved' | 'saved-dirty' | 'clean' | 'failed' | 'canceled' | 'busy' | 'stale'

const DISCARD_CONFIRM_MESSAGE = '当前文档有未保存的修改，确定要放弃吗？'
const EXTERNAL_RELOAD_NOTICE = '文件已在外部修改，已重新载入'
const NOTICE_DURATION_MS = 3000
const AUTOSAVE_DELAY_MS = 1000
const RECOVERY_INTERVAL_MS = 5000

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

export function useDocument(): UseDocument {
  const [state, dispatch] = useReducer(documentReducer, { kind: 'empty' })
  const [openError, setOpenError] = useState<string | null>(null)
  const [recentDocuments, setRecentDocuments] = useState<string[]>([])
  const [theme, setTheme] = useState<ThemeSetting>(DEFAULT_SETTINGS.theme)
  const [fontSize, setFontSize] = useState<number>(DEFAULT_SETTINGS.fontSize)
  const [vault, setVault] = useState<VaultListing | null>(null)
  const [headings, setHeadings] = useState<Heading[]>([])
  const [editorSession, setEditorSession] = useState<EditorSession>({ key: 0, markdown: '' })
  const [notice, setNotice] = useState<string | null>(null)
  const [externalChange, setExternalChange] = useState<ExternalChange | null>(null)
  const [recoveries, setRecoveries] = useState<RecoveryEntry[]>([])
  const [tableDialogOpen, setTableDialogOpen] = useState(false)
  const [sourceMode, setSourceMode] = useState(false)
  const [sidebarVisible, setSidebarVisible] = useState(DEFAULT_SETTINGS.sidebarVisible)
  const [sourceSession, setSourceSession] = useState<EditorSession>({ key: 0, markdown: '' })

  const editorRef = useRef<MarkdownEditorHandle | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const editorSessionRef = useRef(editorSession)
  editorSessionRef.current = editorSession
  const sourceModeRef = useRef(false)
  const sourceMarkdownRef = useRef('')
  const externalChangeRef = useRef<ExternalChange | null>(null)
  const recoveryUntitledIdRef = useRef<string | null>(null)

  const nextEditorKeyRef = useRef(1)
  const nextSourceKeyRef = useRef(1)
  const savedMarkdownRef = useRef('')
  const diskBaselineRef = useRef('')
  const docSessionRef = useRef(0)
  const openRequestRef = useRef(0)
  const initialOpenRef = useRef(false)
  const savingRef = useRef(false)
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autosaveFnRef = useRef<() => Promise<void>>(() => Promise.resolve())
  const savingWaitersRef = useRef<Array<() => void>>([])
  const settingsRef = useRef<Settings>({ ...DEFAULT_SETTINGS })
  const settingsLoadRef = useRef<Promise<void> | null>(null)

  const updateExternalChange = useCallback((change: ExternalChange | null): void => {
    externalChangeRef.current = change
    setExternalChange(change)
  }, [])

  const hasPendingExternalChange = useCallback((): boolean => {
    const change = externalChangeRef.current
    if (change === null) return false
    const current = stateRef.current
    return current.kind === 'doc' && current.filePath === change.filePath
  }, [])

  const readCurrentMarkdown = useCallback((): string | null => {
    if (sourceModeRef.current) return sourceMarkdownRef.current
    const editor = editorRef.current
    if (editor === null) return null
    return editor.getMarkdown()
  }, [])

  const clearRecoveryForState = useCallback((current: DocumentState): void => {
    if (current.kind !== 'doc') return
    if (current.filePath !== null) {
      void window.hypora
        .deleteRecovery({ kind: 'file', filePath: current.filePath })
        .catch((error: unknown) => console.error('[Hypora] 清理恢复副本失败', error))
      return
    }
    const untitledId = recoveryUntitledIdRef.current
    if (untitledId !== null) {
      recoveryUntitledIdRef.current = null
      void window.hypora
        .deleteRecovery({ kind: 'untitled', untitledId })
        .catch((error: unknown) => console.error('[Hypora] 清理恢复副本失败', error))
    }
  }, [])

  const writeRecoverySnapshot = useCallback((): void => {
    const current = stateRef.current
    if (current.kind !== 'doc' || !current.dirty) return
    const markdown = readCurrentMarkdown()
    if (markdown === null) return
    if (current.filePath !== null) {
      void window.hypora
        .writeRecovery({
          kind: 'file',
          filePath: current.filePath,
          title: baseNameOf(current.filePath),
          markdown,
          encoding: current.encoding,
          lineEnding: current.lineEnding,
        })
        .catch((error: unknown) => console.error('[Hypora] 写入恢复副本失败', error))
      return
    }
    if (recoveryUntitledIdRef.current === null) {
      recoveryUntitledIdRef.current = `untitled-${crypto.randomUUID()}`
    }
    void window.hypora
      .writeRecovery({
        kind: 'untitled',
        filePath: null,
        untitledId: recoveryUntitledIdRef.current,
        title: '未命名',
        markdown,
        encoding: current.encoding,
        lineEnding: current.lineEnding,
      })
      .catch((error: unknown) => console.error('[Hypora] 写入恢复副本失败', error))
  }, [readCurrentMarkdown])

  const mountContent = useCallback((markdown: string): void => {
    const key = nextEditorKeyRef.current
    nextEditorKeyRef.current += 1
    setEditorSession({ key, markdown })
    sourceMarkdownRef.current = markdown
    const sourceKey = nextSourceKeyRef.current
    nextSourceKeyRef.current += 1
    setSourceSession({ key: sourceKey, markdown })
    // 编辑器创建前（以及创建期间）大纲直接取自即将挂载的 Markdown，避免等待首次变更通知。
    setHeadings(extractHeadings(markdown))
  }, [])

  const showNotice = useCallback((message: string): void => {
    setNotice(message)
    if (noticeTimerRef.current !== null) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null
      setNotice(null)
    }, NOTICE_DURATION_MS)
  }, [])

  // 设置只从主进程加载一次；记录最近文件必须等它完成，避免用默认空列表覆盖已保存的记录。
  const ensureSettingsLoaded = useCallback((): Promise<void> => {
    if (settingsLoadRef.current === null) {
      settingsLoadRef.current = window.hypora
        .getSettings()
        .then((settings) => {
          settingsRef.current = settings
          setRecentDocuments(settings.recentDocuments)
          setTheme(settings.theme)
          setFontSize(settings.fontSize)
          setSidebarVisible(settings.sidebarVisible)
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 读取设置失败', error)
        })
    }
    return settingsLoadRef.current
  }, [])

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
          const next = addRecentDocument(settingsRef.current, filePath)
          settingsRef.current = next
          setRecentDocuments(next.recentDocuments)
          return window.hypora.updateSettings({ recentDocuments: next.recentDocuments })
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 保存最近文件列表失败', error)
        })
    },
    [ensureSettingsLoaded],
  )

  const clearAutosaveTimer = useCallback((): void => {
    if (autosaveTimerRef.current !== null) {
      clearTimeout(autosaveTimerRef.current)
      autosaveTimerRef.current = null
    }
  }, [])

  // 自动保存只作用于已落盘（有 filePath）的文档，未命名文档仍需走保存对话框。
  // 每次编辑都会重置 1 秒定时器；窗口关闭时 beforeunload 无法可靠地等待异步保存完成，
  // 因此关闭窗口仍走下方 beforeunload 的确认对话框，不保证关闭前的最后一次修改被自动保存。
  const scheduleAutosave = useCallback((): void => {
    clearAutosaveTimer()
    const current = stateRef.current
    if (!settingsRef.current.autoSave) return
    if (current.kind !== 'doc' || current.filePath === null) return
    // 有待处理的外部修改/删除时暂停自动保存，让用户先决定载入磁盘版本还是保留本地版本。
    if (hasPendingExternalChange()) return
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null
      void autosaveFnRef.current()
    }, AUTOSAVE_DELAY_MS)
  }, [clearAutosaveTimer, hasPendingExternalChange])

  const performSave = useCallback(
    async (forcePicker: boolean, source: 'user' | 'auto' = 'user'): Promise<SaveOutcome> => {
      const current = stateRef.current
      if (current.kind !== 'doc') return 'clean'
      if (!forcePicker && !shouldSave(current)) return 'clean'
      if (savingRef.current) return 'busy'
      if (!sourceModeRef.current && editorRef.current === null) {
        dispatch({ type: 'saveFailed', message: '编辑器尚未就绪' })
        return 'failed'
      }
      const session = docSessionRef.current
      savingRef.current = true
      let saved = false
      let newerEdits = false
      try {
        let filePath = current.filePath
        let encoding = current.encoding
        let lineEnding = current.lineEnding
        if (filePath === null || forcePicker) {
          const defaultName = filePath === null ? '未命名' : baseNameOf(filePath)
          const directory = filePath === null ? undefined : directoryOf(filePath)
          const picked = await window.hypora.pickSavePath(defaultName, directory)
          if (docSessionRef.current !== session) return 'stale'
          if (picked.canceled) return 'canceled'
          filePath = picked.filePath
          if (current.filePath === null) {
            encoding = 'utf8'
            lineEnding = 'lf'
          }
        }
        const markdown = readCurrentMarkdown()
        if (markdown === null) {
          dispatch({ type: 'saveFailed', message: '编辑器尚未就绪' })
          return 'failed'
        }
        const result = await window.hypora.writeDocument(filePath, markdown, { encoding, lineEnding })
        if (docSessionRef.current !== session) return 'stale'
        if (!result.ok) {
          dispatch({ type: 'saveFailed', message: result.message })
          return 'failed'
        }
        saved = true
        // 以主进程实际写入的内容为准：主进程可能改写了部分待处理图片引用，也可能因文件不存在而保留原引用。
        const finalMarkdown = result.content
        savedMarkdownRef.current = finalMarkdown
        diskBaselineRef.current = finalMarkdown
        if (finalMarkdown !== markdown) {
          const originalPending = rewritePendingImageRefs(markdown).files
          const remainingPending = new Set(rewritePendingImageRefs(finalMarkdown).files)
          const rewrittenFiles = originalPending.filter((fileName) => !remainingPending.has(fileName))
          if (rewrittenFiles.length > 0) {
            // 只改写主进程实际改写的引用，避免编辑器与磁盘内容不一致。
            editorRef.current?.rewritePendingImageRefs(new Set(rewrittenFiles))
          }
          if (sourceModeRef.current && sourceMarkdownRef.current === markdown) {
            sourceMarkdownRef.current = finalMarkdown
            const sourceKey = nextSourceKeyRef.current
            nextSourceKeyRef.current += 1
            setSourceSession({ key: sourceKey, markdown: finalMarkdown })
          }
        }
        // 自动保存在写入期间若收到外部修改，不要把用户还没处理的提示横幅关掉；手动保存仍正常清除提示。
        if (source === 'user' || !hasPendingExternalChange()) updateExternalChange(null)
        setNotice(null)
        dispatch({ type: 'saveSucceeded', filePath, encoding, lineEnding })
        recordRecentDocument(filePath)
        const clearedUntitledId = current.filePath === null ? recoveryUntitledIdRef.current : null
        if (clearedUntitledId !== null) recoveryUntitledIdRef.current = null
        void window.hypora
          .deleteRecovery({ kind: 'file', filePath })
          .catch((error: unknown) => console.error('[Hypora] 清理恢复副本失败', error))
        if (clearedUntitledId !== null) {
          void window.hypora
            .deleteRecovery({ kind: 'untitled', untitledId: clearedUntitledId })
            .catch((error: unknown) => console.error('[Hypora] 清理恢复副本失败', error))
        }
        setRecoveries((list) =>
          list.filter(
            (item) =>
              !(
                item.kind === 'file' &&
                item.filePath !== null &&
                item.filePath.toLowerCase() === filePath.toLowerCase()
              ) && item.id !== clearedUntitledId,
          ),
        )
        if ((readCurrentMarkdown() ?? '') !== finalMarkdown) {
          // 写入期间内容又变了，文件里不是最新内容，仍保持未保存标记。
          newerEdits = true
          dispatch({ type: 'edited' })
        }
        return newerEdits ? 'saved-dirty' : 'saved'
      } catch (error) {
        if (docSessionRef.current !== session) return 'stale'
        dispatch({ type: 'saveFailed', message: errorMessage(error) })
        return 'failed'
      } finally {
        savingRef.current = false
        if (saved && newerEdits) {
          // 保存进行中再次变脏时，保存结束后再排一次自动保存。
          scheduleAutosave()
        } else if (saved) {
          clearAutosaveTimer()
        }
        const waiters = savingWaitersRef.current.splice(0)
        for (const resolve of waiters) resolve()
      }
    },
    [clearAutosaveTimer, hasPendingExternalChange, readCurrentMarkdown, recordRecentDocument, scheduleAutosave, updateExternalChange],
  )

  const autosave = useCallback((): Promise<void> => {
    const current = stateRef.current
    if (!settingsRef.current.autoSave) return Promise.resolve()
    // 未命名文档不能自动保存：没有文件路径，需要用户选择保存位置。
    if (current.kind !== 'doc' || current.filePath === null || !current.dirty) return Promise.resolve()
    if (hasPendingExternalChange()) return Promise.resolve()
    if (savingRef.current) return Promise.resolve()
    return performSave(false, 'auto').then(() => undefined)
  }, [hasPendingExternalChange, performSave])
  autosaveFnRef.current = autosave

  const save = useCallback((): Promise<void> => performSave(false).then(() => undefined), [performSave])
  const saveAs = useCallback((): Promise<void> => performSave(true).then(() => undefined), [performSave])

  // MarkdownEditor 的 onChange 有防抖；输入时同步标记未保存并重置自动保存定时器，保证紧接着的 Ctrl+S 能保存刚输入的内容。
  const markEdited = useCallback((): void => {
    const current = stateRef.current
    if (current.kind !== 'doc') return
    if (!current.dirty) dispatch({ type: 'edited' })
    scheduleAutosave()
  }, [scheduleAutosave])

  // 防抖后的变更通知：保存成功后迟到的通知不应把刚保存的文档重新标记为未保存。
  const onEditorChange = useCallback((): void => {
    const current = stateRef.current
    if (current.kind !== 'doc') return
    const markdown = editorRef.current?.getMarkdown() ?? ''
    setHeadings(extractHeadings(markdown))
    if (markdown === savedMarkdownRef.current) return
    if (!current.dirty) dispatch({ type: 'edited' })
    scheduleAutosave()
  }, [scheduleAutosave])

  const onSourceChange = useCallback(
    (markdown: string): void => {
      sourceMarkdownRef.current = markdown
      const current = stateRef.current
      if (current.kind !== 'doc') return
      setHeadings(extractHeadings(markdown))
      if (markdown === savedMarkdownRef.current) return
      if (!current.dirty) dispatch({ type: 'edited' })
      scheduleAutosave()
    },
    [scheduleAutosave],
  )

  const toggleSourceMode = useCallback((): void => {
    if (stateRef.current.kind !== 'doc') return
    if (sourceModeRef.current) {
      const markdown = sourceMarkdownRef.current
      sourceModeRef.current = false
      setSourceMode(false)
      mountContent(markdown)
      return
    }
    const markdown = editorRef.current !== null ? editorRef.current.getMarkdown() : editorSessionRef.current.markdown
    sourceMarkdownRef.current = markdown
    const sourceKey = nextSourceKeyRef.current
    nextSourceKeyRef.current += 1
    setSourceSession({ key: sourceKey, markdown })
    sourceModeRef.current = true
    setSourceMode(true)
    setHeadings(extractHeadings(markdown))
    setTableDialogOpen(false)
  }, [mountContent])

  const toggleSidebar = useCallback((): void => {
    void ensureSettingsLoaded()
      .then(() => {
        const visible = !settingsRef.current.sidebarVisible
        settingsRef.current = { ...settingsRef.current, sidebarVisible: visible }
        setSidebarVisible(visible)
        return window.hypora.updateSettings({ sidebarVisible: visible })
      })
      .then((settings) => {
        settingsRef.current = settings
        setSidebarVisible(settings.sidebarVisible)
      })
      .catch((error: unknown) => {
        console.error('[Hypora] 更新侧边栏设置失败', error)
      })
  }, [ensureSettingsLoaded])

  const prepareToLeaveDocument = useCallback((): Promise<boolean> => {
    const first = stateRef.current
    if (first.kind !== 'doc' || !shouldConfirmClose(first)) return Promise.resolve(true)
    return (async () => {
      while (true) {
        const current = stateRef.current
        if (current.kind !== 'doc' || !shouldConfirmClose(current)) return true
        if (!settingsRef.current.autoSave || current.filePath === null || hasPendingExternalChange()) {
          // 自动保存关闭、未命名文档或待处理外部修改：沿用“有未保存修改先询问”的对话框，不冲刷覆盖外部内容。
          clearAutosaveTimer()
          return window.confirm(DISCARD_CONFIRM_MESSAGE)
        }
        // 自动保存开启且文档已落盘：切换/关闭前立即冲刷待保存内容，保存失败则留在当前文档。
        clearAutosaveTimer()
        if (savingRef.current) {
          await new Promise<void>((resolve) => {
            savingWaitersRef.current.push(resolve)
          })
          // 等待中的保存若已写入最新内容，直接继续切换；否则再冲刷一次最新内容。
          if (stateRef.current.kind === 'doc' && stateRef.current.filePath !== null) {
            if ((readCurrentMarkdown() ?? '') === savedMarkdownRef.current) return true
          }
          continue
        }
        const outcome = await performSave(false, 'auto')
        if (outcome === 'saved-dirty') continue
        return outcome === 'saved' || outcome === 'clean'
      }
    })()
  }, [clearAutosaveTimer, hasPendingExternalChange, performSave, readCurrentMarkdown])

  const openPath = useCallback(
    (filePath: string): void => {
      // 切换文档前先确认或冲刷，避免静默丢失未保存的修改；取消/失败时不读取新文件、当前文档保持不变。
      void (async () => {
        if (!(await prepareToLeaveDocument())) return
        clearRecoveryForState(stateRef.current)
        recoveryUntitledIdRef.current = null
        const requestId = ++openRequestRef.current
        try {
          const result = await window.hypora.readDocument(filePath)
          if (requestId !== openRequestRef.current) return
          if (!result.ok) {
            setOpenError(openErrorMessage(result.code, result.message))
            return
          }
          clearAutosaveTimer()
          docSessionRef.current += 1
          savedMarkdownRef.current = result.content
          diskBaselineRef.current = result.content
          setOpenError(null)
          setNotice(null)
          updateExternalChange(null)
          mountContent(result.content)
          dispatch({
            type: 'loaded',
            filePath,
            encoding: result.encoding,
            lineEnding: result.lineEnding,
          })
          recordRecentDocument(filePath)
        } catch (error) {
          if (requestId !== openRequestRef.current) return
          setOpenError(`无法打开文件：${errorMessage(error)}`)
        }
      })()
    },
    [clearAutosaveTimer, clearRecoveryForState, mountContent, prepareToLeaveDocument, recordRecentDocument, updateExternalChange],
  )

  const createNew = useCallback((): void => {
    // 当前文档有未保存修改时先确认（自动保存关闭）或立即保存（开启且已落盘）；取消/失败时内容、标题和状态都保持不变。
    void (async () => {
      if (!(await prepareToLeaveDocument())) return
      clearRecoveryForState(stateRef.current)
      recoveryUntitledIdRef.current = null
      try {
        await window.hypora.clearCurrentDocument()
      } catch (error) {
        console.error('[Hypora] 重置图片保存位置失败', error)
      }
      clearAutosaveTimer()
      openRequestRef.current += 1
      docSessionRef.current += 1
      savedMarkdownRef.current = ''
      diskBaselineRef.current = ''
      setOpenError(null)
      setNotice(null)
      updateExternalChange(null)
      mountContent('')
      dispatch({ type: 'create' })
    })()
  }, [clearAutosaveTimer, clearRecoveryForState, mountContent, prepareToLeaveDocument, updateExternalChange])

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
          settingsRef.current = { ...settingsRef.current, lastFolder: null }
          await window.hypora.updateSettings({ lastFolder: null })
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
    [ensureSettingsLoaded, openPath, refreshVault],
  )

  const applyDiskVersion = useCallback(
    (change: Extract<ExternalChange, { kind: 'content' }>): void => {
      clearAutosaveTimer()
      void window.hypora
        .deleteRecovery({ kind: 'file', filePath: change.filePath })
        .catch((error: unknown) => console.error('[Hypora] 清理恢复副本失败', error))
      setRecoveries((list) =>
        list.filter(
          (item) =>
            !(
              item.kind === 'file' &&
              item.filePath !== null &&
              item.filePath.toLowerCase() === change.filePath.toLowerCase()
            ),
        ),
      )
      docSessionRef.current += 1
      savedMarkdownRef.current = change.content
      diskBaselineRef.current = change.content
      setOpenError(null)
      updateExternalChange(null)
      mountContent(change.content)
      dispatch({
        type: 'loaded',
        filePath: change.filePath,
        encoding: change.encoding,
        lineEnding: change.lineEnding,
      })
    },
    [clearAutosaveTimer, mountContent, updateExternalChange],
  )

  const loadDiskVersion = useCallback((): void => {
    const change = externalChange
    if (change === null || change.kind !== 'content') return
    const current = stateRef.current
    if (current.kind !== 'doc' || current.filePath !== change.filePath) return
    applyDiskVersion(change)
  }, [applyDiskVersion, externalChange])

  const keepLocalVersion = useCallback((): void => {
    const change = externalChange
    if (change === null || change.kind !== 'content') return
    const current = stateRef.current
    if (current.kind !== 'doc' || current.filePath !== change.filePath) return
    // 记住这份外部内容作为基线：同样的内容不再提示，之后的变化仍会提示。
    diskBaselineRef.current = change.content
    updateExternalChange(null)
  }, [externalChange, updateExternalChange])

  const closeDocument = useCallback((): void => {
    void (async () => {
      const current = stateRef.current
      if (current.kind !== 'doc') return
      if (!(await prepareToLeaveDocument())) return
      clearRecoveryForState(stateRef.current)
      recoveryUntitledIdRef.current = null
      try {
        await window.hypora.clearCurrentDocument()
      } catch (error) {
        console.error('[Hypora] 重置图片保存位置失败', error)
      }
      clearAutosaveTimer()
      openRequestRef.current += 1
      docSessionRef.current += 1
      savedMarkdownRef.current = ''
      diskBaselineRef.current = ''
      setOpenError(null)
      setNotice(null)
      updateExternalChange(null)
      setHeadings([])
      dispatch({ type: 'closed' })
    })()
  }, [clearAutosaveTimer, clearRecoveryForState, prepareToLeaveDocument, updateExternalChange])

  const discardRecovery = useCallback(async (entry: RecoveryEntry): Promise<void> => {
    await window.hypora.discardRecovery(entry.id).catch((error: unknown) => {
      console.error('[Hypora] 丢弃恢复副本失败', error)
    })
    setRecoveries((list) => list.filter((item) => item.id !== entry.id))
  }, [])

  const restoreRecovery = useCallback(
    async (entry: RecoveryEntry): Promise<void> => {
      if (!(await prepareToLeaveDocument())) return
      clearRecoveryForState(stateRef.current)
      recoveryUntitledIdRef.current = null
      const content = await window.hypora.readRecovery(entry.id).catch((error: unknown) => {
        console.error('[Hypora] 读取恢复副本失败', error)
        return null
      })
      if (content === null) {
        setRecoveries((list) => list.filter((item) => item.id !== entry.id))
        return
      }
      clearAutosaveTimer()
      openRequestRef.current += 1
      docSessionRef.current += 1
      setOpenError(null)
      setNotice(null)
      updateExternalChange(null)
      try {
        await window.hypora.clearCurrentDocument()
      } catch (error) {
        console.error('[Hypora] 重置图片保存位置失败', error)
      }
      if (entry.kind === 'file' && entry.filePath !== null) {
        let diskContent: string | null = null
        let encoding = entry.encoding
        let lineEnding = entry.lineEnding
        try {
          const disk = await window.hypora.readDocument(entry.filePath)
          if (disk.ok) {
            diskContent = disk.content
            encoding = disk.encoding
            lineEnding = disk.lineEnding
          }
        } catch (error) {
          console.error('[Hypora] 读取磁盘文件失败', error)
        }
        savedMarkdownRef.current = diskContent ?? ''
        diskBaselineRef.current = diskContent ?? ''
        mountContent(content.markdown)
        dispatch({ type: 'recovered', filePath: entry.filePath, encoding, lineEnding })
        recordRecentDocument(entry.filePath)
      } else {
        recoveryUntitledIdRef.current = entry.id
        savedMarkdownRef.current = ''
        diskBaselineRef.current = ''
        mountContent(content.markdown)
        dispatch({ type: 'recovered', filePath: null, encoding: entry.encoding, lineEnding: entry.lineEnding })
      }
      setRecoveries((list) => list.filter((item) => item.id !== entry.id))
    },
    [clearAutosaveTimer, clearRecoveryForState, mountContent, prepareToLeaveDocument, recordRecentDocument, updateExternalChange],
  )

  const toggleAutoSave = useCallback((): void => {
    void ensureSettingsLoaded()
      .then(() => {
        const enabled = !settingsRef.current.autoSave
        settingsRef.current = { ...settingsRef.current, autoSave: enabled }
        if (enabled) scheduleAutosave()
        else clearAutosaveTimer()
        return window.hypora.updateSettings({ autoSave: enabled })
      })
      .then((settings) => {
        settingsRef.current = settings
        if (!settings.autoSave) clearAutosaveTimer()
      })
      .catch((error: unknown) => {
        console.error('[Hypora] 更新自动保存设置失败', error)
      })
  }, [clearAutosaveTimer, ensureSettingsLoaded, scheduleAutosave])

  const changeTheme = useCallback((nextTheme: ThemeSetting): void => {
    settingsRef.current = { ...settingsRef.current, theme: nextTheme }
    setTheme(nextTheme)
    window.hypora
      .updateSettings({ theme: nextTheme })
      .then((settings) => {
        settingsRef.current = settings
        setTheme(settings.theme)
      })
      .catch((error: unknown) => {
        console.error('[Hypora] 更新主题设置失败', error)
      })
  }, [])

  const changeFontSize = useCallback(
    (direction: 'increase' | 'decrease' | 'reset'): void => {
      void ensureSettingsLoaded()
        .then(() => {
          const current = settingsRef.current.fontSize
          const next =
            direction === 'reset'
              ? FONT_SIZE_DEFAULT
              : direction === 'increase'
                ? Math.min(FONT_SIZE_MAX, current + 1)
                : Math.max(FONT_SIZE_MIN, current - 1)
          settingsRef.current = { ...settingsRef.current, fontSize: next }
          setFontSize(next)
          return window.hypora.updateSettings({ fontSize: next })
        })
        .then((settings) => {
          settingsRef.current = settings
          setFontSize(settings.fontSize)
        })
        .catch((error: unknown) => {
          console.error('[Hypora] 更新字号设置失败', error)
        })
    },
    [ensureSettingsLoaded],
  )

  const exportDocument = useCallback(
    async (format: ExportFormat): Promise<void> => {
      const current = stateRef.current
      if (current.kind !== 'doc') return
      const markdown = readCurrentMarkdown() ?? ''
      const filePath = current.filePath
      const name = filePath ? (filePath.split(/[\\/]/).pop() ?? '') : ''
      const title = filePath ? name.replace(/\.md$/i, '') : '未命名'
      const defaultName = `${title}.${format}`
      const directory =
        filePath && /[\\/]/.test(filePath) ? filePath.replace(/[\\/][^\\/]*$/, '') : undefined
      try {
        const { buildExportDocument } = await import('./export/buildExportDocument')
        const html = await buildExportDocument({
          markdown,
          title,
          documentPath: filePath,
          pendingAssetsDir: window.hypora.pendingAssetsDir,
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

  const closeTableDialog = useCallback((): void => {
    setTableDialogOpen(false)
  }, [])

  const confirmInsertTable = useCallback((row: number, col: number): void => {
    setTableDialogOpen(false)
    editorRef.current?.insertTable(row, col)
  }, [])

  const runMenuAction = useCallback(
    (action: MenuAction): void => {
      if (action === 'new') createNew()
      else if (action === 'open') openDialog()
      else if (action === 'openFolder') openFolder()
      else if (action === 'save') void save()
      else if (action === 'toggleAutoSave') toggleAutoSave()
      else if (action === 'insertTable') {
        if (stateRef.current.kind === 'doc' && !sourceModeRef.current) setTableDialogOpen(true)
      } else if (action === 'themeLight') changeTheme('light')
      else if (action === 'themeDark') changeTheme('dark')
      else if (action === 'themeSystem') changeTheme('system')
      else if (action === 'fontSizeIncrease') changeFontSize('increase')
      else if (action === 'fontSizeDecrease') changeFontSize('decrease')
      else if (action === 'fontSizeReset') changeFontSize('reset')
      else if (action === 'toggleSourceMode') toggleSourceMode()
      else if (action === 'toggleSidebar') toggleSidebar()
      else if (action === 'exportHtml') void exportDocument('html')
      else if (action === 'exportPdf') void exportDocument('pdf')
    },
    [
      changeFontSize,
      changeTheme,
      createNew,
      exportDocument,
      openDialog,
      openFolder,
      save,
      toggleAutoSave,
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
    const title = documentTitle(state)
    if (document.title !== title) document.title = title
  }, [state])

  useEffect(() => {
    return window.hypora.onMenu(runMenuAction)
  }, [runMenuAction])

  useEffect(() => {
    return window.hypora.onVaultChanged(() => {
      void refreshVault()
    })
  }, [refreshVault])

  useEffect(() => {
    return window.hypora.onExternalChanged((change) => {
      const current = stateRef.current
      if (current.kind !== 'doc' || current.filePath === null || current.filePath !== change.filePath) return
      if (change.kind === 'deleted') {
        clearAutosaveTimer()
        updateExternalChange({ kind: 'deleted', filePath: change.filePath })
        return
      }
      if (change.content === savedMarkdownRef.current || change.content === diskBaselineRef.current) return
      if (!current.dirty) {
        applyDiskVersion(change)
        showNotice(EXTERNAL_RELOAD_NOTICE)
        return
      }
      clearAutosaveTimer()
      const previous = externalChangeRef.current
      if (previous !== null && previous.kind === 'content' && previous.content === change.content) return
      updateExternalChange(change)
    })
  }, [applyDiskVersion, clearAutosaveTimer, showNotice, updateExternalChange])

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) clearTimeout(noticeTimerRef.current)
      if (autosaveTimerRef.current !== null) clearTimeout(autosaveTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (initialOpenRef.current) return
    initialOpenRef.current = true
    const file = window.hypora.initialFile
    if (file) openPath(file)
    void restoreLastFolder(file !== null)
  }, [openPath, restoreLastFolder])

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (!shouldConfirmClose(stateRef.current)) return
      // 由主进程监听 will-prevent-unload 弹出原生确认框；这里只阻止卸载。
      event.preventDefault()
      event.returnValue = ''
    }
    const previous = window.onbeforeunload
    window.onbeforeunload = handleBeforeUnload
    return () => {
      if (window.onbeforeunload === handleBeforeUnload) window.onbeforeunload = previous
    }
  }, [])

  return {
    state,
    editorRef,
    openError,
    recentDocuments,
    theme,
    fontSize,
    recoveries,
    restoreRecovery,
    discardRecovery,
    tableDialogOpen,
    closeTableDialog,
    confirmInsertTable,
    sourceMode,
    sidebarVisible,
    sourceSession,
    toggleSourceMode,
    toggleSidebar,
    onSourceChange,
    vault,
    headings,
    editorSession,
    notice,
    externalChange,
    openPath,
    openDialog,
    createNew,
    save,
    saveAs,
    loadDiskVersion,
    keepLocalVersion,
    closeDocument,
    onEditorChange,
    markEdited,
  }
}
