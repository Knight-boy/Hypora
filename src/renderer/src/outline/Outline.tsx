import type { Heading } from './extractHeadings'
import './outline.css'

export type OutlineProps = {
  headings: Heading[]
  onSelect: (level: number, text: string, index: number) => void
}

export function Outline({ headings, onSelect }: OutlineProps): React.JSX.Element {
  // 按同级别标题的出现顺序编号，与编辑器文档中的标题节点一一对应；
  // 不能用“同级别且同文本”计数，因为 Markdown 原文带行内标记（如 **粗体**）时
  // 与编辑器节点 textContent 不一致，会导致定位到错误的标题。
  const seenByLevel = new Map<number, number>()
  const items = headings.map((heading, position) => {
    const index = seenByLevel.get(heading.level) ?? 0
    seenByLevel.set(heading.level, index + 1)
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
