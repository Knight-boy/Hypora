/// <reference types="vite/client" />

import type { Settings } from '../../shared/settings'
import type { DocxModel } from '../../shared/docx'
import type {
  ExportFormat,
  ExportResult,
  ExternalChange,
  ImageSaveResult,
  LineEnding,
  MenuAction,
  PickDocumentResult,
  PickFolderResult,
  PickImagesResult,
  PickSavePathResult,
  PlantUmlRenderResult,
  PrintResult,
  ReadDocumentResult,
  RecoveryContent,
  RecoveryDeletePayload,
  RecoveryEntry,
  RecoveryWritePayload,
  RevealResult,
  TextEncoding,
  VaultListing,
  VaultMutationResult,
  VaultSearchResult,
  VersionListResult,
  VersionReadResult,
  VersionRevealResult,
  WriteDocumentResult,
} from '../../shared/ipc'

declare global {
  interface Window {
    hypora: {
      initialFile: string | null
      pendingAssetsDir: string | null
      isPrimaryWindow: boolean
      newWindow(): Promise<void>
      getAppVersion(): Promise<string>
      readDocument(filePath: string): Promise<ReadDocumentResult>
      writeDocument(
        filePath: string,
        content: string,
        options: { encoding: TextEncoding; lineEnding: LineEnding },
        expectedContent?: string | null,
      ): Promise<WriteDocumentResult>
      clearCurrentDocument(): Promise<void>
      unwatchDocument(filePath: string): Promise<void>
      activateDocument(filePath: string | null): Promise<void>
      revealDocument(filePath: string): Promise<RevealResult>
      openExternal(url: string): Promise<boolean>
      saveImage(data: ArrayBuffer, extension: string): Promise<ImageSaveResult>
      importImage(filePath: string): Promise<ImageSaveResult>
      getPathForFile(file: File): string
      pickDocument(): Promise<PickDocumentResult>
      pickImages(): Promise<PickImagesResult>
      pickSavePath(defaultName: string, directory?: string): Promise<PickSavePathResult>
      pickFolder(): Promise<PickFolderResult>
      listVault(): Promise<VaultListing | null>
      searchVault(query: string): Promise<VaultSearchResult>
      createVaultNote(dirPath: string, name: string): Promise<VaultMutationResult>
      renameVaultEntry(entryPath: string, newName: string): Promise<VaultMutationResult>
      deleteVaultEntry(entryPath: string): Promise<VaultMutationResult>
      moveVaultEntry(entryPath: string, targetDir: string): Promise<VaultMutationResult>
      onVaultChanged(callback: (folderPath: string) => void): () => void
      onExternalChanged(callback: (change: ExternalChange) => void): () => void
      onMenu(callback: (action: MenuAction) => void): () => void
      onOpenRecent(callback: (filePath: string) => void): () => void
      getSettings(): Promise<Settings>
      updateSettings(patch: Partial<Settings>): Promise<Settings>
      onSettingsChanged(callback: (settings: Settings) => void): () => void
      exportDocument(
        format: ExportFormat,
        html: string,
        defaultName: string,
        directory?: string,
      ): Promise<ExportResult>
      exportDocx(model: DocxModel, defaultName: string, directory?: string): Promise<ExportResult>
      printDocument(html: string): Promise<PrintResult>
      renderPlantUml(source: string): Promise<PlantUmlRenderResult>
      writeRecovery(payload: RecoveryWritePayload): Promise<boolean>
      deleteRecovery(payload: RecoveryDeletePayload): Promise<void>
      listRecoveries(): Promise<RecoveryEntry[]>
      readRecovery(id: string): Promise<RecoveryContent | null>
      discardRecovery(id: string): Promise<void>
      listVersions(filePath: string): Promise<VersionListResult>
      readVersion(filePath: string, id: string): Promise<VersionReadResult>
      revealVersion(filePath: string, id: string): Promise<VersionRevealResult>
    }
  }
}

export {}
