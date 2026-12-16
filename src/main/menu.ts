import { BrowserWindow, Menu } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { IPC } from '../shared/ipc'
import type { MenuAction } from '../shared/ipc'

function sendMenuAction(win: BrowserWindow, action: MenuAction): void {
  const target = BrowserWindow.getFocusedWindow() ?? win
  target.webContents.send(IPC.menu, action)
}

export function installMenu(win: BrowserWindow): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [
        {
          label: '新建',
          accelerator: 'CommandOrControl+N',
          click: () => sendMenuAction(win, 'new'),
        },
        {
          label: '打开',
          accelerator: 'CommandOrControl+O',
          click: () => sendMenuAction(win, 'open'),
        },
        {
          label: '打开文件夹',
          accelerator: 'CommandOrControl+Shift+O',
          click: () => sendMenuAction(win, 'openFolder'),
        },
        {
          label: '保存',
          accelerator: 'CommandOrControl+S',
          click: () => sendMenuAction(win, 'save'),
        },
        { type: 'separator' },
        {
          label: '自动保存',
          id: 'toggle-autosave',
          type: 'checkbox',
          checked: true,
          click: () => sendMenuAction(win, 'toggleAutoSave'),
        },
      ],
    },
    {
      label: '插入',
      submenu: [
        {
          label: '表格',
          id: 'insert-table',
          click: () => sendMenuAction(win, 'insertTable'),
        },
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
