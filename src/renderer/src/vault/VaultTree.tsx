import { useCallback, useEffect, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import type { VaultEntry } from '../../../shared/ipc'
import './vault.css'

export type VaultTreeProps = {
  tree: VaultEntry[]
  currentPath: string | null
  onOpen: (filePath: string) => void
  onOpenInCurrent: (filePath: string) => void
  onReveal: (filePath: string) => void
}

type VaultNodeProps = {
  entry: VaultEntry
  depth: number
  expanded: ReadonlySet<string>
  onToggle: (dirPath: string) => void
  currentPath: string | null
  onOpen: (filePath: string) => void
  onFileContextMenu: (filePath: string, event: ReactMouseEvent<HTMLButtonElement>) => void
}

function VaultNode({
  entry,
  depth,
  expanded,
  onToggle,
  currentPath,
  onOpen,
  onFileContextMenu,
}: VaultNodeProps): React.JSX.Element {
  const indent = 12 + depth * 16
  if (entry.type === 'dir') {
    const isExpanded = expanded.has(entry.path)
    return (
      <li>
        <button
          type="button"
          className="vault-item vault-dir"
          style={{ paddingLeft: indent }}
          title={entry.path}
          aria-expanded={isExpanded}
          onClick={() => onToggle(entry.path)}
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
                expanded={expanded}
                onToggle={onToggle}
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
  currentPath,
  onOpen,
  onOpenInCurrent,
  onReveal,
}: VaultTreeProps): React.JSX.Element {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [menu, setMenu] = useState<ContextMenuState | null>(null)

  const toggle = useCallback((dirPath: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(dirPath)) next.delete(dirPath)
      else next.add(dirPath)
      return next
    })
  }, [])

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
            expanded={expanded}
            onToggle={toggle}
            currentPath={currentPath}
            onOpen={onOpen}
            onFileContextMenu={openContextMenu}
          />
        ))}
      </ul>
      {menu !== null && (
        <div className="vault-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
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
