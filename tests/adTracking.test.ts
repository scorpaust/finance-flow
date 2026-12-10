import { describe, expect, it } from 'vitest'
import { isAdTrackedPath, parseAdConsent } from '../shared/adTracking'

describe('isAdTrackedPath', () => {
  it('só as páginas públicas do site', () => {
    for (const p of ['/pt', '/en/', '/de', '/pt/blog', '/fr/blog/organize-finances', '/login', '/login?mode=register', '/privacy', '/terms', '/help']) {
      expect(isAdTrackedPath(p), p).toBe(true)
    }
  })

  it('nunca a conta, o pagamento nem a recuperação de password', () => {
    for (const p of ['/', '/transactions', '/subscription', '/subscription/return', '/settings', '/reset-password?token=abc', '/forgot-password', '/loginx', '/xx']) {
      expect(isAdTrackedPath(p), p).toBe(false)
    }
  })
})

describe('parseAdConsent', () => {
  it('só aceita os dois valores', () => {
    expect(parseAdConsent('granted')).toBe('granted')
    expect(parseAdConsent('denied')).toBe('denied')
    expect(parseAdConsent('yes')).toBeNull()
    expect(parseAdConsent(undefined)).toBeNull()
  })
})
