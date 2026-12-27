import { app, BrowserWindow, Menu } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { basename, dirname } from 'node:path'
import { IPC } from '../shared/ipc'
import type { MenuAction } from '../shared/ipc'
import type { ThemeSetting } from '../shared/settings'

function focusedTargetWindow(): BrowserWindow | null {
  const target = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  return target && !target.isDestroyed() ? target : null
}

function sendMenuAction(action: MenuAction): void {
  const target = focusedTargetWindow()
  if (!target) return
  target.webContents.send(IPC.menu, action)
}

function sendOpenRecent(filePath: string): void {
  const target = focusedTargetWindow()
  if (!target) return
  target.webContents.send(IPC.openRecent, filePath)
}

export function recentDocumentsSubmenuTemplate(
  recentDocuments: readonly string[],
): MenuItemConstructorOptions[] {
  if (recentDocuments.length === 0) {
    return [{ label: '暂无最近文件', enabled: false }]
  }
  return recentDocuments.map((filePath) => ({
    label: basename(filePath),
    sublabel: dirname(filePath),
    click: () => sendOpenRecent(filePath),
  }))
}

let currentRecentDocuments: readonly string[] = []
let currentTheme: ThemeSetting = 'light'

const CHECKABLE_ITEM_IDS = [
  'toggle-autosave',
  'toggle-source-mode',
  'toggle-sidebar',
  'toggle-focus-mode',
  'toggle-typewriter-mode',
  'toggle-fullscreen',
] as const

function currentCheckedOverrides(): Map<string, boolean> {
  const checkedOverrides = new Map<string, boolean>()
  const appMenu = Menu.getApplicationMenu?.()
  if (!appMenu) return checkedOverrides
  for (const id of CHECKABLE_ITEM_IDS) {
    const item = appMenu.getMenuItemById(id)
    if (item) checkedOverrides.set(id, item.checked)
  }
  return checkedOverrides
}

// Electron 在 setApplicationMenu 之后替换 MenuItem.submenu、修改单选菜单项的勾选状态都不会可靠生效，
// 只能重建整个应用菜单；重建前记录复选状态，避免最近文件或主题变化时把其它勾选重置。
export function setMenuTheme(theme: ThemeSetting): void {
  if (theme === currentTheme) return
  currentTheme = theme
  if (!Menu.getApplicationMenu?.()) return
  installApplicationMenu(currentCheckedOverrides())
}

export function updateRecentDocumentsMenu(recentDocuments: readonly string[]): void {
  if (
    recentDocuments.length === currentRecentDocuments.length &&
    recentDocuments.every((item, index) => item === currentRecentDocuments[index])
  ) {
    return
  }
  currentRecentDocuments = [...recentDocuments]
  if (!Menu.getApplicationMenu?.()) return
  installApplicationMenu(currentCheckedOverrides())
}

export function syncFullscreenMenuItem(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  const item = Menu.getApplicationMenu?.()?.getMenuItemById('toggle-fullscreen')
  if (item) item.checked = win.isFullScreen()
}

