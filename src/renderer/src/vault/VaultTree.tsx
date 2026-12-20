import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from 'react'
import type { VaultEntry } from '../../../shared/ipc'
import { ancestorDirsOf, foldDirKey } from '../../../shared/vaultExpansion'
import { normalizeNoteName, validateEntryName } from '../../../shared/vaultOperations'
import { useMenuPosition } from '../menu/useMenuPosition'
import { flattenVisibleEntries, filterVaultTree, navigateVault } from './vaultNavigation'
import './vault.css'

export type VaultTreeProps = {
  tree: VaultEntry[]
  folderPath: string
  currentPath: string | null
  expandedDirs: string[]
  onExpandedChange: (dirs: string[]) => void
  onOpen: (filePath: string) => void
  onOpenInCurrent: (filePath: string) => void
  onReveal: (filePath: string) => void
  onCreateNote: (dirPath: string, name: string) => Promise<string | null>
  onRenameEntry: (entryPath: string, name: string, isDirectory: boolean) => Promise<string | null>
  onDeleteEntry: (entryPath: string, isDirectory: boolean) => Promise<string | null>
  onMoveEntry: (entryPath: string, targetDir: string, isDirectory: boolean) => Promise<string | null>
}

const VAULT_DRAG_TYPE = 'application/x-hypora-vault-path'
const VAULT_DRAG_DIR_TYPE = 'application/x-hypora-vault-dir'

function readDragPayload(dataTransfer: DataTransfer): { path: string; isDirectory: boolean } | null {
  const entryPath = dataTransfer.getData(VAULT_DRAG_TYPE)
  if (entryPath.length === 0) return null
  return { path: entryPath, isDirectory: dataTransfer.getData(VAULT_DRAG_DIR_TYPE) === '1' }
}

type EditingState =
  | { mode: 'create'; dirPath: string }
  | { mode: 'rename'; targetPath: string; isDirectory: boolean; initial: string }

type EditController = {
  editing: EditingState | null
  busy: boolean
  error: string | null
  submit: (value: string) => void
  cancel: () => void
}

type VaultNodeProps = {
  entry: VaultEntry
  depth: number
  folderPath: string
  expanded: ReadonlySet<string>
  onToggle: (dirPath: string) => void
  foldKey: (key: string) => string
  currentPath: string | null
  onOpen: (filePath: string) => void
  onContextMenu: (entry: VaultEntry, event: ReactMouseEvent<HTMLButtonElement>) => void
  onMoveEntry: (entryPath: string, targetDir: string, isDirectory: boolean) => void
  focusedPath: string | null
  onFocusEntry: (entryPath: string) => void
  forceExpanded: boolean
  edit: EditController
}

function relativeDirOf(dirPath: string, folderPath: string): string {
  const normalizedDir = dirPath.replace(/\\/g, '/').replace(/\/+/g, '/')
  let root = folderPath.replace(/\\/g, '/').replace(/\/+/g, '/')
  if (root.length > 1) root = root.replace(/\/+$/, '')
  const prefix = root.endsWith('/') ? root : `${root}/`
  if (normalizedDir.toLowerCase().startsWith(prefix.toLowerCase())) {
    return normalizedDir.slice(prefix.length)
  }
  return normalizedDir
}

// 子级 ul 与 treeitem 是兄弟节点；用 aria-owns 让辅助技术把它们关联起来。
function groupDomId(entryPath: string): string {
  return `vault-group-${encodeURIComponent(entryPath)}`
}

function InlineEdit({
  initial,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  initial: string
  busy: boolean
  error: string | null
  onSubmit: (value: string) => void
  onCancel: () => void
}): React.JSX.Element {
  const [value, setValue] = useState(initial)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const input = inputRef.current
    if (input === null) return
    input.focus()
    input.select()
  }, [])
  return (
    <span className="vault-edit">
      <input
        ref={inputRef}
        className="vault-edit-input"
        aria-label="名称"
        aria-invalid={error !== null}
        aria-busy={busy}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
          // 输入法组词期间不拦截按键：Enter 用于确认候选词，Escape 用于取消候选。
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === 'Enter') {
            event.preventDefault()
            if (!busy) onSubmit(value)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
          }
        }}
        onBlur={() => {
          if (!busy) onCancel()
        }}
      />
      {error !== null && <span className="vault-edit-error">{error}</span>}
    </span>
  )
}

