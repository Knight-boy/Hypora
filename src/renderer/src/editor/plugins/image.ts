import { imageSchema } from '@milkdown/kit/preset/commonmark'
import { InputRule } from '@milkdown/kit/prose/inputrules'
import { $inputRule } from '@milkdown/kit/utils'

const IMAGE_PATTERN = /!\[(?<alt>.*?)]\((?<filename>.*?)\s*(?="|\))"?(?<title>[^"]+)?"?\)$/

export const imageInputRule = $inputRule(
  (ctx) =>
    new InputRule(
      IMAGE_PATTERN,
      (state, match, start, end) => {
        const $start = state.doc.resolve(start)
        if ($start.parent.type.spec.code) return null
        const alt = match.groups?.alt ?? ''
        const src = (match.groups?.filename ?? '').trim()
        const title = match.groups?.title ?? ''
        if (src === '') return null
        const node = imageSchema.type(ctx).create({ src, alt, title })
        return state.tr.replaceWith(start, end, node)
      },
      { inCodeMark: false },
    ),
)
