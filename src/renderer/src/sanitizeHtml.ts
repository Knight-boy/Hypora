import DOMPurify from 'dompurify'

const FORBID_TAGS = ['script', 'style', 'iframe', 'frame', 'object', 'embed', 'link', 'meta', 'base', 'form']

const INLINE_MARKER = 'HYPHORA_INLINE_CONTENT_MARKER_7f3c1'

export function sanitizeHtmlFragment(html: string): DocumentFragment {
  return DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS,
  }) as unknown as DocumentFragment
}

export function sanitizeHtmlString(html: string): string {
  return DOMPurify.sanitize(html, { FORBID_TAGS }) as unknown as string
}

export function parseSanitizedElement(openTag: string): HTMLElement | null {
  const fragment = sanitizeHtmlFragment(openTag)
  const element = fragment.firstElementChild
  return element instanceof HTMLElement ? element : null
}

// 把成对标签的开标签和闭标签一起交给净化器，保留合法属性并移除危险内容。
export function sanitizeInlineTagPair(open: string, close: string): { open: string; close: string } {
  const sanitized = sanitizeHtmlString(`${open}${INLINE_MARKER}${close}`)
  const index = sanitized.indexOf(INLINE_MARKER)
  if (index === -1) return { open: '', close: '' }
  return {
    open: sanitized.slice(0, index),
    close: sanitized.slice(index + INLINE_MARKER.length),
  }
}
