import type { PrintResult } from '../../shared/ipc'

// Electron 在 Windows 上返回 "Print job canceled"，macOS/Linux 上可能是 "cancelled"。
const CANCELED = /cancell?ed/i

export function printResult(success: boolean, failureReason?: string): PrintResult {
  if (success) return { ok: true }
  const reason = (failureReason ?? '').trim()
  if (CANCELED.test(reason)) return { canceled: true }
  return { ok: false, message: reason || '未知错误' }
}
