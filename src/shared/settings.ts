export type Settings = { recentDocuments: string[] }

export const DEFAULT_SETTINGS: Settings = { recentDocuments: [] }

const MAX_RECENT_DOCUMENTS = 10

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

export function addRecentDocument(settings: Settings, filePath: string): Settings {
  const recentDocuments = [filePath]
  for (const item of settings.recentDocuments) {
    if (!recentDocuments.includes(item)) recentDocuments.push(item)
  }
  return { ...settings, recentDocuments: recentDocuments.slice(0, MAX_RECENT_DOCUMENTS) }
}

// 合并来自 settings.json 或 updateSettings 的不可信数据：只接受已知字段的合法值，其余保持原值。
export function mergeSettings(base: Settings, patch: unknown): Settings {
  const merged: Settings = {
    ...DEFAULT_SETTINGS,
    ...base,
    recentDocuments: [...base.recentDocuments],
  }
  if (typeof patch !== 'object' || patch === null) return merged
  const { recentDocuments } = patch as Record<string, unknown>
  if (isStringArray(recentDocuments)) merged.recentDocuments = [...recentDocuments]
  return merged
}
