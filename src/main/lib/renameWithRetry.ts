import { rename } from 'node:fs/promises'

// Windows 上杀毒软件、索引器或其它程序短暂占用目标文件时，rename 会返回这些错误；稍后重试即可成功。
const RETRYABLE_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])
const RETRY_DELAYS_MS = [25, 50, 100, 200]

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (code === undefined || !RETRYABLE_CODES.has(code) || attempt >= RETRY_DELAYS_MS.length) throw error
      await delay(RETRY_DELAYS_MS[attempt])
    }
  }
}
