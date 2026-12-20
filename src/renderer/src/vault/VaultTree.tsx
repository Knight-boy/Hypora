import { useCallback, useEffect, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import type { VaultEntry } from '../../../shared/ipc'
import { ancestorDirsOf, foldDirKey } from '../../../shared/vaultExpansion'
import { useMenuPosition } from '../menu/useMenuPosition'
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
  onFileContextMenu: (filePath: string, event: ReactMouseEvent<HTMLButtonElement>) => void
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

function VaultNode({
  entry,
  depth,
  folderPath,
  expanded,
  onToggle,
  foldKey,
  currentPath,
  onOpen,
  onFileContextMenu,
}: VaultNodeProps): React.JSX.Element {
  const indent = 12 + depth * 16
  if (entry.type === 'dir') {
    const dirKey = relativeDirOf(entry.path, folderPath)
    const isExpanded = expanded.has(foldKey(dirKey))
    return (
      <li>
        <button
          type="button"
          className="vault-item vault-dir"
          style={{ paddingLeft: indent }}
          title={entry.path}
          aria-expanded={isExpanded}
          onClick={() => onToggle(dirKey)}
        >
          <span className="vault-caret" aria-hidden="true">
            {isExpanded ? '▾' : '▸'}
          </span>
          <span className="vault-name">{entry.name}</span>
        </button>
        {isExpanded && entry.children && entry.children.length > 0 && (
          <ul className="vault-children">
            {entry.children.map((child) => (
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
                onFileContextMenu={onFileContextMenu}
              />
            ))}
          </ul>
        )}
      </li>
    )
  }
  const isActive = currentPath === entry.path
  return (
    <li>
      <button
        type="button"
        className={`vault-item vault-file${isActive ? ' vault-file-active' : ''}`}
        style={{ paddingLeft: indent }}
        title={entry.path}
        aria-current={isActive ? 'true' : undefined}
        onClick={() => onOpen(entry.path)}
        onContextMenu={(event) => onFileContextMenu(entry.path, event)}
      >
        <span className="vault-name">{entry.name}</span>
      </button>
    </li>
  )
}

type ContextMenuState = {
  filePath: string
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
}: VaultTreeProps): React.JSX.Element {
  const foldKey = useCallback((key: string): string => foldDirKey(key, folderPath), [folderPath])
  const expanded = new Set(expandedDirs.map(foldKey))
  const expandedDirsRef = useRef(expandedDirs)
  expandedDirsRef.current = expandedDirs
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
  const { ref: menuRef, style: menuStyle } = useMenuPosition(menu)
  // 同一个当前文件只自动展开一次：文件树刷新（如外部变化）不能把用户手动折叠的目录重新展开。
  const autoExpandedKeyRef = useRef<string | null>(null)

  const toggle = useCallback(
    (dirPath: string): void => {
      const current = expandedDirsRef.current
      const folded = foldDirKey(dirPath, folderPath)
      const isExpanded = current.some((item) => foldDirKey(item, folderPath) === folded)
      const next = isExpanded
        ? current.filter((item) => foldDirKey(item, folderPath) !== folded)
        : Array.from(new Set([...current, dirPath]))
      expandedDirsRef.current = next
      onExpandedChange(next)
    },
    [folderPath, onExpandedChange],
  )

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

  const openContextMenu = useCallback(
    (filePath: string, event: ReactMouseEvent<HTMLButtonElement>): void => {
      event.preventDefault()
      setMenu({ filePath, x: event.clientX, y: event.clientY })
    },
    [],
  )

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

  return (
    <>
      <ul className="vault-tree">
        {tree.map((entry) => (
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
            onFileContextMenu={openContextMenu}
          />
        ))}
      </ul>
      {menu !== null && (
        <div ref={menuRef} className="vault-menu" role="menu" style={menuStyle}>
          <button
            type="button"
            role="menuitem"
            className="vault-menu-item"
            onClick={() => {
              const filePath = menu.filePath
              setMenu(null)
              onOpenInCurrent(filePath)
            }}
          >
            在当前标签页打开
          </button>
          <button
            type="button"
            role="menuitem"
            className="vault-menu-item"
            onClick={() => {
              const filePath = menu.filePath
              setMenu(null)
              onOpen(filePath)
            }}
          >
            在新标签页打开
          </button>
          <button
            type="button"
            role="menuitem"
            className="vault-menu-item"
            onClick={() => {
              const filePath = menu.filePath
              setMenu(null)
              onReveal(filePath)
            }}
          >
            在文件夹中显示
          </button>
        </div>
      )}
    </>
  )
}
