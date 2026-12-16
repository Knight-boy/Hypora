export type FrontMatterSplit = { frontMatter: string | null; body: string }

export function splitFrontMatter(markdown: string): FrontMatterSplit {
  const lines = markdown.split('\n')
  if (lines.length < 2 || lines[0].trim() !== '---') {
    return { frontMatter: null, body: markdown }
  }
  let end = -1
  for (let index = 1; index < lines.length; index += 1) {
    const trimmed = lines[index].trim()
    if (trimmed === '---' || trimmed === '...') {
      end = index
      break
    }
  }
  if (end === -1) return { frontMatter: null, body: markdown }
  const frontMatter = lines.slice(0, end + 1).join('\n') + (end < lines.length - 1 ? '\n' : '')
  const body = lines.slice(end + 1).join('\n')
  return { frontMatter, body }
}

export function joinFrontMatter(frontMatter: string | null, body: string): string {
  return frontMatter === null ? body : frontMatter + body
}
