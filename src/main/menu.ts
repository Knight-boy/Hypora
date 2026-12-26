import { BrowserWindow, Menu } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { IPC } from '../shared/ipc'
import type { MenuAction } from '../shared/ipc'

function sendMenuAction(action: MenuAction): void {
  const target = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  if (!target || target.isDestroyed()) return
  target.webContents.send(IPC.menu, action)
}

export function installApplicationMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [
        {
          label: '新建',
          accelerator: 'CommandOrControl+N',
          click: () => sendMenuAction('new'),
        },
        {
          label: '新建窗口',
          id: 'new-window',
          accelerator: 'CommandOrControl+Shift+N',
          click: () => sendMenuAction('newWindow'),
        },
        {
          label: '打开',
          accelerator: 'CommandOrControl+O',
          click: () => sendMenuAction('open'),
        },
        {
          label: '打开文件夹',
          accelerator: 'CommandOrControl+Shift+O',
          click: () => sendMenuAction('openFolder'),
        },
        {
          label: '快速打开…',
          accelerator: 'CommandOrControl+P',
          click: () => sendMenuAction('quickOpen'),
        },
        {
          label: '保存',
          accelerator: 'CommandOrControl+S',
          click: () => sendMenuAction('save'),
        },
        {
          label: '关闭标签页',
          accelerator: 'CommandOrControl+W',
          click: () => sendMenuAction('closeTab'),
        },
        { type: 'separator' },
        {
          label: '导出为 HTML…',
          id: 'export-html',
          click: () => sendMenuAction('exportHtml'),
        },
        {
          label: '导出为 PDF…',
          id: 'export-pdf',
          click: () => sendMenuAction('exportPdf'),
        },
        {
          label: '导出为 Word…',
          id: 'export-word',
          click: () => sendMenuAction('exportWord'),
        },
        {
          label: '打印…',
          id: 'print-document',
          accelerator: 'CommandOrControl+Shift+P',
          click: () => sendMenuAction('printDocument'),
        },
        { type: 'separator' },
        {
          label: '自动保存',
          id: 'toggle-autosave',
          type: 'checkbox',
          checked: true,
          click: () => sendMenuAction('toggleAutoSave'),
        },
        { type: 'separator' },
        {
          label: '首选项…',
          id: 'preferences',
          accelerator: 'CommandOrControl+,',
          click: () => sendMenuAction('preferences'),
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
          click: () => sendMenuAction('find'),
        },
        {
          label: '替换',
          accelerator: 'CommandOrControl+H',
          click: () => sendMenuAction('replace'),
        },
        {
          label: '在文件夹中搜索…',
          accelerator: 'CommandOrControl+Shift+F',
          click: () => sendMenuAction('searchVault'),
        },
      ],
    },
    {
      label: '插入',
      submenu: [
        {
          label: '段落',
          id: 'insert-paragraph',
          click: () => sendMenuAction('insertParagraph'),
        },
        {
          label: '一级标题',
          id: 'insert-heading-1',
          click: () => sendMenuAction('insertHeading1'),
        },
        {
          label: '二级标题',
          id: 'insert-heading-2',
          click: () => sendMenuAction('insertHeading2'),
        },
        {
          label: '三级标题',
          id: 'insert-heading-3',
          click: () => sendMenuAction('insertHeading3'),
        },
        {
          label: '四级标题',
          id: 'insert-heading-4',
          click: () => sendMenuAction('insertHeading4'),
        },
        {
          label: '五级标题',
          id: 'insert-heading-5',
          click: () => sendMenuAction('insertHeading5'),
        },
        {
          label: '六级标题',
          id: 'insert-heading-6',
          click: () => sendMenuAction('insertHeading6'),
        },
        {
          label: '代码块',
          id: 'insert-code-block',
          click: () => sendMenuAction('insertCodeBlock'),
        },
        {
          label: '引用',
          id: 'insert-blockquote',
          click: () => sendMenuAction('insertBlockquote'),
        },
        {
          label: '无序列表',
          id: 'insert-bullet-list',
          click: () => sendMenuAction('insertBulletList'),
        },
        {
          label: '有序列表',
          id: 'insert-ordered-list',
          click: () => sendMenuAction('insertOrderedList'),
        },
        {
          label: '任务列表',
          id: 'insert-task-list',
          click: () => sendMenuAction('insertTaskList'),
        },
        {
          label: '公式块',
          id: 'insert-math-block',
          click: () => sendMenuAction('insertMathBlock'),
        },
        {
          label: '分隔线',
          id: 'insert-hr',
          click: () => sendMenuAction('insertHr'),
        },
        { type: 'separator' },
        {
          label: '表格…',
          id: 'insert-table',
          click: () => sendMenuAction('insertTable'),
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
          click: () => sendMenuAction('toggleSourceMode'),
        },
        {
          label: '显示侧边栏',
          id: 'toggle-sidebar',
          type: 'checkbox',
          checked: true,
          accelerator: 'CommandOrControl+Shift+L',
          click: () => sendMenuAction('toggleSidebar'),
        },
        { type: 'separator' },
        {
          label: '字号',
          submenu: [
            {
              label: '增大字号',
              id: 'font-increase',
              click: () => sendMenuAction('fontSizeIncrease'),
            },
            {
              label: '减小字号',
              id: 'font-decrease',
              click: () => sendMenuAction('fontSizeDecrease'),
            },
            {
              label: '恢复默认字号',
              id: 'font-reset',
              click: () => sendMenuAction('fontSizeReset'),
            },
          ],
        },
      ],
    },
    {
      label: '主题',
      submenu: [
        {
          label: '浅色',
          type: 'radio',
          id: 'theme-light',
          click: () => sendMenuAction('themeLight'),
        },
        {
          label: '深色',
          type: 'radio',
          id: 'theme-dark',
          click: () => sendMenuAction('themeDark'),
        },
        {
          label: '跟随系统',
          type: 'radio',
          id: 'theme-system',
          click: () => sendMenuAction('themeSystem'),
        },
      ],
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '关于 Hypora',
          id: 'about',
          click: () => sendMenuAction('about'),
        },
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
