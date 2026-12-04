import { chromium } from 'playwright'
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
await page.goto('http://127.0.0.1:4173/fab-cell-lab/', { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)
const rows = await page.locator('tbody tr').count()
const canvas = await page.locator('canvas').count()
const webgl = await page.evaluate(() => {
  const c = document.querySelector('canvas')
  if (!c) return 'no canvas'
  const gl = c.getContext('webgl2') || c.getContext('webgl')
  return gl ? 'ok' : 'no webgl context'
})
console.log(JSON.stringify({ rows, canvas, webgl, errors }, null, 2))
await page.screenshot({ path: '/workspace/fab-cell-lab/.scratch/smoke.png' })
await browser.close()
