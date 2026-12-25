// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { renderExportBody, type ExportAssets } from '../../src/renderer/src/export/markdownToHtml'
import { buildStandaloneHtml, escapeHtml } from '../../src/renderer/src/export/standaloneHtml'

const stubAssets: ExportAssets = {
  resolveImage: async (src) =>
    src === 'assets/a.png' ? 'data:image/png;base64,AAAA' : null,
  renderMermaid: async (source) =>
    source.includes('bad')
      ? { ok: false, message: 'Parse error' }
      : { ok: true, svg: '<svg id="m"></svg>' },
  renderPlantUml: async (source) =>
    source.includes('bad')
      ? { ok: false, kind: 'syntax', message: 'Parse error' }
      : { ok: true, svg: '<svg id="p"><text>中文</text></svg>' },
}

test('导出正文：标题、行内格式、列表、引用、表格、分割线', async () => {
  const html = await renderExportBody(
    '# 标题\n\n段落**粗体**、~~删~~、`code`、[链接](https://example.com)\n\n> 引用\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- 项\n\n---\n',
    stubAssets,
  )
  expect(html).toContain('<h1>标题</h1>')
  expect(html).toContain('<strong>粗体</strong>')
  expect(html).toContain('<del>删</del>')
  expect(html).toContain('<code>code</code>')
  expect(html).toContain('<a href="https://example.com">链接</a>')
  expect(html).toContain('<blockquote>')
  expect(html).toContain('<table>')
  expect(html).toContain('<td>1</td>')
  expect(html).toContain('<li>项</li>')
  expect(html).toContain('<hr>')
})

test('导出正文：高亮、白名单内嵌 HTML 与 details 展开', async () => {
  const html = await renderExportBody(
    '==高亮==、<u>下</u>、H<sub>2</sub>O、x<sup>2</sup>、<kbd>Ctrl</kbd>、<mark>记</mark>、第一行<br>第二行\n\n<details>\n<summary>点击展开</summary>\n\n折叠内容\n\n</details>\n',
    stubAssets,
  )
  expect(html).toContain('<mark class="hypora-highlight">高亮</mark>')
  expect(html).toContain('<u>下</u>')
  expect(html).toContain('H<sub>2</sub>O')
  expect(html).toContain('x<sup>2</sup>')
  expect(html).toContain('<kbd>Ctrl</kbd>')
  expect(html).toContain('<mark class="hypora-html-mark">记</mark>')
  expect(html).toContain('<br>')
  expect(html).toContain('<details open>')
  expect(html).toContain('<summary>点击展开</summary>')
  expect(html).toContain('折叠内容')
})

test('导出正文：CJK 相邻的粗体与行内代码正常解析', async () => {
  const html = await renderExportBody(
    '- **`tree`**以树状图的形式列出目录的组织形式; **粗体**中文\n',
    stubAssets,
  )
  expect(html).toContain('<strong><code>tree</code></strong>以树状图的形式列出目录的组织形式')
  expect(html).toContain('<strong>粗体</strong>中文')
  expect(html).not.toContain('**')
})

test('导出正文：代码块按语言高亮，未知语言不抛错', async () => {
  const html = await renderExportBody('```js\nconst x = 1\n```\n\n```foo\n未知内容\n```\n', stubAssets)
  expect(html).toContain('<pre><code class="hljs language-js">')
  expect(html).toContain('hljs-keyword')
  expect(html).toContain('const')
  expect(html).toContain('未知内容')
})

test('导出正文：公式转 MathML，Mermaid 转 SVG 或错误文本，图片内嵌或占位', async () => {
  const html = await renderExportBody(
    '行内 $a^2$ 结束。\n\n$$\nE = mc^2\n$$\n\n```mermaid\ngraph TD\n  A --> B\n```\n\n```mermaid\nbad graph\n```\n\n![图](assets/a.png)\n\n![缺](assets/missing.png)\n',
    stubAssets,
  )
  expect(html).toContain('<math')
  expect(html).toMatch(/<math[^>]*display="block"/)
  expect(html).toContain('<div class="mermaid-diagram"><svg id="m"></svg></div>')
  expect(html).toContain('Mermaid 渲染失败：Parse error')
  expect(html).toContain('<img src="data:image/png;base64,AAAA" alt="图"')
  expect(html).not.toContain('<img src="assets/missing.png"')
  expect(html).toContain('image-placeholder')
  expect(html).toContain('assets/missing.png')
})

