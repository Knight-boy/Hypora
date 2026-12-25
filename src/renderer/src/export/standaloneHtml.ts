import {
  clampEditorContentWidth,
  EDITOR_CONTENT_WIDTH_DEFAULT,
} from '../../../shared/settings'

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const EXPORT_CSS_TEMPLATE = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #ffffff; color: #24292f; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', 'PingFang SC',
      'Hiragino Sans GB', 'Noto Sans CJK SC', sans-serif;
    font-size: 16px;
    line-height: 1.75;
  }
  .markdown-body { max-width: clamp(860px, 76vw, __CONTENT_MAX_WIDTH__px); margin: 0 auto; padding: 40px 24px; }
  .markdown-body h1, .markdown-body h2, .markdown-body h3,
  .markdown-body h4, .markdown-body h5, .markdown-body h6 {
    margin: 1.4em 0 0.6em;
    font-weight: 700;
    line-height: 1.3;
  }
  .markdown-body h1 { font-size: 2em; padding-bottom: 0.25em; border-bottom: 1px solid #e5e7eb; }
  .markdown-body h2 { font-size: 1.5em; padding-bottom: 0.2em; border-bottom: 1px solid #e5e7eb; }
  .markdown-body h3 { font-size: 1.25em; }
  .markdown-body p { margin: 0 0 0.85em; }
  .markdown-body strong { font-weight: 700; }
  .markdown-body em { font-style: italic; }
  .markdown-body a { color: #0969da; }
  .markdown-body blockquote {
    margin: 0 0 0.85em;
    padding: 0 1em;
    color: #57606a;
    border-left: 4px solid #d0d7de;
  }
  .markdown-body ul, .markdown-body ol { margin: 0 0 0.85em; padding-left: 1.6em; }
  .markdown-body hr { margin: 24px 0; border: none; border-top: 1px solid #e5e7eb; }
  .markdown-body table { width: 100%; margin: 16px 0; border-collapse: collapse; table-layout: auto; }
  .markdown-body th, .markdown-body td {
    padding: 8px 12px;
    vertical-align: top;
    border: 1px solid #cfd6de;
  }
  .markdown-body th { background: #f2f4f7; font-weight: 600; text-align: left; }
  .markdown-body pre {
    margin: 0 0 1em;
    padding: 12px 16px;
    overflow-x: auto;
    background: #f6f8fa;
    border-radius: 6px;
    font-family: Consolas, 'Courier New', monospace;
    font-size: 0.9em;
    line-height: 1.55;
  }
  .markdown-body code {
    padding: 0.15em 0.35em;
    background: #f6f8fa;
    border-radius: 4px;
    font-family: Consolas, 'Courier New', monospace;
    font-size: 0.9em;
  }
  .markdown-body pre code { padding: 0; background: transparent; }
  .markdown-body mark.hypora-highlight,
  .markdown-body mark.hypora-html-mark {
    padding: 0 1px;
    border-radius: 2px;
    background: #fff3a3;
    color: inherit;
  }
  .markdown-body u { text-decoration: underline; }
  .markdown-body sub, .markdown-body sup { font-size: 0.75em; line-height: 0; }
  .markdown-body kbd {
    padding: 0.1em 0.4em;
    border: 1px solid #d0d7de;
    border-radius: 4px;
    background: #f6f8fa;
    font-family: Consolas, 'Courier New', monospace;
    font-size: 0.85em;
  }
  .markdown-body details {
    margin: 0 0 1em;
    padding: 8px 14px;
    border: 1px solid #d0d7de;
    border-radius: 6px;
    background: #fafbfc;
  }
  .markdown-body details summary { cursor: pointer; font-weight: 600; }
  .markdown-body img { max-width: 100%; height: auto; }
  .markdown-body .mermaid-diagram,
  .markdown-body .plantuml-diagram {
    margin: 1em 0;
    padding: 12px 16px;
    overflow-x: auto;
    border: 1px solid #e5e7eb;
    border-radius: 6px;
    background: #ffffff;
    text-align: center;
  }
  .markdown-body .mermaid-diagram svg { max-width: 100%; height: auto; }
  .markdown-body .plantuml-diagram img {
    max-width: 100%;
    height: auto;
    display: block;
    margin: 0 auto;
  }
  .markdown-body .mermaid-error,
  .markdown-body .plantuml-error {
    margin: 1em 0;
    padding: 12px 16px;
    border: 1px solid #ffcecb;
    border-radius: 6px;
    background: #ffebe9;
    color: #cf222e;
    font-family: Consolas, 'Courier New', monospace;
    font-size: 0.9em;
    white-space: pre-wrap;
  }
  .markdown-body .math-block { margin: 1em 0; overflow-x: auto; }
  .markdown-body math[display='block'] { display: block; margin: 1em 0; }
  .markdown-body .image-placeholder {
    display: inline-block;
    padding: 2px 6px;
    border: 1px dashed #d0d7de;
    border-radius: 4px;
    background: #f6f8fa;
    color: #57606a;
    font-size: 0.9em;
  }
  .markdown-body .footnotes,
  .markdown-body section[data-footnotes] {
    margin-top: 2em;
    padding-top: 0.8em;
    border-top: 1px solid #e5e7eb;
    color: #57606a;
    font-size: 0.9em;
  }
  .markdown-body .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  .markdown-body sup a { color: #0969da; text-decoration: none; }
  .markdown-body .hljs-comment, .markdown-body .hljs-quote { color: #6e7781; font-style: italic; }
  .markdown-body .hljs-keyword, .markdown-body .hljs-selector-tag, .markdown-body .hljs-literal,
  .markdown-body .hljs-section, .markdown-body .hljs-doctag, .markdown-body .hljs-type,
  .markdown-body .hljs-name, .markdown-body .hljs-strong { color: #cf222e; }
  .markdown-body .hljs-string, .markdown-body .hljs-regexp, .markdown-body .hljs-attr,
  .markdown-body .hljs-attribute, .markdown-body .hljs-code, .markdown-body .hljs-selector-class,
  .markdown-body .hljs-selector-id, .markdown-body .hljs-template-tag,
  .markdown-body .hljs-template-variable { color: #0a3069; }
  .markdown-body .hljs-number, .markdown-body .hljs-variable, .markdown-body .hljs-symbol,
  .markdown-body .hljs-bullet, .markdown-body .hljs-built_in, .markdown-body .hljs-title {
    color: #8250df;
  }
  @page { size: A4; margin: 18mm 16mm; }
  @media print {
    body { background: #ffffff; }
    table, pre, .mermaid-diagram, .plantuml-diagram, details, blockquote, img, tr, th, td {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    h1, h2, h3, h4, h5, h6 { break-after: avoid; page-break-after: avoid; }
  }
`

export function buildExportCss(contentMaxWidth: number = EDITOR_CONTENT_WIDTH_DEFAULT): string {
  const width = clampEditorContentWidth(contentMaxWidth)
  return EXPORT_CSS_TEMPLATE.replace('__CONTENT_MAX_WIDTH__', String(width))
}

export const EXPORT_CSS = buildExportCss()

export function buildStandaloneHtml(input: {
  title: string
  bodyHtml: string
  contentMaxWidth?: number
}): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(input.title)}</title>
<style>${buildExportCss(input.contentMaxWidth)}</style>
</head>
<body>
<article class="markdown-body">
${input.bodyHtml}
</article>
</body>
</html>
`
}
