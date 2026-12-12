import { Capacitor } from '@capacitor/core'
import {
  AD_CONSENT_COOKIE, AD_CONSENT_MAX_AGE, META_PIXEL_ID, META_PIXEL_SRC, REDDIT_PIXEL_ID, REDDIT_PIXEL_SRC,
  isAdTrackedPath, parseAdConsent, type AdConsent,
} from '~/shared/adTracking'

// Pixels do Reddit e da Meta (ver shared/adTracking.ts). Carregados só no
// browser, só no site público e só com o consentimento do visitante (uma só
// escolha para os dois); o carregamento e o envio dos eventos estão todos aqui.
// plugins/ad-pixels.client.ts liga-os ao router.

type Rdt = ((...args: unknown[]) => void) & { callQueue?: unknown[]; sendEvent?: (...args: unknown[]) => void }
type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void; queue: unknown[]; push: Fbq; loaded: boolean; version: string
}
declare global {
  interface Window { rdt?: Rdt; fbq?: Fbq; _fbq?: Fbq }
}

// Nomes do Reddit; na Meta são PageView, CompleteRegistration e Lead.
export type AdEvent = 'PageVisit' | 'SignUp' | 'Lead'
const META_EVENT: Record<AdEvent, string> = { PageVisit: 'PageView', SignUp: 'CompleteRegistration', Lead: 'Lead' }

let scriptsReady: Promise<void> | null = null

function addScript(src: string): Promise<void> {
  return new Promise<void>((resolve) => {
    const script = document.createElement('script')
    script.src = src
    script.async = true
    // Um bloqueador de anúncios não pode deixar ninguém à espera.
    script.onload = () => resolve()
    script.onerror = () => resolve()
    document.head.appendChild(script)
  })
}

function loadPixels(): Promise<void> {
  if (scriptsReady) return scriptsReady
  // Código base do Reddit (Events Manager), com o carregamento do script
  // separado para se saber quando está pronto.
  const queue: unknown[] = []
  const rdt: Rdt = (...args: unknown[]) => {
    if (rdt.sendEvent) rdt.sendEvent(...args)
    else queue.push(args)
  }
  rdt.callQueue = queue
  window.rdt = rdt
  // Código base da Meta (Gestor de Eventos), da mesma forma.
  const fbq = function (...args: unknown[]) {
    if (fbq.callMethod) fbq.callMethod(...args)
    else fbq.queue.push(args)
  } as Fbq
  fbq.push = fbq
  fbq.loaded = true
  fbq.version = '2.0'
  fbq.queue = []
  window.fbq = fbq
  if (!window._fbq) window._fbq = fbq

  scriptsReady = Promise.all([addScript(REDDIT_PIXEL_SRC), addScript(META_PIXEL_SRC)]).then(() => undefined)
  rdt('init', REDDIT_PIXEL_ID, { optOut: false, useDecimalCurrencyValues: true })
  // Modo "só manual": sem cliques em botões nem metadados da página enviados
  // automaticamente, só os eventos enviados por nós.
  fbq('set', 'autoConfig', false, META_PIXEL_ID)
  fbq('init', META_PIXEL_ID)
  return scriptsReady
}

export function isAdPixelLoaded(): boolean {
  return scriptsReady !== null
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
    const ready = loadPixels()
    window.rdt!('track', event, props)
    // Na Meta o id da conversão vai como eventID (4.º argumento), não nos dados.
    const { conversionId, ...data } = props || {}
    if (conversionId) window.fbq!('track', META_EVENT[event], data, { eventID: String(conversionId) })
    else window.fbq!('track', META_EVENT[event], data)
    const sent = ready.then(() => new Promise<void>((r) => setTimeout(r, 400)))
    return Promise.race([sent, new Promise<void>((r) => setTimeout(r, 1500))])
  }

  return { consent, supported, askConsent, setConsent, resetConsent, track }
}
