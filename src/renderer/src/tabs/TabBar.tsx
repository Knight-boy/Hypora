import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useMenuPosition } from '../menu/useMenuPosition'
import type { Tab } from '../state/tabsStore'
import './tabs.css'

const TAB_NEW_WIDTH = 32
const TAB_OVERFLOW_WIDTH = 52
const OVERFLOW_MENU_WIDTH = 220
// 专用 MIME：拖到正文时 ProseMirror 不会把标签 id 当作文本插入。
const TAB_DRAG_TYPE = 'application/x-hypora-tab'

export type TabBarProps = {
  tabs: Tab[]
  activeId: string
  onActivate: (id: string) => void
  onClose: (id: string) => void
  onNew: () => void
  onReveal: (filePath: string) => void
  onVersionHistory: (id: string) => void
  onMove: (id: string, toIndex: number) => void
  onTogglePin: (id: string) => void
  onCloseOthers: (id: string) => void
  onCloseRight: (id: string) => void
}

type TabMenuState = { tabId: string; filePath: string | null; pinned: boolean; x: number; y: number }

function tabTitle(filePath: string | null): string {
  if (filePath === null) return '未命名'
  const lastSeparator = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'))
  let name = filePath.slice(lastSeparator + 1)
  if (name.length > 3 && name.slice(-3).toLowerCase() === '.md') {
    name = name.slice(0, -3)
  }
  return name
}

function sameIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

function computeVisibleIds(tabs: Tab[], activeId: string, widths: number[], containerWidth: number): string[] {
  if (tabs.length === 0) return []
  const allIds = tabs.map((tab) => tab.id)
  if (containerWidth <= 0) return allIds
  const total = widths.reduce((sum, width) => sum + width, 0)
  if (total + TAB_NEW_WIDTH <= containerWidth) return allIds

  const available = Math.max(0, containerWidth - TAB_NEW_WIDTH - TAB_OVERFLOW_WIDTH)
  const visible: number[] = []
  let used = 0
  for (let index = 0; index < tabs.length; index += 1) {
    const width = widths[index] ?? 0
    if (used + width > available) break
    visible.push(index)
    used += width
  }

  const activeIndex = tabs.findIndex((tab) => tab.id === activeId)
  if (activeIndex !== -1 && !visible.includes(activeIndex)) {
    const activeWidth = widths[activeIndex] ?? 0
    while (visible.length > 0 && used + activeWidth > available) {
      const removed = visible.pop()
      if (removed !== undefined) used -= widths[removed] ?? 0
    }
    visible.push(activeIndex)
    visible.sort((a, b) => a - b)
  }
  if (visible.length === 0) visible.push(activeIndex !== -1 ? activeIndex : 0)
  return visible.map((index) => tabs[index].id)
}

