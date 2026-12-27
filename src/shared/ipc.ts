export type TextEncoding = 'utf8' | 'utf8-bom'
export type LineEnding = 'lf' | 'crlf'

export type DocumentSnapshot = { content: string; encoding: TextEncoding; lineEnding: LineEnding }

export type ReadDocumentResult =
  | ({ ok: true } & DocumentSnapshot)
  | { ok: false; code: 'not-found' | 'not-utf8' | 'io'; message: string }

export type WriteDocumentResult =
  | { ok: true; content: string }
  | { ok: false; code: 'io'; message: string }
  | { ok: false; code: 'conflict'; message: string; disk: DocumentSnapshot | null }

export type ExternalChange =
  | { kind: 'content'; filePath: string; content: string; encoding: TextEncoding; lineEnding: LineEnding }
  | { kind: 'deleted'; filePath: string }

export type MenuAction =
  | 'new'
  | 'newWindow'
  | 'open'
  | 'openFolder'
  | 'save'
  | 'saveAs'
  | 'closeTab'
  | 'find'
  | 'replace'
  | 'nextTab'
  | 'prevTab'
  | 'toggleAutoSave'
  | 'preferences'
  | 'formatBold'
  | 'formatItalic'
  | 'formatStrikethrough'
  | 'formatInlineCode'
  | 'formatHighlight'
  | 'formatLink'
  | 'clearFormat'
  | 'insertTable'
  | 'insertParagraph'
  | 'insertHeading1'
  | 'insertHeading2'
  | 'insertHeading3'
  | 'insertHeading4'
  | 'insertHeading5'
  | 'insertHeading6'
  | 'insertCodeBlock'
  | 'insertBlockquote'
  | 'insertBulletList'
  | 'insertOrderedList'
  | 'insertTaskList'
  | 'insertMathBlock'
  | 'insertInlineMath'
  | 'insertFootnote'
  | 'insertDetails'
  | 'insertImage'
  | 'insertHr'
  | 'themeLight'
  | 'themeDark'
  | 'themeSystem'
  | 'fontSizeIncrease'
  | 'fontSizeDecrease'
  | 'fontSizeReset'
  | 'toggleSourceMode'
  | 'toggleSidebar'
  | 'toggleFocusMode'
  | 'toggleTypewriterMode'
  | 'exportHtml'
  | 'exportPdf'
  | 'exportWord'
  | 'printDocument'
  | 'quickOpen'
  | 'searchVault'
  | 'about'

export type ExportFormat = 'html' | 'pdf'
export type ExportResult =
  | { canceled: true }
  | { ok: true; filePath: string }
  | { ok: false; message: string }
export type PrintResult = { canceled: true } | { ok: true } | { ok: false; message: string }
export type PlantUmlRenderResult =
  | { ok: true; svg: string }
  | { ok: false; message: string; kind: 'syntax' | 'runtime' }

export type RecoveryKind = 'file' | 'untitled'
export type RecoveryEntry = {
  id: string
  kind: RecoveryKind
  filePath: string | null
  title: string
  encoding: TextEncoding
  lineEnding: LineEnding
  updatedAt: number
  owner?: string
}
export type RecoveryContent = RecoveryEntry & { markdown: string }
export type RecoveryWritePayload = {
  kind: RecoveryKind
  filePath: string | null
  untitledId?: string
  title: string
  markdown: string
  encoding: TextEncoding
  lineEnding: LineEnding
}
export type RecoveryDeletePayload = { kind: RecoveryKind; filePath?: string | null; untitledId?: string }
export type PickDocumentResult = { canceled: true } | { canceled: false; filePath: string }
export type PickImagesResult = { canceled: true } | { canceled: false; filePaths: string[] }
export type PickSavePathResult = { canceled: true } | { canceled: false; filePath: string }
export type PickFolderResult =
  | { canceled: true }
  | { canceled: false; folderPath: string; lastFile: string | null }

export type VaultEntry = { name: string; path: string; type: 'dir' | 'file'; children?: VaultEntry[] }
export type VaultListing = { folderPath: string; entries: VaultEntry[] }
export type VaultMutationResult = { ok: true; path: string } | { ok: false; message: string }
export type VaultSearchMatch = { line: number; text: string; start: number; end: number }
export type VaultSearchFileResult = { filePath: string; matches: VaultSearchMatch[] }
export type VaultSearchResult =
  | { ok: true; files: VaultSearchFileResult[]; truncated: boolean }
  | { ok: false; message: string }
export type VersionEntry = { id: string; savedAt: number; size: number }
export type VersionListResult = { ok: true; versions: VersionEntry[] } | { ok: false; message: string }
export type VersionReadResult =
  | { ok: true; content: string; savedAt: number; encoding: TextEncoding; lineEnding: LineEnding }
  | { ok: false; message: string }
export type VersionRevealResult = { ok: true } | { ok: false; message: string }

export type ImageSaveResult = { ok: true; relativePath: string } | { ok: false; message: string }
export type RevealResult = { ok: true } | { ok: false; message: string }

export const IPC = {
  readDocument: 'document:read',
  writeDocument: 'document:write',
  externalChanged: 'document:external-changed',
  clearCurrentDocument: 'document:clear-current',
  unwatchDocument: 'document:unwatch',
  activateDocument: 'document:activate',
  revealDocument: 'document:reveal',
  openExternal: 'shell:open-external',
  saveImage: 'image:save',
  importImage: 'image:import',
  pickDocument: 'dialog:pick-document',
  pickImages: 'dialog:pick-images',
  pickSavePath: 'dialog:pick-save-path',
  pickFolder: 'dialog:pick-folder',
  listVault: 'vault:list',
  vaultChanged: 'vault:changed',
  searchVault: 'vault:search',
  createVaultNote: 'vault:create-note',
  renameVaultEntry: 'vault:rename-entry',
  deleteVaultEntry: 'vault:delete-entry',
  moveVaultEntry: 'vault:move-entry',
  menu: 'app:menu',
  openRecent: 'app:open-recent',
  newWindow: 'window:new',
  getAppVersion: 'app:get-version',
  getSettings: 'settings:get',
  updateSettings: 'settings:update',
  settingsChanged: 'settings:changed',
  exportDocument: 'export:document',
  exportDocx: 'export:docx',
  printDocument: 'export:print',
  writeRecovery: 'recovery:write',
  deleteRecovery: 'recovery:delete',
  listRecoveries: 'recovery:list',
  readRecovery: 'recovery:read',
  discardRecovery: 'recovery:discard',
  listVersions: 'versions:list',
  readVersion: 'versions:read',
  revealVersion: 'versions:reveal',
  renderPlantUml: 'plantuml:render',
} as const
