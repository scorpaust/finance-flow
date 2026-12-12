// Publicidade (Reddit Ads, 2026-12-10; Meta Ads, 2026-12-11). Os pixels do
// Reddit e da Meta só existem no site
// público (apresentação, blog, login/registo, páginas legais), só depois de o
// visitante aceitar, e nunca na app Android. As páginas da conta, incluindo a do
// checkout de pagamento, ficam sempre sem scripts de publicidade.
import { isBlogPath } from './blog'
import { landingLocaleFromPath } from './landing'

export const REDDIT_PIXEL_ID = 'a2_jt2wwkbtj3r4'
// Como no código base atual do Events Manager (com ?pixel_id=).
export const REDDIT_PIXEL_SRC = `https://www.redditstatic.com/ads/pixel.js?pixel_id=${REDDIT_PIXEL_ID}`

// Conjunto de dados "SGE Dinis Miguel Costa" no Gestor de Eventos da Meta.
export const META_PIXEL_ID = '743371353381132'
export const META_PIXEL_SRC = 'https://connect.facebook.net/en_US/fbevents.js'

// Escolha do visitante: 'granted' ou 'denied'. Sem cookie, ainda não escolheu.
export const AD_CONSENT_COOKIE = 'ff_ad_consent'
export const AD_CONSENT_MAX_AGE = 60 * 60 * 24 * 180 // 6 meses, depois pergunta outra vez

export type AdConsent = 'granted' | 'denied'

// Sem /forgot-password e /reset-password: o link de recuperação leva um token
// no endereço, que nunca pode chegar a terceiros.
const PAGES = ['/login', '/privacy', '/terms', '/help']

export function isAdTrackedPath(path: string): boolean {
  const p = path.split(/[?#]/)[0]
  return landingLocaleFromPath(p) !== null || isBlogPath(p) || PAGES.some((r) => p === r || p === `${r}/`)
}

export function parseAdConsent(value: unknown): AdConsent | null {
  return value === 'granted' || value === 'denied' ? value : null
}