function VaultNode({
  entry,
  depth,
  folderPath,
  expanded,
  onToggle,
  foldKey,
  currentPath,
  onOpen,
  onContextMenu,
  onMoveEntry,
  focusedPath,
  onFocusEntry,
  forceExpanded,
  edit,
}: VaultNodeProps): React.JSX.Element {
  const indent = 12 + depth * 16
  const editing = edit.editing
  const [dragOver, setDragOver] = useState(false)
  const handleDragOver = (event: ReactDragEvent<HTMLButtonElement>): void => {
    if (!event.dataTransfer.types.includes(VAULT_DRAG_TYPE)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    setDragOver(true)
  }
  const handleDrop = (event: ReactDragEvent<HTMLButtonElement>, targetDir: string): void => {
    setDragOver(false)
    const payload = readDragPayload(event.dataTransfer)
    if (payload === null) return
    event.preventDefault()
    event.stopPropagation()
    onMoveEntry(payload.path, targetDir, payload.isDirectory)
  }
  if (entry.type === 'dir') {
    const dirKey = relativeDirOf(entry.path, folderPath)
    const isExpanded = forceExpanded || expanded.has(foldKey(dirKey))
    const renaming = editing?.mode === 'rename' && editing.targetPath === entry.path
    const creating = editing?.mode === 'create' && editing.dirPath === entry.path
    const showChildren = isExpanded && (creating || (entry.children !== undefined && entry.children.length > 0))
    return (
      <li role="none">
        {renaming ? (
          <span style={{ paddingLeft: indent, display: 'block' }}>
            <InlineEdit
              initial={editing.initial}
              busy={edit.busy}
              error={edit.error}
              onSubmit={edit.submit}
              onCancel={edit.cancel}
            />
          </span>
        ) : (
          <button
            type="button"
            role="treeitem"
            className={`vault-item vault-dir${dragOver ? ' vault-dir-drop' : ''}`}
            style={{ paddingLeft: indent }}
            title={entry.path}
            data-vault-path={entry.path}
            tabIndex={entry.path === focusedPath ? 0 : -1}
            aria-expanded={isExpanded}
            aria-owns={isExpanded ? groupDomId(entry.path) : undefined}
            onFocus={() => onFocusEntry(entry.path)}
            onClick={() => onToggle(entry.path)}
            onContextMenu={(event) => onContextMenu(entry, event)}
            onDragOver={handleDragOver}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event) => handleDrop(event, entry.path)}
          >
            <span className="vault-caret" aria-hidden="true">
              {isExpanded ? '▾' : '▸'}
            </span>
            <span className="vault-name">{entry.name}</span>
          </button>
        )}
        {showChildren && (
          <ul className="vault-children" role="group" id={groupDomId(entry.path)}>
            {creating && (
              <li>
                <span style={{ paddingLeft: indent + 16, display: 'block' }}>
                  <InlineEdit
                    initial="未命名.md"
                    busy={edit.busy}
                    error={edit.error}
                    onSubmit={edit.submit}
                    onCancel={edit.cancel}
                  />
                </span>
              </li>
            )}
            {entry.children?.map((child) => (
              <VaultNode
                key={child.path}
                entry={child}
                depth={depth + 1}
                folderPath={folderPath}
                expanded={expanded}
                onToggle={onToggle}
                foldKey={foldKey}
                currentPath={currentPath}
                onOpen={onOpen}
                onContextMenu={onContextMenu}
                onMoveEntry={onMoveEntry}
                focusedPath={focusedPath}
                onFocusEntry={onFocusEntry}
                forceExpanded={forceExpanded}
                edit={edit}
              />
            ))}
          </ul>
        )}
      </li>
    )
  }
  const isActive = currentPath === entry.path
  const renaming = editing?.mode === 'rename' && editing.targetPath === entry.path
  return (
    <li role="none">
      {renaming ? (
        <span style={{ paddingLeft: indent, display: 'block' }}>
          <InlineEdit
            initial={editing.initial}
            busy={edit.busy}
            error={edit.error}
            onSubmit={edit.submit}
            onCancel={edit.cancel}
          />
        </span>
      ) : (
        <button
          type="button"
          role="treeitem"
          className={`vault-item vault-file${isActive ? ' vault-file-active' : ''}`}
          style={{ paddingLeft: indent }}
          title={entry.path}
          data-vault-path={entry.path}
          tabIndex={entry.path === focusedPath ? 0 : -1}
          aria-current={isActive ? 'true' : undefined}
          onFocus={() => onFocusEntry(entry.path)}
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData(VAULT_DRAG_TYPE, entry.path)
            event.dataTransfer.setData(VAULT_DRAG_DIR_TYPE, '0')
            event.dataTransfer.setData('text/plain', entry.path)
            event.dataTransfer.effectAllowed = 'move'
          }}
          onClick={() => onOpen(entry.path)}
          onContextMenu={(event) => onContextMenu(entry, event)}
        >
          <span className="vault-name">{entry.name}</span>
        </button>
      )}
    </li>
  )
}

