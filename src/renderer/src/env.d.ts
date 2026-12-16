/// <reference types="vite/client" />

import type { Settings } from '../../shared/settings'
import type {
  ExportFormat,
  ExportResult,
  ExternalChange,
  ImageSaveResult,
  LineEnding,
  MenuAction,
  PickDocumentResult,
  PickFolderResult,
  PickSavePathResult,
  ReadDocumentResult,
  TextEncoding,
  VaultListing,
  WriteDocumentResult,
} from '../../shared/ipc'

declare global {
  interface Window {
    hypora: {
      initialFile: string | null
      pendingAssetsDir: string | null
      readDocument(filePath: string): Promise<ReadDocumentResult>
      writeDocument(
        filePath: string,
        content: string,
        options: { encoding: TextEncoding; lineEnding: LineEnding },
      ): Promise<WriteDocumentResult>
      clearCurrentDocument(): Promise<void>
      saveImage(data: ArrayBuffer, extension: string): Promise<ImageSaveResult>
      importImage(filePath: string): Promise<ImageSaveResult>
      getPathForFile(file: File): string
      pickDocument(): Promise<PickDocumentResult>
      pickSavePath(defaultName: string, directory?: string): Promise<PickSavePathResult>
      pickFolder(): Promise<PickFolderResult>
      listVault(): Promise<VaultListing | null>
      onVaultChanged(callback: (folderPath: string) => void): () => void
      onExternalChanged(callback: (change: ExternalChange) => void): () => void
      onMenu(callback: (action: MenuAction) => void): () => void
      getSettings(): Promise<Settings>
      updateSettings(patch: Partial<Settings>): Promise<Settings>
      exportDocument(
        format: ExportFormat,
        html: string,
        defaultName: string,
        directory?: string,
      ): Promise<ExportResult>
    }
  }
}

export {}
