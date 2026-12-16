import type { Heading } from './extractHeadings'
import './outline.css'

export type OutlineProps = {
  headings: Heading[]
  onSelect: (level: number, text: string, index: number) => void
}

export function Outline({ headings, onSelect }: OutlineProps): React.JSX.Element {
  const seen = new Map<string, number>()
  const items = headings.map((heading, position) => {
    const key = `${heading.level}\u0000${heading.text}`
    const index = seen.get(key) ?? 0
    seen.set(key, index + 1)
    return { level: heading.level, text: heading.text, index, position }
  })

  return (
    <aside id="outline" className="outline-sidebar" aria-label="大纲">
      <div className="outline-title">大纲</div>
      {items.length === 0 ? (
        <div className="outline-empty">暂无标题</div>
      ) : (
        <ul className="outline-list">
          {items.map((item) => (
            <li key={item.position}>
              <button
                type="button"
                className="outline-item"
                style={{ paddingLeft: 12 + (item.level - 1) * 12 }}
                title={item.text}
                onClick={() => onSelect(item.level, item.text, item.index)}
              >
                {item.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}
