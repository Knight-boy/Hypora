import { useCallback, useState } from 'react'
import type { VaultEntry } from '../../../shared/ipc'
import './vault.css'

export type VaultTreeProps = {
  tree: VaultEntry[]
  currentPath: string | null
  onOpen: (filePath: string) => void
}

type VaultNodeProps = {
  entry: VaultEntry
  depth: number
  expanded: ReadonlySet<string>
  onToggle: (dirPath: string) => void
  currentPath: string | null
  onOpen: (filePath: string) => void
}

function VaultNode({
  entry,
  depth,
  expanded,
  onToggle,
  currentPath,
  onOpen,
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
      >
        <span className="vault-name">{entry.name}</span>
      </button>
    </li>
  )
}

export function VaultTree({ tree, currentPath, onOpen }: VaultTreeProps): React.JSX.Element {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())

  const toggle = useCallback((dirPath: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(dirPath)) next.delete(dirPath)
      else next.add(dirPath)
      return next
    })
  }, [])

  return (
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
        />
      ))}
    </ul>
  )
}
