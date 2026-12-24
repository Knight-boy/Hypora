import { afterEach, expect, test, vi } from 'vitest'
import {
  createPlantUmlLoader,
  plantUmlImageHtml,
  plantUmlSvgDataUrl,
  renderPlantUml,
} from '../../src/renderer/src/editor/plantumlLoader'

afterEach(() => {
  vi.unstubAllGlobals()
})

test('严格串行且只缓存成功与确定性语法错误', async () => {
  const calls: string[] = []
  const loader = createPlantUmlLoader(async (source) => {
    calls.push(source)
    if (source === 'bad') return { ok: false, kind: 'syntax', message: '语法错误' }
    if (source === 'transient') return { ok: false, kind: 'runtime', message: '超时' }
    return { ok: true, svg: '<svg></svg>' }
  })
  await Promise.all([loader('ok'), loader('ok')])
  expect(calls).toEqual(['ok'])
  await loader('bad')
  await loader('bad')
  expect(calls.filter((s) => s === 'bad')).toHaveLength(1)
  await loader('transient')
  await loader('transient')
  expect(calls.filter((s) => s === 'transient')).toHaveLength(2)
})

test('两个相同源码并发调用只访问一次桥接且结果一致', async () => {
  let callCount = 0
  const loader = createPlantUmlLoader(async () => {
    callCount += 1
    await new Promise((resolve) => setTimeout(resolve, 10))
    return { ok: true, svg: '<svg>same</svg>' }
  })
  const [first, second] = await Promise.all([loader('same'), loader('same')])
  expect(callCount).toBe(1)
  expect(first).toEqual({ ok: true, svg: '<svg>same</svg>' })
  expect(second).toEqual(first)
})

test('不同源码按调用顺序串行执行', async () => {
  const log: string[] = []
  const loader = createPlantUmlLoader(async (source) => {
    log.push(`start:${source}`)
    if (source === 'first') {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    log.push(`end:${source}`)
    return { ok: true, svg: `<svg>${source}</svg>` }
  })
  const first = loader('first')
  const second = loader('second')
  const results = await Promise.all([first, second])
  expect(results).toEqual([
    { ok: true, svg: '<svg>first</svg>' },
    { ok: true, svg: '<svg>second</svg>' },
  ])
  expect(log).toEqual(['start:first', 'end:first', 'start:second', 'end:second'])
})

test('LRU 超过 maxEntries 时淘汰最久未使用项，命中会刷新顺序', async () => {
  const calls: string[] = []
  const loader = createPlantUmlLoader(async (source) => {
    calls.push(source)
    return { ok: true, svg: `<svg>${source}</svg>` }
  }, 2)
  await loader('A')
  await loader('B')
  await loader('A')
  await loader('C')
  await loader('B')
  expect(calls).toEqual(['A', 'B', 'C', 'B'])
})

test('bridge 抛错转为 runtime 错误且不缓存', async () => {
  let callCount = 0
  const loader = createPlantUmlLoader(async () => {
    callCount += 1
    throw new Error('桥接异常')
  })
  await expect(loader('boom')).resolves.toEqual({
    ok: false,
    kind: 'runtime',
    message: '桥接异常',
  })
  await expect(loader('boom')).resolves.toEqual({
    ok: false,
    kind: 'runtime',
    message: '桥接异常',
  })
  expect(callCount).toBe(2)
})

test('SVG data URL 使用 UTF-8 base64 并可还原中文，图片 HTML 转义 alt', () => {
  const svg = '<svg><text>中文</text></svg>'
  const prefix = 'data:image/svg+xml;base64,'
  const url = plantUmlSvgDataUrl(svg)
  expect(url.startsWith(prefix)).toBe(true)
  const base64 = url.slice(prefix.length)
  expect(Buffer.from(base64, 'base64').toString('utf8')).toBe(svg)

  const html = plantUmlImageHtml(svg)
  expect(html).toBe(`<img src="${url}" alt="PlantUML 图表">`)

  const escaped = plantUmlImageHtml(svg, 'A "B" <C> & D')
  expect(escaped).toContain(`src="${url}"`)
  expect(escaped).toContain('alt="A &quot;B&quot; &lt;C&gt; &amp; D"')
})

test('默认 loader 延迟读取 window.hypora.renderPlantUml', async () => {
  const calls: string[] = []
  vi.stubGlobal('window', {
    hypora: {
      renderPlantUml: async (source: string) => {
        calls.push(source)
        return { ok: true as const, svg: `<svg>${source}</svg>` }
      },
    },
  })
  await expect(renderPlantUml('from-window-bridge')).resolves.toEqual({
    ok: true,
    svg: '<svg>from-window-bridge</svg>',
  })
  expect(calls).toEqual(['from-window-bridge'])
})

test('默认 loader 在桥接缺失时返回 runtime 错误，补上桥接后可重试', async () => {
  vi.stubGlobal('window', {})
  await expect(renderPlantUml('missing-bridge')).resolves.toEqual({
    ok: false,
    kind: 'runtime',
    message: 'PlantUML 渲染接口不可用',
  })

  let called = 0
  vi.stubGlobal('window', {
    hypora: {
      renderPlantUml: async () => {
        called += 1
        return { ok: true as const, svg: '<svg>ok</svg>' }
      },
    },
  })
  await expect(renderPlantUml('missing-bridge')).resolves.toEqual({
    ok: true,
    svg: '<svg>ok</svg>',
  })
  expect(called).toBe(1)
})

test('默认 loader 在无 window 环境返回 runtime 错误', async () => {
  await expect(renderPlantUml('no-window')).resolves.toEqual({
    ok: false,
    kind: 'runtime',
    message: 'PlantUML 渲染接口不可用',
  })
})