test('导出正文：PlantUML 转自包含 SVG 图片或错误文本', async () => {
  const html = await renderExportBody(
    '```plantuml\n@startuml\nAlice -> 张三 : 你好\n@enduml\n```\n\n```plantuml\nbad\n```\n',
    stubAssets,
  )
  expect(html).toContain('<div class="plantuml-diagram"><img src="data:image/svg+xml;base64,')
  expect(html).toContain('alt="PlantUML 图表"')
  const match = /<img src="data:image\/svg\+xml;base64,([^"]+)" alt="PlantUML 图表">/.exec(html)
  expect(match).not.toBeNull()
  const svg = Buffer.from(match![1], 'base64').toString('utf8')
  expect(svg).toBe('<svg id="p"><text>中文</text></svg>')
  expect(svg).toContain('中文')
  expect(html).toContain('<pre class="plantuml-error">PlantUML 渲染失败：Parse error</pre>')
})

test('导出正文：原生 HTML 经过净化，script/style 被丢弃，白名单仍渲染', async () => {
  const html = await renderExportBody(
    '<script>alert(1)</script>\n\n<style>body{color:red}</style>\n\n<div onclick="x">块</div>\n\n<img src=x onerror="alert(2)">\n\n<u>安全</u>\n',
    stubAssets,
  )
  expect(html).not.toMatch(/<script|<style/i)
  expect(html).toContain('<div>块</div>')
  expect(html).toContain('<span class="image-placeholder">x</span>')
  expect(html).not.toMatch(/<[^>]*\son[a-z]+\s*=/i)
  expect(html).not.toContain('alert(1)')
  expect(html).not.toContain('color:red')
  expect(html).toContain('<u>安全</u>')
})

test('导出正文：原生 HTML 中的图片内嵌为 data URL 或占位', async () => {
  const html = await renderExportBody(
    '<p>图 <img src="assets/a.png" alt="图"> 与 <img src="assets/missing.png" alt="缺"></p>\n',
    stubAssets,
  )
  expect(html).toContain('<img src="data:image/png;base64,AAAA" alt="图">')
  expect(html).not.toContain('src="assets/missing.png"')
  expect(html).toContain('image-placeholder')
  expect(html).toContain('缺（assets/missing.png）')
})

test('导出正文：原生 HTML 的标签、属性和嵌套 Markdown 一并渲染', async () => {
  const html = await renderExportBody(
    '<div align="center">居中</div>\n\n前文 <span style="color:red" onclick="x">红字 **粗体**</span> 后文\n\n<a href="javascript:alert(1)">危险链接</a>\n',
    stubAssets,
  )
  expect(html).toContain('<div align="center">居中</div>')
  expect(html).toContain('<span style="color:red">红字 <strong>粗体</strong></span>')
  expect(html).not.toContain('onclick')
  expect(html).not.toContain('javascript:')
  expect(html).toContain('危险链接')
})

test('导出正文：脚注编号引用并把定义放在文末', async () => {
  const html = await renderExportBody('正文引用[^a]。\n\n[^a]: 脚注甲的内容\n', stubAssets)
  expect(html).toMatch(/<sup[^>]*>.*1.*<\/sup>/s)
  expect(html).toContain('脚注甲的内容')
  expect(html.indexOf('脚注甲的内容')).toBeGreaterThan(html.indexOf('正文引用'))
})

test('独立 HTML 文档：标题转义、样式内嵌与打印分页规则', () => {
  const html = buildStandaloneHtml({ title: 'A <B>', bodyHtml: '<p>x</p>' })
  expect(html.startsWith('<!doctype html>')).toBe(true)
  expect(html).toContain('<title>A &lt;B&gt;</title>')
  expect(html).toContain('<style>')
  expect(html).toContain('<article class="markdown-body">')
  expect(html).toContain('@media print')
  expect(html).toContain('break-inside: avoid')
  expect(html).toContain('.mermaid-diagram')
  expect(html).toContain('.plantuml-diagram')
  expect(html).toContain('.plantuml-error')
  expect(html).toContain('clamp(860px, 76vw, 1600px)')
  expect(buildStandaloneHtml({ title: 'x', bodyHtml: '<p>x</p>', contentMaxWidth: 1200 })).toContain(
    'clamp(860px, 76vw, 1200px)',
  )
  expect(html).toContain('@page')
  expect(escapeHtml(`<a href="x">&'`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;')
})

test('导出正文：危险链接协议被清除，安全链接保留', async () => {
  const html = await renderExportBody(
    '[a](javascript:alert(1)) [b](vbscript:msgbox(1)) [c](data:text/html,x) [r][ref] [d](https://example.com) [e](mailto:a@b.c)\n\n[ref]: javascript:alert(2)\n',
    stubAssets,
  )
  expect(html).not.toMatch(/javascript:|vbscript:|data:text\/html/i)
  expect(html).toContain('href="https://example.com"')
  expect(html).toContain('href="mailto:a@b.c"')
  expect(html).toContain('r')
})

test('导出正文：引用式图片同样内嵌为 data URL', async () => {
  const html = await renderExportBody('![图][pic]\n\n[pic]: assets/a.png\n', stubAssets)
  expect(html).toContain('<img src="data:image/png;base64,AAAA" alt="图"')
  expect(html).not.toContain('src="assets/a.png"')
})
