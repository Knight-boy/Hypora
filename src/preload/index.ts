import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type { LineEnding, ReadDocumentResult, TextEncoding, WriteDocumentResult } from '../shared/ipc'

contextBridge.exposeInMainWorld('hypora', {
  readDocument: (filePath: string): Promise<ReadDocumentResult> =>
    ipcRenderer.invoke(IPC.readDocument, filePath),
  writeDocument: (
    filePath: string,
    content: string,
    options: { encoding: TextEncoding; lineEnding: LineEnding },
  ): Promise<WriteDocumentResult> => ipcRenderer.invoke(IPC.writeDocument, filePath, content, options),
})
