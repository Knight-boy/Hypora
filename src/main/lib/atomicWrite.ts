import { randomUUID } from 'node:crypto'
import { mkdir, open, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { renameWithRetry } from './renameWithRetry'

export async function writeFileAtomic(filePath: string, content: string | Uint8Array): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`
  let handle: Awaited<ReturnType<typeof open>> | null = null
  try {
    handle = await open(tempPath, 'w')
    if (typeof content === 'string') await handle.writeFile(content, 'utf8')
    else await handle.writeFile(content)
    // 先把数据刷到磁盘再重命名，避免断电后留下空文件或旧内容。
    await handle.sync()
    await handle.close()
    handle = null
    await renameWithRetry(tempPath, filePath)
  } catch (error) {
    if (handle !== null) await handle.close().catch(() => undefined)
    await unlink(tempPath).catch(() => undefined)
    throw error
  }
}
