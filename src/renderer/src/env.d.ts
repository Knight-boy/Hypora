/// <reference types="vite/client" />

import type { Settings } from '../../shared/settings'
import type {
  ExternalChange,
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
      readDocument(filePath: string): Promise<ReadDocumentResult>
      writeDocument(
        filePath: string,
        content: string,
        options: { encoding: TextEncoding; lineEnding: LineEnding },
      ): Promise<WriteDocumentResult>
      pickDocument(): Promise<PickDocumentResult>
      pickSavePath(defaultName: string, directory?: string): Promise<PickSavePathResult>
      pickFolder(): Promise<PickFolderResult>
      listVault(): Promise<VaultListing | null>
      onVaultChanged(callback: (folderPath: string) => void): () => void
      onExternalChanged(callback: (change: ExternalChange) => void): () => void
      onMenu(callback: (action: MenuAction) => void): () => void
      getSettings(): Promise<Settings>
      updateSettings(patch: Partial<Settings>): Promise<Settings>
    }
  }
}

export {}
