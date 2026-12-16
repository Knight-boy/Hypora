import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { ExternalChange, MenuAction, VaultListing } from '../../shared/ipc'
import { addRecentDocument, type Settings } from '../../shared/settings'
import type { MarkdownEditorHandle } from './editor/MarkdownEditor'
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
  vault: VaultListing | null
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

const DISCARD_CONFIRM_MESSAGE = '当前文档有未保存的修改，确定要放弃吗？'
const EXTERNAL_RELOAD_NOTICE = '文件已在外部修改，已重新载入'
const NOTICE_DURATION_MS = 3000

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
  const [vault, setVault] = useState<VaultListing | null>(null)
  const [editorSession, setEditorSession] = useState<EditorSession>({ key: 0, markdown: '' })
  const [notice, setNotice] = useState<string | null>(null)
  const [externalChange, setExternalChange] = useState<ExternalChange | null>(null)

  const editorRef = useRef<MarkdownEditorHandle | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state

  const nextEditorKeyRef = useRef(1)
  const savedMarkdownRef = useRef('')
  const diskBaselineRef = useRef('')
  const docSessionRef = useRef(0)
  const openRequestRef = useRef(0)
  const initialOpenRef = useRef(false)
  const savingRef = useRef(false)
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const settingsRef = useRef<Settings>({ recentDocuments: [], lastFolder: null, lastFileByFolder: {}, autoSave: true })
  const settingsLoadRef = useRef<Promise<void> | null>(null)

  const mountContent = useCallback((markdown: string): void => {
    const key = nextEditorKeyRef.current
    nextEditorKeyRef.current += 1
    setEditorSession({ key, markdown })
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

  const openPath = useCallback(
    (filePath: string): void => {
      // 切换文档前先确认，避免静默丢失未保存的修改；取消时不读取新文件、当前文档保持不变。
      if (shouldConfirmClose(stateRef.current) && !window.confirm(DISCARD_CONFIRM_MESSAGE)) return
      const requestId = ++openRequestRef.current
      void window.hypora
        .readDocument(filePath)
        .then((result) => {
          if (requestId !== openRequestRef.current) return
          if (!result.ok) {
            setOpenError(openErrorMessage(result.code, result.message))
            return
          }
          docSessionRef.current += 1
          savedMarkdownRef.current = result.content
          diskBaselineRef.current = result.content
          setOpenError(null)
          setNotice(null)
          setExternalChange(null)
          mountContent(result.content)
          dispatch({
            type: 'loaded',
            filePath,
            encoding: result.encoding,
            lineEnding: result.lineEnding,
          })
          recordRecentDocument(filePath)
        })
        .catch((error: unknown) => {
          if (requestId !== openRequestRef.current) return
          setOpenError(`无法打开文件：${errorMessage(error)}`)
        })
    },
    [mountContent, recordRecentDocument],
  )

  const createNew = useCallback((): void => {
    // 当前文档有未保存修改时先确认；取消时当前文档、内容、标题和状态都保持不变。
    if (shouldConfirmClose(stateRef.current) && !window.confirm(DISCARD_CONFIRM_MESSAGE)) return
    openRequestRef.current += 1
    docSessionRef.current += 1
    savedMarkdownRef.current = ''
    diskBaselineRef.current = ''
    setOpenError(null)
    setNotice(null)
    setExternalChange(null)
    mountContent('')
    dispatch({ type: 'create' })
  }, [mountContent])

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

  // MarkdownEditor 的 onChange 有防抖；输入时同步标记未保存，保证紧接着的 Ctrl+S 能保存刚输入的内容。
  const markEdited = useCallback((): void => {
    const current = stateRef.current
    if (current.kind !== 'doc' || current.dirty) return
    dispatch({ type: 'edited' })
  }, [])

  // 防抖后的变更通知：保存成功后迟到的通知不应把刚保存的文档重新标记为未保存。
  const onEditorChange = useCallback((): void => {
    const current = stateRef.current
    if (current.kind !== 'doc' || current.dirty) return
    const markdown = editorRef.current?.getMarkdown() ?? ''
    if (markdown === savedMarkdownRef.current) return
    dispatch({ type: 'edited' })
  }, [])

  const performSave = useCallback(
    async (forcePicker: boolean): Promise<void> => {
      const current = stateRef.current
      if (current.kind !== 'doc') return
      if (!forcePicker && !shouldSave(current)) return
      if (savingRef.current) return
      if (editorRef.current === null) {
        dispatch({ type: 'saveFailed', message: '编辑器尚未就绪' })
        return
      }
      const session = docSessionRef.current
      savingRef.current = true
      try {
        let filePath = current.filePath
        let encoding = current.encoding
        let lineEnding = current.lineEnding
        if (filePath === null || forcePicker) {
          const defaultName = filePath === null ? '未命名' : baseNameOf(filePath)
          const directory = filePath === null ? undefined : directoryOf(filePath)
          const picked = await window.hypora.pickSavePath(defaultName, directory)
          if (docSessionRef.current !== session) return
          if (picked.canceled) return
          filePath = picked.filePath
          if (current.filePath === null) {
            encoding = 'utf8'
            lineEnding = 'lf'
          }
        }
        const markdown = editorRef.current?.getMarkdown() ?? ''
        const result = await window.hypora.writeDocument(filePath, markdown, { encoding, lineEnding })
        if (docSessionRef.current !== session) return
        if (!result.ok) {
          dispatch({ type: 'saveFailed', message: result.message })
          return
        }
        savedMarkdownRef.current = markdown
        diskBaselineRef.current = markdown
        setExternalChange(null)
        setNotice(null)
        dispatch({ type: 'saveSucceeded', filePath, encoding, lineEnding })
        recordRecentDocument(filePath)
        if ((editorRef.current?.getMarkdown() ?? '') !== markdown) {
          // 写入期间内容又变了，文件里不是最新内容，仍保持未保存标记。
          dispatch({ type: 'edited' })
        }
      } catch (error) {
        if (docSessionRef.current !== session) return
        dispatch({ type: 'saveFailed', message: errorMessage(error) })
      } finally {
        savingRef.current = false
      }
    },
    [recordRecentDocument],
  )

  const save = useCallback((): Promise<void> => performSave(false), [performSave])
  const saveAs = useCallback((): Promise<void> => performSave(true), [performSave])

  const applyDiskVersion = useCallback(
    (change: Extract<ExternalChange, { kind: 'content' }>): void => {
      docSessionRef.current += 1
      savedMarkdownRef.current = change.content
      diskBaselineRef.current = change.content
      setOpenError(null)
      setExternalChange(null)
      mountContent(change.content)
      dispatch({
        type: 'loaded',
        filePath: change.filePath,
        encoding: change.encoding,
        lineEnding: change.lineEnding,
      })
    },
    [mountContent],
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
    setExternalChange(null)
  }, [externalChange])

  const closeDocument = useCallback((): void => {
    const current = stateRef.current
    if (current.kind !== 'doc') return
    if (shouldConfirmClose(current) && !window.confirm(DISCARD_CONFIRM_MESSAGE)) return
    openRequestRef.current += 1
    docSessionRef.current += 1
    savedMarkdownRef.current = ''
    diskBaselineRef.current = ''
    setOpenError(null)
    setNotice(null)
    setExternalChange(null)
    dispatch({ type: 'closed' })
  }, [])

  const runMenuAction = useCallback(
    (action: MenuAction): void => {
      if (action === 'new') createNew()
      else if (action === 'open') openDialog()
      else if (action === 'openFolder') openFolder()
      else if (action === 'save') void save()
      else editorRef.current?.insertTable()
    },
    [createNew, openDialog, openFolder, save],
  )

  useEffect(() => {
    void ensureSettingsLoaded()
  }, [ensureSettingsLoaded])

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
        setExternalChange({ kind: 'deleted', filePath: change.filePath })
        return
      }
      if (change.content === savedMarkdownRef.current || change.content === diskBaselineRef.current) return
      if (!current.dirty) {
        applyDiskVersion(change)
        showNotice(EXTERNAL_RELOAD_NOTICE)
        return
      }
      setExternalChange((previous) => {
        if (previous !== null && previous.kind === 'content' && previous.content === change.content) return previous
        return change
      })
    })
  }, [applyDiskVersion, showNotice])

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) clearTimeout(noticeTimerRef.current)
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
    vault,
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
