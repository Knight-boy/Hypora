import type { PlantUmlRenderResult } from '../../../shared/ipc'
import { createSerialQueue } from './renderQueue'

export type PlantUmlBridge = (source: string) => Promise<PlantUmlRenderResult>

export function createPlantUmlLoader(
  bridge: PlantUmlBridge,
  maxEntries = 64,
): (source: string) => Promise<PlantUmlRenderResult> {
  const queue = createSerialQueue()
  const cache = new Map<string, PlantUmlRenderResult>()
  const limit = Number.isFinite(maxEntries) ? Math.max(0, Math.floor(maxEntries)) : 64

  function lookup(source: string): PlantUmlRenderResult | undefined {
    const hit = cache.get(source)
    if (hit === undefined) return undefined
    cache.delete(source)
    cache.set(source, hit)
    return hit
  }

  function remember(source: string, result: PlantUmlRenderResult): void {
    if (limit === 0) return
    if (!(result.ok === true || result.kind === 'syntax')) return
    cache.delete(source)
    cache.set(source, result)
    while (cache.size > limit) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      cache.delete(oldest)
    }
  }

  return (source) =>
    queue(async () => {
      const cached = lookup(source)
      if (cached !== undefined) return cached
      let result: PlantUmlRenderResult
      try {
        result = await bridge(source)
      } catch (error) {
        result = {
          ok: false,
          kind: 'runtime',
          message: error instanceof Error ? error.message : String(error),
        }
      }
      remember(source, result)
      return result
    })
}

const defaultLoader = createPlantUmlLoader(async (source) => {
  if (typeof window === 'undefined' || typeof window.hypora?.renderPlantUml !== 'function') {
    return { ok: false, kind: 'runtime', message: 'PlantUML 渲染接口不可用' }
  }
  return window.hypora.renderPlantUml(source)
})

export function renderPlantUml(source: string): Promise<PlantUmlRenderResult> {
  return defaultLoader(source)
}

export function plantUmlSvgDataUrl(svg: string): string {
  return `data:image/svg+xml;base64,${toBase64Utf8(svg.trim())}`
}

export function plantUmlImageHtml(svg: string, alt = 'PlantUML 图表'): string {
  return `<img src="${plantUmlSvgDataUrl(svg)}" alt="${escapeHtmlAttribute(alt)}">`
}

function toBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
