export type SettingsGate = {
  nextVersion: () => number
  isCurrent: (version: number) => boolean
}

// 渲染进程会连续发送设置更新；迟到的旧响应不能覆盖用户更新的本地状态。
export function createSettingsGate(): SettingsGate {
  let latest = 0
  return {
    nextVersion(): number {
      latest += 1
      return latest
    },
    isCurrent(version: number): boolean {
      return version === latest
    },
  }
}
