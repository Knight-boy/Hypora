import { splice } from 'micromark-util-chunked'
import { classifyCharacter } from 'micromark-util-classify-character'
import { resolveAll } from 'micromark-util-resolve-all'
import type { Event, Extension, Resolver, State, Token, TokenizeContext, Tokenizer } from 'micromark-util-types'
import type { Processor } from 'unified'

declare module 'micromark-util-types' {
  interface TokenTypeMap {
    highlightSequence: 'highlightSequence'
    highlightSequenceTemporary: 'highlightSequenceTemporary'
    highlight: 'highlight'
    highlightText: 'highlightText'
  }
}

const EQUALS = 61

export function micromarkExtensionHighlight(): Extension {
  const resolveAllHighlight: Resolver = (events, context) => {
    let index = -1
    while (++index < events.length) {
      if (
        events[index][0] === 'enter' &&
        events[index][1].type === 'highlightSequenceTemporary' &&
        events[index][1]._close
      ) {
        let open = index
        while (open--) {
          if (
            events[open][0] === 'exit' &&
            events[open][1].type === 'highlightSequenceTemporary' &&
            events[open][1]._open &&
            events[index][1].end.offset - events[index][1].start.offset ===
              events[open][1].end.offset - events[open][1].start.offset
          ) {
            events[index][1].type = 'highlightSequence'
            events[open][1].type = 'highlightSequence'
            const highlight: Token = {
              type: 'highlight',
              start: Object.assign({}, events[open][1].start),
              end: Object.assign({}, events[index][1].end),
            }
            const text: Token = {
              type: 'highlightText',
              start: Object.assign({}, events[open][1].end),
              end: Object.assign({}, events[index][1].start),
            }
            const nextEvents: Event[] = [
              ['enter', highlight, context],
              ['enter', events[open][1], context],
              ['exit', events[open][1], context],
              ['enter', text, context],
            ]
            const insideSpan = context.parser.constructs.insideSpan.null
            if (insideSpan) {
              splice(nextEvents, nextEvents.length, 0, resolveAll(insideSpan, events.slice(open + 1, index), context))
            }
            splice(nextEvents, nextEvents.length, 0, [
              ['exit', text, context],
              ['enter', events[index][1], context],
              ['exit', events[index][1], context],
              ['exit', highlight, context],
            ])
            splice(events, open - 1, index - open + 3, nextEvents)
            index = open + nextEvents.length - 2
            break
          }
        }
      }
    }
    index = -1
    while (++index < events.length) {
      if (events[index][1].type === 'highlightSequenceTemporary') {
        events[index][1].type = 'data'
      }
    }
    return events
  }

  const tokenizeHighlight: Tokenizer = function (this: TokenizeContext, effects, ok, nok) {
    const previous = this.previous
    const events = this.events
    let size = 0

    const more: State = (code) => {
      const before = classifyCharacter(previous)
      if (code === EQUALS) {
        if (size >= 2) return nok(code)
        effects.consume(code)
        size++
        return more
      }
      if (size !== 2) return nok(code)
      const token = effects.exit('highlightSequenceTemporary')
      const after = classifyCharacter(code)
      token._open = !after || (after === 2 && Boolean(before))
      token._close = !before || (before === 2 && Boolean(after))
      return ok(code)
    }

    const start: State = (code) => {
      if (previous === EQUALS && events[events.length - 1][1].type !== 'characterEscape') {
        return nok(code)
      }
      effects.enter('highlightSequenceTemporary')
      return more(code)
    }

    return start
  }

  const tokenizer = {
    name: 'highlight',
    tokenize: tokenizeHighlight,
    resolveAll: resolveAllHighlight,
  }
  return {
    text: { [EQUALS]: tokenizer },
    insideSpan: { null: [tokenizer] },
    attentionMarkers: { null: [EQUALS] },
  }
}

type FromMarkdownContext = {
  enter(node: unknown, token: Token): void
  exit(token: Token): void
}

export function highlightFromMarkdown(): unknown {
  return {
    canContainEols: ['highlight'],
    enter: {
      highlight(this: FromMarkdownContext, token: Token) {
        this.enter(
          {
            type: 'highlight',
            children: [],
            position: { start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 1, offset: 0 } },
          },
          token,
        )
      },
    },
    exit: {
      highlight(this: FromMarkdownContext, token: Token) {
        this.exit(token)
      },
    },
  }
}

type ToMarkdownTracker = {
  move(value: string): string
  current(): Record<string, unknown>
}

type ToMarkdownState = {
  createTracker(info: unknown): ToMarkdownTracker
  enter(name: string): () => void
  containerPhrasing(node: unknown, info: unknown): string
}

type HighlightNode = { children?: unknown[] }

function handleHighlight(node: HighlightNode, _parent: unknown, state: ToMarkdownState, info: unknown): string {
  const tracker = state.createTracker(info)
  const exit = state.enter('highlight')
  let value = tracker.move('==')
  value += state.containerPhrasing(node, { ...tracker.current(), before: value, after: '=' })
  value += tracker.move('==')
  exit()
  return value
}

export function highlightToMarkdown(): unknown {
  return {
    handlers: { highlight: handleHighlight },
    unsafe: [{ character: '=', after: '=', inConstruct: 'phrasing' }],
  }
}

export function remarkHighlight(this: Processor): void {
  const data = this.data() as {
    micromarkExtensions?: unknown[]
    fromMarkdownExtensions?: unknown[]
    toMarkdownExtensions?: unknown[]
  }
  data.micromarkExtensions ??= []
  data.fromMarkdownExtensions ??= []
  data.toMarkdownExtensions ??= []
  data.micromarkExtensions.push(micromarkExtensionHighlight())
  data.fromMarkdownExtensions.push(highlightFromMarkdown())
  data.toMarkdownExtensions.push(highlightToMarkdown())
}
