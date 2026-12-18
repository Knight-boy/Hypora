import { useEffect, useRef, useState } from 'react'
import type { Tab } from '../state/tabsStore'
import './tabs.css'

export type TabBarProps = {
  tabs: Tab[]
  activeId: string
  onActivate: (id: string) => void
  onClose: (id: string) => void
  onNew: () => void
  onReveal: (filePath: string) => void
}

type TabMenuState = { filePath: string; x: number; y: number }

function tabTitle(filePath: string | null): string {
  if (filePath === null) return '未命名'
  const lastSeparator = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'))
  let name = filePath.slice(lastSeparator + 1)
  if (name.length > 3 && name.slice(-3).toLowerCase() === '.md') {
    name = name.slice(0, -3)
  }
  return name
}

export function TabBar({ tabs, activeId, onActivate, onClose, onNew, onReveal }: TabBarProps): React.JSX.Element {
  const tabRefs = useRef(new Map<string, HTMLDivElement>())
  const [menu, setMenu] = useState<TabMenuState | null>(null)

  useEffect(() => {
    const active = tabRefs.current.get(activeId)
    if (active !== undefined && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [activeId])

  useEffect(() => {
    if (menu === null) return
    const handleMouseDown = (event: MouseEvent): void => {
      if (event.target instanceof Element && event.target.closest('.tab-menu') !== null) return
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
      <div className="tab-bar" role="tablist" aria-label="标签页">
      {tabs.map((tab) => {
        const isActive = tab.id === activeId
        return (
          <div
            key={tab.id}
            ref={(element) => {
              if (element !== null) tabRefs.current.set(tab.id, element)
              else tabRefs.current.delete(tab.id)
            }}
            className="tab"
            role="tab"
            aria-selected={isActive}
            data-tab-id={tab.id}
            tabIndex={isActive ? 0 : -1}
            title={tab.filePath ?? '未命名'}
            onClick={() => onActivate(tab.id)}
            onAuxClick={(event) => {
              if (event.button === 1) {
                event.preventDefault()
                onClose(tab.id)
              }
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              if (tab.filePath !== null) {
                setMenu({ filePath: tab.filePath, x: event.clientX, y: event.clientY })
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onActivate(tab.id)
              }
            }}
          >
            <span className="tab-title">{tabTitle(tab.filePath)}</span>
            {tab.dirty && (
              <span className="tab-dirty" aria-label="未保存">
                •
              </span>
            )}
            <button
              type="button"
              className="tab-close"
              aria-label="关闭标签页"
              onClick={(event) => {
                event.stopPropagation()
                onClose(tab.id)
              }}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.stopPropagation()
                  event.preventDefault()
                  onClose(tab.id)
                }
              }}
            >
              ×
            </button>
          </div>
        )
      })}
      <button type="button" className="tab-new" aria-label="新建标签页" title="新建标签页" onClick={onNew}>
        +
      </button>
      </div>
      {menu !== null && (
        <div className="tab-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          <button
            type="button"
            role="menuitem"
            className="tab-menu-item"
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
