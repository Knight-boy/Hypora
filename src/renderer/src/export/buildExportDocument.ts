import { imageDisplayFor } from '../editor/imageDisplay'
import { renderMermaid } from '../editor/mermaidLoader'
import { renderPlantUml } from '../editor/plantumlLoader'
import { splitFrontMatter } from '../frontMatter'
import type { DocxModel } from '../../../shared/docx'
import { htmlToDocxModel } from './docxModel'
import { renderExportBody, type ExportAssets } from './markdownToHtml'
import { buildStandaloneHtml } from './standaloneHtml'

export type BuildExportOptions = {
  markdown: string
  title: string
  documentPath: string | null
  pendingAssetsDir: string | null
  contentMaxWidth?: number
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'))
    reader.readAsDataURL(blob)
  })
}

async function buildExportBody(options: BuildExportOptions): Promise<string> {
  const body = splitFrontMatter(options.markdown).body
  const assets: ExportAssets = {
    resolveImage: async (src) => {
      const display = imageDisplayFor(src, options.documentPath, options.pendingAssetsDir)
      if (display.kind !== 'image') return null
      try {
        const response = await fetch(display.url)
        if (!response.ok) return null
        return await blobToDataUrl(await response.blob())
      } catch {
        return null
      }
    },
    renderMermaid: (source, id) => renderMermaid(source, id),
    renderPlantUml: (source) => renderPlantUml(source),
  }
  return renderExportBody(body, assets)
}

export async function buildExportDocument(options: BuildExportOptions): Promise<string> {
  const bodyHtml = await buildExportBody(options)
  return buildStandaloneHtml({
    title: options.title,
    bodyHtml,
    contentMaxWidth: options.contentMaxWidth,
  })
}

export async function buildDocxModel(options: BuildExportOptions): Promise<DocxModel> {
  return htmlToDocxModel(await buildExportBody(options))
}
