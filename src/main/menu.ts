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
          label: '快速打开…',
          accelerator: 'CommandOrControl+P',
          click: () => sendMenuAction(win, 'quickOpen'),
        },
        {
          label: '保存',
          accelerator: 'CommandOrControl+S',
          click: () => sendMenuAction(win, 'save'),
        },
        {
          label: '关闭标签页',
          accelerator: 'CommandOrControl+W',
          click: () => sendMenuAction(win, 'closeTab'),
        },
        { type: 'separator' },
        {
          label: '导出为 HTML…',
          id: 'export-html',
          click: () => sendMenuAction(win, 'exportHtml'),
        },
        {
          label: '导出为 PDF…',
          id: 'export-pdf',
          click: () => sendMenuAction(win, 'exportPdf'),
        },
        {
          label: '导出为 Word…',
          id: 'export-word',
          click: () => sendMenuAction(win, 'exportWord'),
        },
        {
          label: '打印…',
          id: 'print-document',
          accelerator: 'CommandOrControl+Shift+P',
          click: () => sendMenuAction(win, 'printDocument'),
        },
        { type: 'separator' },
        {
          label: '自动保存',
          id: 'toggle-autosave',
          type: 'checkbox',
          checked: true,
          click: () => sendMenuAction(win, 'toggleAutoSave'),
        },
        { type: 'separator' },
        {
          label: '首选项…',
          id: 'preferences',
          accelerator: 'CommandOrControl+,',
          click: () => sendMenuAction(win, 'preferences'),
        },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
        { type: 'separator' },
        {
          label: '查找',
          accelerator: 'CommandOrControl+F',
          click: () => sendMenuAction(win, 'find'),
        },
        {
          label: '替换',
          accelerator: 'CommandOrControl+H',
          click: () => sendMenuAction(win, 'replace'),
        },
        {
          label: '在文件夹中搜索…',
          accelerator: 'CommandOrControl+Shift+F',
          click: () => sendMenuAction(win, 'searchVault'),
        },
      ],
    },
    {
      label: '插入',
      submenu: [
        {
          label: '段落',
          id: 'insert-paragraph',
          click: () => sendMenuAction(win, 'insertParagraph'),
        },
        {
          label: '代码块',
          id: 'insert-code-block',
          click: () => sendMenuAction(win, 'insertCodeBlock'),
        },
        {
          label: '引用',
          id: 'insert-blockquote',
          click: () => sendMenuAction(win, 'insertBlockquote'),
        },
        {
          label: '无序列表',
          id: 'insert-bullet-list',
          click: () => sendMenuAction(win, 'insertBulletList'),
        },
        {
          label: '有序列表',
          id: 'insert-ordered-list',
          click: () => sendMenuAction(win, 'insertOrderedList'),
        },
        {
          label: '任务列表',
          id: 'insert-task-list',
          click: () => sendMenuAction(win, 'insertTaskList'),
        },
        {
          label: '公式块',
          id: 'insert-math-block',
          click: () => sendMenuAction(win, 'insertMathBlock'),
        },
        {
          label: '分隔线',
          id: 'insert-hr',
          click: () => sendMenuAction(win, 'insertHr'),
        },
        { type: 'separator' },
        {
          label: '表格…',
          id: 'insert-table',
          click: () => sendMenuAction(win, 'insertTable'),
        },
      ],
    },
    {
      label: '视图',
      submenu: [
        {
          label: '源码模式',
          id: 'toggle-source-mode',
          type: 'checkbox',
          checked: false,
          accelerator: 'CommandOrControl+/',
          click: () => sendMenuAction(win, 'toggleSourceMode'),
        },
        {
          label: '显示侧边栏',
          id: 'toggle-sidebar',
          type: 'checkbox',
          checked: true,
          accelerator: 'CommandOrControl+Shift+L',
          click: () => sendMenuAction(win, 'toggleSidebar'),
        },
        { type: 'separator' },
        {
          label: '主题',
          submenu: [
            {
              label: '浅色',
              type: 'radio',
              id: 'theme-light',
              click: () => sendMenuAction(win, 'themeLight'),
            },
            {
              label: '深色',
              type: 'radio',
              id: 'theme-dark',
              click: () => sendMenuAction(win, 'themeDark'),
            },
            {
              label: '跟随系统',
              type: 'radio',
              id: 'theme-system',
              click: () => sendMenuAction(win, 'themeSystem'),
            },
          ],
        },
        {
          label: '字号',
          submenu: [
            {
              label: '增大字号',
              id: 'font-increase',
              click: () => sendMenuAction(win, 'fontSizeIncrease'),
            },
            {
              label: '减小字号',
              id: 'font-decrease',
              click: () => sendMenuAction(win, 'fontSizeDecrease'),
            },
            {
              label: '恢复默认字号',
              id: 'font-reset',
              click: () => sendMenuAction(win, 'fontSizeReset'),
            },
          ],
        },
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
