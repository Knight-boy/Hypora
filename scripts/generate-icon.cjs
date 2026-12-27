// 生成 Hypora 的 H 字应用图标：build/icon.ico、build/icon.png 与 resources/icon.png。
// 运行：node_modules/electron/dist/electron.exe scripts/generate-icon.cjs
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const icoSizes = [16, 24, 32, 48, 64, 128, 256]
const allSizes = [...icoSizes, 512]

function drawIcons(sizes) {
  const roundRect = (ctx, x, y, width, height, radius) => {
    const r = Math.min(radius, width / 2, height / 2)
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + width, y, x + width, y + height, r)
    ctx.arcTo(x + width, y + height, x, y + height, r)
    ctx.arcTo(x, y + height, x, y, r)
    ctx.arcTo(x, y, x + width, y, r)
    ctx.closePath()
  }

  return sizes.map((size) => {
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')

    const inset = size * 0.04
    const box = size - inset * 2
    const radius = box * 0.22

    roundRect(ctx, inset, inset, box, box, radius)
    ctx.fillStyle = '#ffffff'
    ctx.fill()

    const borderWidth = Math.max(1, size * 0.018)
    ctx.save()
    roundRect(
      ctx,
      inset + borderWidth / 2,
      inset + borderWidth / 2,
      box - borderWidth,
      box - borderWidth,
      Math.max(1, radius - borderWidth / 2),
    )
    ctx.strokeStyle = '#b8c0ca'
    ctx.lineWidth = borderWidth
    ctx.stroke()
    ctx.restore()

    const hWidth = size * 0.5
    const hHeight = size * 0.52
    const left = (size - hWidth) / 2
    const top = (size - hHeight) / 2
    const barWidth = size * 0.145
    const crossHeight = size * 0.125
    const crossTop = top + (hHeight - crossHeight) / 2
    const barRadius = barWidth * 0.18

    ctx.save()
    ctx.fillStyle = '#111111'
    roundRect(ctx, left, top, barWidth, hHeight, barRadius)
    ctx.fill()
    roundRect(ctx, left + hWidth - barWidth, top, barWidth, hHeight, barRadius)
    ctx.fill()
    roundRect(ctx, left + barWidth * 0.5, crossTop, hWidth - barWidth, crossHeight, crossHeight * 0.22)
    ctx.fill()
    ctx.restore()

    return canvas.toDataURL('image/png')
  })
}

function buildIco(pngBuffers, sizes) {
  const headerSize = 6
  const entrySize = 16
  const header = Buffer.alloc(headerSize)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(pngBuffers.length, 4)

  const entries = Buffer.alloc(entrySize * pngBuffers.length)
  let offset = headerSize + entries.length
  pngBuffers.forEach((png, index) => {
    const size = sizes[index]
    const base = index * entrySize
    entries.writeUInt8(size >= 256 ? 0 : size, base)
    entries.writeUInt8(size >= 256 ? 0 : size, base + 1)
    entries.writeUInt8(0, base + 2)
    entries.writeUInt8(0, base + 3)
    entries.writeUInt16LE(1, base + 4)
    entries.writeUInt16LE(32, base + 6)
    entries.writeUInt32LE(png.length, base + 8)
    entries.writeUInt32LE(offset, base + 12)
    offset += png.length
  })
  return Buffer.concat([header, entries, ...pngBuffers])
}

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({
      show: false,
      webPreferences: { backgroundThrottling: false },
    })
    await win.loadURL('data:text/html,<html><body></body></html>')
    const dataUrls = await win.webContents.executeJavaScript(
      `(${drawIcons.toString()})(${JSON.stringify(allSizes)})`,
    )
    const buffers = dataUrls.map((url) => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
    const icoBuffers = buffers.slice(0, icoSizes.length)
    const png512 = buffers[buffers.length - 1]

    fs.mkdirSync(path.join(root, 'build'), { recursive: true })
    fs.mkdirSync(path.join(root, 'resources'), { recursive: true })
    fs.writeFileSync(path.join(root, 'build', 'icon.ico'), buildIco(icoBuffers, icoSizes))
    fs.writeFileSync(path.join(root, 'build', 'icon.png'), png512)
    fs.writeFileSync(path.join(root, 'resources', 'icon.png'), png512)
    win.destroy()
    app.exit(0)
  } catch (error) {
    fs.writeFileSync(path.join(require('node:os').tmpdir(), 'hypora-icon-error.log'), String(error && error.stack ? error.stack : error))
    app.exit(1)
  }
}).catch((error) => {
  fs.writeFileSync(path.join(require('node:os').tmpdir(), 'hypora-icon-error.log'), String(error && error.stack ? error.stack : error))
  app.exit(1)
})