export function TabBar({
  tabs,
  activeId,
  onActivate,
  onClose,
  onNew,
  onReveal,
  onVersionHistory,
  onMove,
  onTogglePin,
  onCloseOthers,
  onCloseRight,
}: TabBarProps): React.JSX.Element {
  const barRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const overflowButtonRef = useRef<HTMLButtonElement>(null)
  const [visibleIds, setVisibleIds] = useState<string[]>(() => tabs.map((tab) => tab.id))
  const [menu, setMenu] = useState<TabMenuState | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ id: string; side: 'left' | 'right' } | null>(null)
  const [overflowOpen, setOverflowOpen] = useState(false)
  const [overflowAnchor, setOverflowAnchor] = useState<{ x: number; y: number } | null>(null)
  const { ref: overflowMenuRef, style: overflowMenuStyle } = useMenuPosition(overflowOpen ? overflowAnchor : null)
  const { ref: tabMenuRef, style: tabMenuStyle } = useMenuPosition(menu)

  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const update = (): void => {
      const measureElements = measureRef.current ? Array.from(measureRef.current.children) : []
      const widths = tabs.map((_tab, index) => {
        const element = measureElements[index]
        return element instanceof HTMLElement ? element.getBoundingClientRect().width : 120
      })
      const next = computeVisibleIds(tabs, activeId, widths, bar.clientWidth)
      setVisibleIds((previous) => (sameIds(previous, next) ? previous : next))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [tabs, activeId])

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

  useEffect(() => {
    if (!overflowOpen) return
    const handleMouseDown = (event: MouseEvent): void => {
      if (event.target instanceof Element && event.target.closest('.tab-overflow-menu, .tab-overflow') !== null) return
      setOverflowOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOverflowOpen(false)
        overflowButtonRef.current?.focus()
      }
    }
    const close = (): void => setOverflowOpen(false)
    window.addEventListener('mousedown', handleMouseDown)
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('mousedown', handleMouseDown)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', close)
    }
  }, [overflowOpen])

  useEffect(() => {
    if (!overflowOpen || overflowMenuStyle.visibility !== 'visible') return
    overflowMenuRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
  }, [overflowOpen, overflowMenuStyle.visibility, overflowMenuRef])

  const visibleSet = new Set(visibleIds)
  const visibleTabs = tabs.filter((tab) => visibleSet.has(tab.id))
  const overflowTabs = tabs.filter((tab) => !visibleSet.has(tab.id))

  useEffect(() => {
    if (overflowOpen && overflowTabs.length === 0) setOverflowOpen(false)
  }, [overflowOpen, overflowTabs.length])

  const toggleOverflowMenu = (): void => {
    if (overflowOpen) {
      setOverflowOpen(false)
      return
    }
    const rect = overflowButtonRef.current?.getBoundingClientRect()
    if (rect === undefined) return
    setMenu(null)
    setOverflowAnchor({ x: rect.right - OVERFLOW_MENU_WIDTH, y: rect.bottom + 2 })
    setOverflowOpen(true)
  }

  const handleOverflowMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setOverflowOpen(false)
      overflowButtonRef.current?.focus()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') {
      return
    }
    const buttons = Array.from(overflowMenuRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])
    if (buttons.length === 0) return
    event.preventDefault()
    const activeIndex = buttons.indexOf(document.activeElement as HTMLButtonElement)
    let nextIndex = 0
    if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = buttons.length - 1
    else if (event.key === 'ArrowDown') nextIndex = activeIndex < 0 ? 0 : (activeIndex + 1) % buttons.length
    else nextIndex = activeIndex <= 0 ? buttons.length - 1 : activeIndex - 1
    buttons[nextIndex]?.focus()
  }

  return (
    <>
      <div ref={barRef} className="tab-bar" role="tablist" aria-label="标签页">
        {visibleTabs.map((tab) => {
          const isActive = tab.id === activeId
          const dragging = dragId === tab.id
          return (
            <div
              key={tab.id}
              className={`tab${dropTarget?.id === tab.id ? ` tab-drop-${dropTarget.side}` : ''}${dragging ? ' tab-dragging' : ''}`}
              role="tab"
              aria-selected={isActive}
              data-tab-id={tab.id}
              tabIndex={isActive ? 0 : -1}
              title={tab.filePath ?? '未命名'}
              draggable
              onDragStart={(event) => {
                setDragId(tab.id)
                event.dataTransfer.setData(TAB_DRAG_TYPE, tab.id)
                event.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(event) => {
                if (dragId === null || dragId === tab.id) return
                const dragged = tabs.find((item) => item.id === dragId)
                // 只在同一分组（固定/未固定）内允许排序。
                if (dragged === undefined || dragged.pinned !== tab.pinned) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                const rect = event.currentTarget.getBoundingClientRect()
                const side = event.clientX < rect.left + rect.width / 2 ? 'left' : 'right'
                setDropTarget((previous) =>
                  previous?.id === tab.id && previous.side === side ? previous : { id: tab.id, side },
                )
              }}
              onDragLeave={(event) => {
                if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
                setDropTarget((previous) => (previous?.id === tab.id ? null : previous))
              }}
              onDrop={(event) => {
                if (dragId === null || dropTarget === null) return
                event.preventDefault()
                const targetIndex = tabs.findIndex((item) => item.id === dropTarget.id)
                if (targetIndex >= 0) {
                  onMove(dragId, targetIndex + (dropTarget.side === 'right' ? 1 : 0))
                }
                setDragId(null)
                setDropTarget(null)
              }}
              onDragEnd={() => {
                setDragId(null)
                setDropTarget(null)
              }}
              onClick={() => onActivate(tab.id)}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault()
                  onClose(tab.id)
                }
              }}
              onContextMenu={(event) => {
                event.preventDefault()
                setOverflowOpen(false)
                setMenu({ tabId: tab.id, filePath: tab.filePath, pinned: tab.pinned, x: event.clientX, y: event.clientY })
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onActivate(tab.id)
                }
              }}
            >
              {tab.pinned && (
                <span className="tab-pin" aria-label="已固定" title="已固定">
                  📌
                </span>
              )}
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
        {overflowTabs.length > 0 && (
          <button
            ref={overflowButtonRef}
            type="button"
            className="tab-overflow"
            aria-haspopup="menu"
            aria-expanded={overflowOpen}
            aria-label={`更多标签页（${overflowTabs.length}）`}
            title={`还有 ${overflowTabs.length} 个标签页`}
            onClick={toggleOverflowMenu}
          >
            {overflowTabs.length} ▾
          </button>
        )}
        <button type="button" className="tab-new" aria-label="新建标签页" title="新建标签页" onClick={onNew}>
          +
        </button>
      </div>
      <div ref={measureRef} className="tab-measure" aria-hidden="true">
        {tabs.map((tab) => (
          <div key={tab.id} className="tab-measure-item">
            {tab.pinned && <span className="tab-measure-pin">📌</span>}
            <span className="tab-measure-title">{tabTitle(tab.filePath)}</span>
            {tab.dirty && <span className="tab-measure-dirty">•</span>}
            <span className="tab-measure-close">×</span>
          </div>
        ))}
      </div>
      {overflowOpen && overflowTabs.length > 0 && (
        <div
          ref={overflowMenuRef}
          className="tab-overflow-menu"
          role="menu"
          style={overflowMenuStyle}
          onKeyDown={handleOverflowMenuKeyDown}
        >
          {overflowTabs.map((tab) => (
            <div key={tab.id} className="tab-overflow-item-row" role="none">
              <button
                type="button"
                role="menuitem"
                className="tab-overflow-item"
                title={tab.filePath ?? '未命名'}
                onClick={() => {
                  setOverflowOpen(false)
                  onActivate(tab.id)
                }}
              >
                <span className="tab-overflow-item-title">{tabTitle(tab.filePath)}</span>
                {tab.dirty && (
                  <span className="tab-overflow-item-dirty" aria-label="未保存">
                    •
                  </span>
                )}
              </button>
              <button
                type="button"
                className="tab-overflow-close"
                aria-label="关闭标签页"
                title="关闭标签页"
                onClick={(event) => {
                  event.stopPropagation()
                  onClose(tab.id)
                  if (overflowTabs.length === 1) setOverflowOpen(false)
                }}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      {menu !== null && (
        <div ref={tabMenuRef} className="tab-menu" role="menu" style={tabMenuStyle}>
          <button
            type="button"
            role="menuitem"
            className="tab-menu-item"
            onClick={() => {
              const tabId = menu.tabId
              setMenu(null)
              onTogglePin(tabId)
            }}
          >
            {menu.pinned ? '取消固定' : '固定标签'}
          </button>
          {menu.filePath !== null && (
            <button
              type="button"
              role="menuitem"
              className="tab-menu-item"
              onClick={() => {
                const filePath = menu.filePath
                setMenu(null)
                if (filePath !== null) onReveal(filePath)
              }}
            >
              在文件夹中显示
            </button>
          )}
          {menu.filePath !== null && (
            <button
              type="button"
              role="menuitem"
              className="tab-menu-item"
              onClick={() => {
                const tabId = menu.tabId
                setMenu(null)
                onVersionHistory(tabId)
              }}
            >
              历史版本…
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="tab-menu-item"
            onClick={() => {
              const tabId = menu.tabId
              setMenu(null)
              onClose(tabId)
            }}
          >
            关闭
          </button>
          <button
            type="button"
            role="menuitem"
            className="tab-menu-item"
            onClick={() => {
              const tabId = menu.tabId
              setMenu(null)
              onCloseOthers(tabId)
            }}
          >
            关闭其他标签
          </button>
          <button
            type="button"
            role="menuitem"
            className="tab-menu-item"
            onClick={() => {
              const tabId = menu.tabId
              setMenu(null)
              onCloseRight(tabId)
            }}
          >
            关闭右侧标签
          </button>
        </div>
      )}
    </>
  )
}
