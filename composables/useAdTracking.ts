import { Capacitor } from '@capacitor/core'
import {
  AD_CONSENT_COOKIE, AD_CONSENT_MAX_AGE, REDDIT_PIXEL_ID, REDDIT_PIXEL_SRC,
  isAdTrackedPath, parseAdConsent, type AdConsent,
} from '~/shared/adTracking'

// Pixel do Reddit (ver shared/adTracking.ts). Carregado só no browser, só no
// site público e só com o consentimento do visitante; o carregamento e o envio
// dos eventos estão todos aqui. plugins/reddit-pixel.client.ts liga-o ao router.

type Rdt = ((...args: unknown[]) => void) & { callQueue?: unknown[]; sendEvent?: (...args: unknown[]) => void }
declare global {
  interface Window { rdt?: Rdt }
}

export type AdEvent = 'PageVisit' | 'SignUp' | 'Lead'

let scriptReady: Promise<void> | null = null

function loadPixel(): Promise<void> {
  if (scriptReady) return scriptReady
  // Código base do Reddit (Events Manager), com o carregamento do script
  // separado para se saber quando está pronto.
  const queue: unknown[] = []
  const rdt: Rdt = (...args: unknown[]) => {
    if (rdt.sendEvent) rdt.sendEvent(...args)
    else queue.push(args)
  }
  rdt.callQueue = queue
  window.rdt = rdt
  scriptReady = new Promise<void>((resolve) => {
    const script = document.createElement('script')
    script.src = REDDIT_PIXEL_SRC
    script.async = true
    // Um bloqueador de anúncios não pode deixar ninguém à espera.
    script.onload = () => resolve()
    script.onerror = () => resolve()
    document.head.appendChild(script)
  })
  rdt('init', REDDIT_PIXEL_ID, { optOut: false, useDecimalCurrencyValues: true })
  return scriptReady
}

export function isAdPixelLoaded(): boolean {
  return scriptReady !== null
}

// Na app Android nunca há publicidade (nem a pergunta).
function isNativeApp(): boolean {
  return Capacitor.isNativePlatform() || String(useCookie('ff_native').value) === '1'
}

export function useAdTracking() {
  const cookie = useCookie<string | null>(AD_CONSENT_COOKIE, { maxAge: AD_CONSENT_MAX_AGE, sameSite: 'lax', path: '/' })
  const consent = useState<AdConsent | null>('ad-consent', () => parseAdConsent(cookie.value))
  const route = useRoute()

  const supported = computed(() => import.meta.client && !isNativeApp())
  // A pergunta só aparece onde o pixel pode carregar.
  const askConsent = computed(() => supported.value && consent.value === null && isAdTrackedPath(route.path))

  function setConsent(value: AdConsent) {
    const wasLoaded = isAdPixelLoaded()
    consent.value = value
    cookie.value = value
    // Recusar depois de aceitar: só recarregar a página tira o pixel já carregado.
    if (value === 'denied' && wasLoaded && import.meta.client) window.location.reload()
  }

  // Volta a perguntar (botão na política de privacidade).
  function resetConsent() {
    const wasLoaded = isAdPixelLoaded()
    consent.value = null
    cookie.value = null
    if (wasLoaded && import.meta.client) window.location.reload()
  }

  // Envia um evento, se permitido. A promessa resolve quando o pedido teve
  // tempo de sair (antes de mudar de página), no máximo 1,5 s.
  function track(event: AdEvent, props?: Record<string, unknown>, path = route.path): Promise<void> {
    if (!supported.value || consent.value !== 'granted' || !isAdTrackedPath(path)) return Promise.resolve()
    const ready = loadPixel()
    window.rdt!('track', event, props)
    const sent = ready.then(() => new Promise<void>((r) => setTimeout(r, 400)))
    return Promise.race([sent, new Promise<void>((r) => setTimeout(r, 1500))])
  }

  return { consent, supported, askConsent, setConsent, resetConsent, track }
}
