import { useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import { clampMenuPosition } from './clampMenuPosition'

type MenuAnchor = { x: number; y: number } | null
type MenuPosition = { left: number; top: number }

export function useMenuPosition(anchor: MenuAnchor): {
  ref: RefObject<HTMLDivElement | null>
  style: CSSProperties
} {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<MenuPosition | null>(null)

  useLayoutEffect(() => {
    if (anchor === null) {
      setPosition((previous) => (previous === null ? previous : null))
      return
    }
    const menu = ref.current
    if (!menu) return
    const rect = menu.getBoundingClientRect()
    const next = clampMenuPosition({
      x: anchor.x,
      y: anchor.y,
      menuWidth: rect.width,
      menuHeight: rect.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    })
    setPosition((previous) =>
      previous !== null && previous.left === next.left && previous.top === next.top ? previous : next,
    )
  })

  const style: CSSProperties =
    position === null
      ? { position: 'fixed', left: 0, top: 0, visibility: 'hidden' }
      : { position: 'fixed', left: position.left, top: position.top, visibility: 'visible' }

  return { ref, style }
}
