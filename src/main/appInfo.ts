import { ipcMain } from 'electron'
import packageJson from '../../package.json'
import { IPC } from '../shared/ipc'

export function registerAppInfoIpc(): void {
  // 开发和 e2e 直接以入口文件启动 Electron 时 app.getVersion() 会回退到 Electron 版本，
  // 因此统一以随应用打包的 package.json 版本号为准。
  ipcMain.handle(IPC.getAppVersion, (): string => packageJson.version)
}
