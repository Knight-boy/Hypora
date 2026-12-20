import type { LineEnding, ReadDocumentResult, TextEncoding } from '../../../shared/ipc'

export type RestoredDocument = {
  filePath: string
  content: string
  encoding: TextEncoding
  lineEnding: LineEnding
}

export async function loadSessionDocuments(
  filePaths: readonly string[],
  read: (filePath: string) => Promise<ReadDocumentResult>,
): Promise<RestoredDocument[]> {
  const seen = new Set<string>()
  const uniquePaths: string[] = []
  for (const filePath of filePaths) {
    const key = filePath.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    uniquePaths.push(filePath)
  }
  const loaded = await Promise.all(
    uniquePaths.map(async (filePath): Promise<RestoredDocument | null> => {
      try {
        const result = await read(filePath)
        if (!result.ok) return null
        return {
          filePath,
          content: result.content,
          encoding: result.encoding,
          lineEnding: result.lineEnding,
        }
      } catch {
        return null
      }
    }),
  )
  return loaded.filter((item): item is RestoredDocument => item !== null)
}
