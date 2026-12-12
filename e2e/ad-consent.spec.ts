import { randomUUID } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'

// Reddit e Meta Ads: aviso de cookies, pixels só no site público e só com
// consentimento, e nunca dentro da conta. Os scripts do Reddit e da Meta são
// substituídos por falsos que registam os eventos, para nada sair durante os testes.
// Browser limpo, sem a escolha que playwright.config.ts deixa feita.
test.use({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': '10.42.0.15' } })

const FAKE_META = `(function(){var f=window.fbq;f.callMethod=function(){window.recordFbq(Array.prototype.slice.call(arguments))};(f.queue||[]).forEach(function(a){f.callMethod.apply(null,a)})})();`
const FAKE_PIXEL = `(function(){var r=window.rdt;r.sendEvent=function(){window.recordRdt(Array.prototype.slice.call(arguments))};(r.callQueue||[]).forEach(function(a){r.sendEvent.apply(null,a)})})();`

async function withFakePixel(page: Page) {
  const events: unknown[][] = []
  const meta: unknown[][] = []
  let scriptRequests = 0
  await page.exposeFunction('recordRdt', (args: unknown[]) => { events.push(args) })
  await page.exposeFunction('recordFbq', (args: unknown[]) => { meta.push(args) })
  await page.route('https://www.redditstatic.com/**', (route) => {
    scriptRequests++
    return route.fulfill({ contentType: 'application/javascript', body: FAKE_PIXEL })
  })
  await page.route('https://connect.facebook.net/**', (route) => {
    scriptRequests++
    return route.fulfill({ contentType: 'application/javascript', body: FAKE_META })
  })
  return { events, meta, requests: () => scriptRequests }
}

test('recusar: o aviso desaparece e o pixel nunca carrega', async ({ page }) => {
  const pixel = await withFakePixel(page)
  await page.goto('/pt')
  await expect(page.getByTestId('ad-consent')).toBeVisible()
  await page.getByTestId('ad-consent-reject').click()
  await expect(page.getByTestId('ad-consent')).toBeHidden()
  await page.reload()
  await expect(page.getByTestId('landing')).toBeVisible()
  await expect(page.getByTestId('ad-consent')).toBeHidden()
  expect(pixel.requests()).toBe(0)
})

test('aceitar: PageVisit e SignUp; a conta abre sem o script do Reddit', async ({ page }) => {
  const pixel = await withFakePixel(page)
  await page.goto('/pt')
  await page.getByTestId('ad-consent-accept').click()
  await expect.poll(() => pixel.events.filter((e) => e[0] === 'track' && e[1] === 'PageVisit').length).toBe(1)
  expect(pixel.events[0]).toEqual(['init', 'a2_jt2wwkbtj3r4', { optOut: false, useDecimalCurrencyValues: true }])
  await expect.poll(() => pixel.meta.filter((e) => e[0] === 'track' && e[1] === 'PageView').length).toBe(1)
  expect(pixel.meta.slice(0, 2)).toEqual([['set', 'autoConfig', false, '739691976583074'], ['init', '739691976583074']])

  await page.getByTestId('landing-cta').click()
  await page.waitForURL('**/login?mode=register')
  await expect.poll(() => pixel.events.filter((e) => e[1] === 'PageVisit').length).toBe(2)
  await page.getByTestId('login-name').fill('Reddit E2E')
  await page.getByTestId('login-email').fill(`e2e-reddit-${Date.now()}@example.com`)
  await page.getByTestId('login-password').fill(randomUUID())
  await page.getByTestId('login-accept-terms').check()
  await page.getByTestId('login-submit').click()
  await page.waitForURL('**/')
  await expect(page.getByTestId('dashboard-greeting')).toBeVisible()

  const signUp = pixel.events.find((e) => e[1] === 'SignUp')
  expect(signUp?.[2]).toMatchObject({ conversionId: expect.stringMatching(/^[a-f0-9]{24}$/) })
  const registration = pixel.meta.find((e) => e[1] === 'CompleteRegistration')
  expect(registration?.[3]).toEqual({ eventID: (signUp?.[2] as { conversionId: string }).conversionId })
  // Carregamento completo ao entrar na conta: o pixel já não está na página.
  expect(await page.evaluate(() => typeof window.rdt + typeof window.fbq)).toBe('undefinedundefined')
  await expect(page.locator('script[src*="redditstatic"], script[src*="facebook"]')).toHaveCount(0)
})

test('na app Android não há aviso nem pixel', async ({ page, context, baseURL }) => {
  const pixel = await withFakePixel(page)
  await context.addCookies([{ name: 'ff_native', value: '1', url: baseURL! }])
  await page.goto('/login')
  await expect(page.getByTestId('login-submit')).toBeVisible()
  await expect(page.getByTestId('ad-consent')).toBeHidden()
  expect(pixel.requests()).toBe(0)
})
