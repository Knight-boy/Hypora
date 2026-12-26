import { app } from 'electron'
import { registerAppInfoIpc } from './appInfo'
import { registerDialogIpc } from './dialogs'
import { registerDocumentIpc } from './documents'
import { registerExportIpc } from './export'
import { registerImageIpc, registerImageScheme } from './images'
import { registerLinkIpc } from './links'
import { installApplicationMenu } from './menu'
import { registerPlantUmlIpc } from './plantuml'
import { registerRecoveryIpc } from './recovery'
import { flushSettings, registerSettingsIpc } from './settings'
import { registerVaultIpc } from './vault'
import { registerVersionIpc } from './versions'
import { createAppWindow, registerNewWindowIpc } from './windows'
import { flushPendingBounds } from './windowBounds'

registerImageScheme()

function initialFileFromArgv(argv: string[]): string | null {
  const args = argv.slice(process.defaultApp ? 2 : 1)
  return args.find((arg) => arg.length > 0 && !arg.startsWith('-')) ?? null
}

app.whenReady().then(() => {
  registerDocumentIpc()
  registerAppInfoIpc()
  registerDialogIpc()
  registerImageIpc()
  registerSettingsIpc()
  registerVaultIpc()
  registerExportIpc()
  registerRecoveryIpc()
  registerVersionIpc()
  registerPlantUmlIpc()
  registerLinkIpc()
  registerNewWindowIpc()
  installApplicationMenu()
  createAppWindow({ isPrimary: true, initialFile: initialFileFromArgv(process.argv) })
})

app.on('window-all-closed', () => {
  // 先等窗口位置那次设置更新完成，再冲刷防抖中的设置写入，最后退出。
  void flushPendingBounds()
    .then(() => flushSettings())
    .catch((error: unknown) => console.error('[Hypora] 退出前保存设置失败', error))
    .finally(() => {
      app.quit()
    })
})
