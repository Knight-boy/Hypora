/// <reference types="vite/client" />

import type {
  LineEnding,
  ReadDocumentResult,
  TextEncoding,
  WriteDocumentResult,
} from '../../shared/ipc'

declare global {
  interface Window {
    hypora: {
      readDocument(filePath: string): Promise<ReadDocumentResult>
      writeDocument(
        filePath: string,
        content: string,
        options: { encoding: TextEncoding; lineEnding: LineEnding },
      ): Promise<WriteDocumentResult>
    }
  }
}

export {}
