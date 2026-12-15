/// <reference types="vite/client" />

import type { Settings } from '../../shared/settings'
import type {
  LineEnding,
  MenuAction,
  PickDocumentResult,
  PickSavePathResult,
  ReadDocumentResult,
  TextEncoding,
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
      onMenu(callback: (action: MenuAction) => void): () => void
      getSettings(): Promise<Settings>
      updateSettings(patch: Partial<Settings>): Promise<Settings>
    }
  }
}

export {}