type ContextMenuState = {
  entryPath: string
  name: string
  isDirectory: boolean
  isRoot: boolean
  x: number
  y: number
}

export function VaultTree({
  tree,
  folderPath,
  currentPath,
  expandedDirs,
  onExpandedChange,
  onOpen,
  onOpenInCurrent,
  onReveal,
  onCreateNote,
  onRenameEntry,
  onDeleteEntry,
  onMoveEntry,
}: VaultTreeProps): React.JSX.Element {
  const foldKey = useCallback((key: string): string => foldDirKey(key, folderPath), [folderPath])
  const expanded = new Set(expandedDirs.map(foldKey))
  const expandedDirsRef = useRef(expandedDirs)
  expandedDirsRef.current = expandedDirs
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
  const { ref: menuRef, style: menuStyle } = useMenuPosition(menu)
  const [editing, setEditing] = useState<EditingState | null>(null)
  const [editBusy, setEditBusy] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const [rootDragOver, setRootDragOver] = useState(false)
  const [focusedPath, setFocusedPath] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const treeRef = useRef<HTMLUListElement>(null)
  // 同一个当前文件只自动展开一次：文件树刷新（如外部变化）不能把用户手动折叠的目录重新展开。
  const autoExpandedKeyRef = useRef<string | null>(null)

  const filtering = filter.trim().length > 0
  const visibleTree = filtering ? filterVaultTree(tree, filter) : tree
  const isExpandedForRender = (dirPath: string): boolean =>
    filtering || expanded.has(foldKey(relativeDirOf(dirPath, folderPath)))
  const flatEntries = flattenVisibleEntries(visibleTree, isExpandedForRender)
  const effectiveFocusedPath = flatEntries.some((entry) => entry.path === focusedPath)
    ? focusedPath
    : (flatEntries[0]?.path ?? null)

  const setDirExpanded = useCallback(
    (dirPath: string, expand: boolean): void => {
      const relative = relativeDirOf(dirPath, folderPath)
      const current = expandedDirsRef.current
      const folded = foldDirKey(relative, folderPath)
      const isExpanded = current.some((item) => foldDirKey(item, folderPath) === folded)
      if (isExpanded === expand) return
      const next = expand
        ? Array.from(new Set([...current, relative]))
        : current.filter((item) => foldDirKey(item, folderPath) !== folded)
      expandedDirsRef.current = next
      onExpandedChange(next)
    },
    [folderPath, onExpandedChange],
  )

  const toggle = useCallback(
    (dirPath: string): void => {
      // 过滤时渲染是强制展开的；此时点击不应改写用户保存的展开状态。
      if (filtering) return
      setDirExpanded(dirPath, !isExpandedForRender(dirPath))
    },
    [filtering, isExpandedForRender, setDirExpanded],
  )

  const focusEntry = useCallback((entryPath: string): void => {
    setFocusedPath(entryPath)
    const element = Array.from(treeRef.current?.querySelectorAll<HTMLElement>('.vault-item') ?? []).find(
      (item) => item.dataset.vaultPath === entryPath,
    )
    element?.focus()
  }, [])

  const handleTreeKeyDown = (event: ReactKeyboardEvent<HTMLUListElement>): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    // 内联输入框里的方向键/Home/End 属于文本编辑，不能被树导航抢走。
    const origin = event.target instanceof Element ? event.target : null
    if (origin !== null && origin.closest('input, textarea, [contenteditable="true"]') !== null) return
    const key = event.key
    if (
      key !== 'ArrowDown' &&
      key !== 'ArrowUp' &&
      key !== 'ArrowLeft' &&
      key !== 'ArrowRight' &&
      key !== 'Home' &&
      key !== 'End'
    ) {
      return
    }
    const target = origin?.closest<HTMLElement>('.vault-item') ?? null
    const result = navigateVault(
      flatEntries,
      target?.dataset.vaultPath ?? effectiveFocusedPath,
      key,
      isExpandedForRender,
    )
    if (result === null) return
    event.preventDefault()
    let nextFocus = result.focus
    if (result.toggle !== undefined) {
      if (filtering) {
        // 过滤时全部强制展开：向左只回到父目录，不改写保存的展开状态。
        nextFocus = flatEntries.find((entry) => entry.path === result.toggle?.path)?.parentPath ?? result.focus
      } else {
        setDirExpanded(result.toggle.path, result.toggle.expand)
      }
    }
    if (nextFocus !== null) focusEntry(nextFocus)
  }

  useEffect(() => {
    if (currentPath === null) return
    const key = `${folderPath}\n${currentPath}`
    if (autoExpandedKeyRef.current === key) return
    autoExpandedKeyRef.current = key
    const ancestors = ancestorDirsOf(currentPath, folderPath)
    const current = expandedDirsRef.current
    const existing = new Set(current.map((item) => foldDirKey(item, folderPath)))
    const missing = ancestors.filter((dir) => !existing.has(foldDirKey(dir, folderPath)))
    if (missing.length === 0) return
    const next = Array.from(new Set([...current, ...missing]))
    expandedDirsRef.current = next
    onExpandedChange(next)
  }, [currentPath, tree, folderPath, onExpandedChange])

  const openContextMenu = useCallback((entry: VaultEntry, event: ReactMouseEvent<HTMLButtonElement>): void => {
    event.preventDefault()
    setMenu({
      entryPath: entry.path,
      name: entry.name,
      isDirectory: entry.type === 'dir',
      isRoot: false,
      x: event.clientX,
      y: event.clientY,
    })
  }, [])

  useEffect(() => {
    if (menu === null) return
    const handleMouseDown = (event: MouseEvent): void => {
      if (event.target instanceof Element && event.target.closest('.vault-menu') !== null) return
      setMenu(null)
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenu(null)
    }
    window.addEventListener('mousedown', handleMouseDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handleMouseDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [menu])

  const startCreate = useCallback(
    (dirPath: string): void => {
      setEditing({ mode: 'create', dirPath })
      setEditError(null)
      setEditBusy(false)
      if (dirPath.toLowerCase() === folderPath.toLowerCase()) return
      const current = expandedDirsRef.current
      const relative = relativeDirOf(dirPath, folderPath)
      if (!current.some((item) => foldDirKey(item, folderPath) === foldDirKey(relative, folderPath))) {
        const next = [...current, relative]
        expandedDirsRef.current = next
        onExpandedChange(next)
      }
    },
    [folderPath, onExpandedChange],
  )

  const startRename = useCallback((targetPath: string, isDirectory: boolean, initial: string): void => {
    setEditing({ mode: 'rename', targetPath, isDirectory, initial })
    setEditError(null)
    setEditBusy(false)
  }, [])

  const cancelEdit = useCallback((): void => {
    if (editBusy) return
    setEditing(null)
    setEditError(null)
  }, [editBusy])

  const submitEdit = useCallback(
    (value: string): void => {
      if (editing === null || editBusy) return
      if (editing.mode === 'create') {
        const name = normalizeNoteName(value)
        const error = validateEntryName(name)
        if (error !== null) {
          setEditError(error)
          return
        }
        setEditBusy(true)
        void onCreateNote(editing.dirPath, name)
          .then((message) => {
            if (message === null) {
              setEditing(null)
              setEditError(null)
            } else {
              setEditError(message)
            }
          })
          .finally(() => setEditBusy(false))
        return
      }
      const name = editing.isDirectory ? value.trim() : normalizeNoteName(value)
      const error = validateEntryName(name)
      if (error !== null) {
        setEditError(error)
        return
      }
      setEditBusy(true)
      void onRenameEntry(editing.targetPath, name, editing.isDirectory)
        .then((message) => {
          if (message === null) {
            setEditing(null)
            setEditError(null)
          } else {
            setEditError(message)
          }
        })
        .finally(() => setEditBusy(false))
    },
    [editBusy, editing, onCreateNote, onRenameEntry],
  )

  const deleteEntry = useCallback(
    (entryPath: string, isDirectory: boolean): void => {
      void onDeleteEntry(entryPath, isDirectory)
    },
    [onDeleteEntry],
  )

  const edit: EditController = {
    editing,
    busy: editBusy,
    error: editError,
    submit: submitEdit,
    cancel: cancelEdit,
  }

  return (
    <>
      <div className="vault-filter">
        <input
          className="vault-filter-input"
          aria-label="筛选文件"
          placeholder="筛选文件…"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return
            if (event.key === 'Escape') {
              event.preventDefault()
              setFilter('')
            } else if (event.key === 'Enter') {
              event.preventDefault()
              const first = flatEntries[0]
              if (first !== undefined) focusEntry(first.path)
            }
          }}
        />
      </div>
      <ul
        ref={treeRef}
        role="tree"
        aria-label="文件"
        className={`vault-tree${rootDragOver ? ' vault-tree-drop' : ''}`}
        onKeyDown={handleTreeKeyDown}
        onContextMenu={(event) => {
          if (event.target instanceof Element && event.target.closest('.vault-item') !== null) return
          event.preventDefault()
          const name = folderPath.split(/[\\/]/).filter((part) => part.length > 0).pop() ?? folderPath
          setMenu({
            entryPath: folderPath,
            name,
            isDirectory: true,
            isRoot: true,
            x: event.clientX,
            y: event.clientY,
          })
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes(VAULT_DRAG_TYPE)) return
          if (event.target instanceof Element && event.target.closest('.vault-item') !== null) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setRootDragOver(true)
        }}
        onDragLeave={(event) => {
          if (event.target === event.currentTarget) setRootDragOver(false)
        }}
        onDrop={(event) => {
          setRootDragOver(false)
          if (event.target instanceof Element && event.target.closest('.vault-item') !== null) return
          const payload = readDragPayload(event.dataTransfer)
          if (payload === null) return
          event.preventDefault()
          onMoveEntry(payload.path, folderPath, payload.isDirectory)
        }}
      >
        {editing?.mode === 'create' && editing.dirPath.toLowerCase() === folderPath.toLowerCase() && (
          <li role="none">
            <span style={{ paddingLeft: 12, display: 'block' }}>
              <InlineEdit
                initial="未命名.md"
                busy={editBusy}
                error={editError}
                onSubmit={submitEdit}
                onCancel={cancelEdit}
              />
            </span>
          </li>
        )}
        {visibleTree.map((entry) => (
          <VaultNode
            key={entry.path}
            entry={entry}
            depth={0}
            folderPath={folderPath}
            expanded={expanded}
            onToggle={toggle}
            foldKey={foldKey}
            currentPath={currentPath}
            onOpen={onOpen}
            onContextMenu={openContextMenu}
            onMoveEntry={onMoveEntry}
            focusedPath={effectiveFocusedPath}
            onFocusEntry={setFocusedPath}
            forceExpanded={filtering}
            edit={edit}
          />
        ))}
      </ul>
      {menu !== null && (
        <div ref={menuRef} className="vault-menu" role="menu" style={menuStyle}>
          {menu.isDirectory && (
            <button
              type="button"
              role="menuitem"
              className="vault-menu-item"
              onClick={() => {
                const entryPath = menu.entryPath
                setMenu(null)
                startCreate(entryPath)
              }}
            >
              新建笔记
            </button>
          )}
          {!menu.isDirectory && (
            <button
              type="button"
              role="menuitem"
              className="vault-menu-item"
              onClick={() => {
                const entryPath = menu.entryPath
                setMenu(null)
                onOpenInCurrent(entryPath)
              }}
            >
              在当前标签页打开
            </button>
          )}
          {!menu.isDirectory && (
            <button
              type="button"
              role="menuitem"
              className="vault-menu-item"
              onClick={() => {
                const entryPath = menu.entryPath
                setMenu(null)
                onOpen(entryPath)
              }}
            >
              在新标签页打开
            </button>
          )}
          {!menu.isRoot && (
            <button
              type="button"
              role="menuitem"
              className="vault-menu-item"
              onClick={() => {
                const target = menu
                setMenu(null)
                startRename(target.entryPath, target.isDirectory, target.name)
              }}
            >
              重命名
            </button>
          )}
          {!menu.isRoot && (
            <button
              type="button"
              role="menuitem"
              className="vault-menu-item"
              onClick={() => {
                const target = menu
                setMenu(null)
                deleteEntry(target.entryPath, target.isDirectory)
              }}
            >
              删除
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="vault-menu-item"
            onClick={() => {
              const entryPath = menu.entryPath
              setMenu(null)
              onReveal(entryPath)
            }}
          >
            在文件夹中显示
          </button>
        </div>
      )}
    </>
  )
}