export function installApplicationMenu(checkedOverrides?: ReadonlyMap<string, boolean>): void {
  const checked = (id: string, fallback: boolean): boolean => checkedOverrides?.get(id) ?? fallback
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
          label: '最近打开',
          id: 'recent-documents',
          submenu: recentDocumentsSubmenuTemplate(currentRecentDocuments),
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
          label: '另存为…',
          id: 'save-as',
          accelerator: 'CommandOrControl+Shift+S',
          click: () => sendMenuAction('saveAs'),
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
          checked: checked('toggle-autosave', true),
          click: () => sendMenuAction('toggleAutoSave'),
        },
        { type: 'separator' },
        {
          label: '首选项…',
          id: 'preferences',
          accelerator: 'CommandOrControl+,',
          click: () => sendMenuAction('preferences'),
        },
        { type: 'separator' },
        {
          label: '退出',
          id: 'app-quit',
          click: () => app.quit(),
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
          label: '行内公式',
          id: 'insert-inline-math',
          click: () => sendMenuAction('insertInlineMath'),
        },
        {
          label: '脚注',
          id: 'insert-footnote',
          click: () => sendMenuAction('insertFootnote'),
        },
        {
          label: '详情折叠',
          id: 'insert-details',
          click: () => sendMenuAction('insertDetails'),
        },
        {
          label: '分隔线',
          id: 'insert-hr',
          click: () => sendMenuAction('insertHr'),
        },
        { type: 'separator' },
        {
          label: '图片…',
          id: 'insert-image',
          click: () => sendMenuAction('insertImage'),
        },
        {
          label: '表格…',
          id: 'insert-table',
          click: () => sendMenuAction('insertTable'),
        },
      ],
    },
    {
      label: '格式',
      submenu: [
        {
          label: '加粗',
          id: 'format-bold',
          accelerator: 'CommandOrControl+B',
          click: () => sendMenuAction('formatBold'),
        },
        {
          label: '斜体',
          id: 'format-italic',
          accelerator: 'CommandOrControl+I',
          click: () => sendMenuAction('formatItalic'),
        },
        {
          label: '删除线',
          id: 'format-strikethrough',
          accelerator: 'CommandOrControl+Shift+X',
          click: () => sendMenuAction('formatStrikethrough'),
        },
        {
          label: '行内代码',
          id: 'format-inline-code',
          accelerator: 'CommandOrControl+E',
          click: () => sendMenuAction('formatInlineCode'),
        },
        {
          label: '高亮',
          id: 'format-highlight',
          accelerator: 'CommandOrControl+Shift+H',
          click: () => sendMenuAction('formatHighlight'),
        },
        { type: 'separator' },
        {
          label: '链接…',
          id: 'format-link',
          accelerator: 'CommandOrControl+K',
          click: () => sendMenuAction('formatLink'),
        },
        { type: 'separator' },
        {
          label: '清除格式',
          id: 'format-clear',
          click: () => sendMenuAction('clearFormat'),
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
          checked: checked('toggle-source-mode', false),
          accelerator: 'CommandOrControl+/',
          click: () => sendMenuAction('toggleSourceMode'),
        },
        {
          label: '显示侧边栏',
          id: 'toggle-sidebar',
          type: 'checkbox',
          checked: checked('toggle-sidebar', true),
          accelerator: 'CommandOrControl+Shift+L',
          click: () => sendMenuAction('toggleSidebar'),
        },
        { type: 'separator' },
        {
          label: '专注模式',
          id: 'toggle-focus-mode',
          type: 'checkbox',
          checked: checked('toggle-focus-mode', false),
          accelerator: 'F8',
          click: () => sendMenuAction('toggleFocusMode'),
        },
        {
          label: '打字机模式',
          id: 'toggle-typewriter-mode',
          type: 'checkbox',
          checked: checked('toggle-typewriter-mode', false),
          accelerator: 'F9',
          click: () => sendMenuAction('toggleTypewriterMode'),
        },
        {
          label: '全屏',
          id: 'toggle-fullscreen',
          type: 'checkbox',
          checked: checked('toggle-fullscreen', false),
          accelerator: 'F11',
          click: (item) => {
            const target = focusedTargetWindow()
            if (!target) return
            const next = !target.isFullScreen()
            target.setFullScreen(next)
            item.checked = next
          },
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
          checked: currentTheme === 'light',
          click: () => sendMenuAction('themeLight'),
        },
        {
          label: '深色',
          type: 'radio',
          id: 'theme-dark',
          checked: currentTheme === 'dark',
          click: () => sendMenuAction('themeDark'),
        },
        {
          label: '跟随系统',
          type: 'radio',
          id: 'theme-system',
          checked: currentTheme === 'system',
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
