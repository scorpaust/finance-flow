// Wrapper fino sobre a REST API da EasyPay (Checkout, Subscription, Frequent
// Payments). Ver context/features/02-FASE-2-sistema-subscricoes.md tarefa 3.
// Requer EASYPAY_ACCOUNT_ID / EASYPAY_API_KEY / EASYPAY_ENV em runtimeConfig.
// Documentação consultada via Context7 (/websites/easypay_pt).

import type { CheckoutManifest } from '@easypaypt/checkout-sdk'
import { EASYPAY_START_MARGIN_MS, easypayDateTime } from '../../shared/easypayDate'
import { logEvent } from './logger'

// Fase 8 — o mesmo tratamento já aplicado à Anthropic
// (server/utils/anthropic.ts): o detalhe cru da EasyPay (que pode incluir
// texto interno do fornecedor) fica só no log estruturado; quem chama nunca
// vê mais do que "algo correu mal com o pagamento". Nenhum código neste
// projeto decide o que fazer a seguir a partir do texto da mensagem (só
// alguns sítios apanham a exceção e tentam outro caminho, ou registam um
// aviso) — confirmado por grep antes desta alteração.
const EASYPAY_GENERIC_MESSAGE = 'Payment provider is temporarily unavailable — please try again shortly'

// Fase 8, ponto 6 — `EASYPAY_API_BASE_URL` só existe nos testes de
// integração, para apontar a um servidor simulado local (nunca EasyPay real
// nos testes). Sem essa variável, o comportamento é exatamente o de sempre.
// Upgrade 11 — credenciais lidas do ambiente da função em runtime (com o
// runtimeConfig como recurso para dev/testes): uma variável marcada como
// secreta no Netlify chega só em asteriscos ao build local.
function easypayConfig() {
  const config = useRuntimeConfig()
  return {
    env: process.env.EASYPAY_ENV || config.easypayEnv,
    accountId: process.env.EASYPAY_ACCOUNT_ID || config.easypayAccountId,
    apiKey: process.env.EASYPAY_API_KEY || config.easypayApiKey,
  }
}

// Produção em `api.prod.easypay.pt` (docs.easypay.pt/docs/environments): o
// antigo `api.easypay.pt` passou a responder 302 → www.easypay.pt/pt/403 a
// tudo, o que partiu a criação de checkouts em 2026-12-22.
const EASYPAY_API_BASE = () =>
  process.env.EASYPAY_API_BASE_URL ||
  (easypayConfig().env === 'production'
    ? 'https://api.prod.easypay.pt/2.0'
    : 'https://api.test.easypay.pt/2.0')

async function easypayFetch<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const config = easypayConfig()
  if (!config.accountId || !config.apiKey) {
    throw createError({
      statusCode: 500,
      message: 'EasyPay não configurado (EASYPAY_ACCOUNT_ID/EASYPAY_API_KEY em falta)',
    })
  }

  const res = await fetch(`${EASYPAY_API_BASE()}${path}`, {
    method: options.method || 'GET',
    headers: {
      AccountId: config.accountId,
      ApiKey: config.apiKey,
      'Content-Type': 'application/json',
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  })

  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    logEvent('error', 'payment.easypay_upstream_error', { status: res.status, path, detail: detail.slice(0, 2000) })
    throw createError({ statusCode: 502, message: EASYPAY_GENERIC_MESSAGE, data: { error: 'easypay_upstream_error' } })
  }

  // Respostas sem corpo são sucesso (ex. `DELETE /subscription/{id}` devolve
  // 204): tentar `res.json()` numa resposta vazia rebentava DEPOIS de a
  // EasyPay já ter executado a operação, deixando o estado local
  // dessincronizado do da EasyPay.
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

// A EasyPay deixa-nos encodar o nosso próprio identificador no pagamento
// (`key`/`customer.key`) — o webhook devolve-o sem alterações, e a verificação
// (GET ao recurso pelo `id`) também. Evita precisar de uma tabela de "pending
// orders" só para correlacionar checkout -> (utilizador, plano, método).
// `periodMonths` só é
// usado por MB WAY/Multibanco (pagamento único por período fixo — decisão do
// utilizador de 2026-09-19: nenhum dos dois permite renovação automática sem
// ação manual a cada ciclo, por isso o modelo passou de "cron mensal" para
// "período pré-pago").
export function encodeMerchantKey(userId: string, tier: 'pro' | 'premium', paymentMethod: string, periodMonths?: number): string {
  return periodMonths ? `${userId}:${tier}:${paymentMethod}:${periodMonths}` : `${userId}:${tier}:${paymentMethod}`
}

export function decodeMerchantKey(
  key: string
): { userId: string; tier: 'pro' | 'premium'; paymentMethod: string; periodMonths: number | null } | null {
  const parts = key.split(':')
  if (parts.length !== 3 && parts.length !== 4) return null
  const [userId, tier, paymentMethod, periodMonthsStr] = parts
  if (tier !== 'pro' && tier !== 'premium') return null
  const periodMonths = periodMonthsStr ? parseInt(periodMonthsStr, 10) : null
  return { userId, tier, paymentMethod, periodMonths: periodMonths && !isNaN(periodMonths) ? periodMonths : null }
}

// ─── Checkout (formulário PCI-compliant, renderizado no client via SDK) ───────
// Usado para os 4 métodos — CC/DD com type: ['subscription'] (cria diretamente
// a Subscription nativa no fim do checkout, cobrança 100% automática todos os
// meses); MB WAY/Multibanco com type: ['single'] (pagamento único do valor
// total de um período fixo escolhido pelo utilizador — decisão de 2026-09-19:
// nenhum dos dois métodos permite renovação sem ação manual do cliente a
// cada ciclo, por isso não faz sentido tokenizar para reutilização). Schema
// do pedido confirmado via Context7 contra o guia de produto
// (docs.easypay.pt/docs/products/checkout —
// "Common Use Cases"): o `type` (single/frequent/subscription) é um **array
// de nível superior**, não um campo dentro de `payment`; o valor a cobrar vai
// dentro de `order`, não solto no corpo do pedido. Confirmado em sandbox real
// (2026-09-18): sem o `type` de nível superior a API devolve 412 "type: value
// is required".
//
// A EasyPay Checkout **não é um redirecionamento por URL** — a resposta deste POST é o "manifest" que o SDK
// `@easypaypt/checkout-sdk` (client-side, ver pages/subscription/index.vue)
// usa para renderizar o formulário inline/popup diretamente na página, sem
// sair da app. Confirmado no `.d.ts` do pacote instalado
// (node_modules/@easypaypt/checkout-sdk/dist/src/index.d.ts): a resposta
// desta chamada É o `CheckoutManifest` (`{ id, session, config }`).
export type EasyPayCheckoutManifest = CheckoutManifest


// Para DD, o `sdd_mandate` (IBAN/titular/telefone) NÃO é pré-preenchido por
// nós — o próprio formulário hospedado da EasyPay pede esses dados ao
// cliente. Passá-los aqui também criava um formulário duplicado e redundante
// (reportado em sandbox, 2026-09-19: o utilizador preenchia o nosso
// formulário e o checkout da EasyPay voltava a pedir tudo outra vez).
export async function createSubscriptionCheckout(opts: {
  method: 'CC' | 'DD'
  value: number
  key: string
  descriptive: string
  customerName: string
  customerEmail: string
}): Promise<EasyPayCheckoutManifest> {
  return easypayFetch<EasyPayCheckoutManifest>('/checkout', {
    method: 'POST',
    body: {
      type: ['subscription'],
      payment: {
        methods: [opts.method],
        type: 'sale',
        currency: 'EUR',
        key: opts.key,
        frequency: '1M',
        start_time: easypayDateTime(new Date(Date.now() + EASYPAY_START_MARGIN_MS)),
        unlimited_payments: true,
        capture_now: true,
        retries: 2,
      },
      order: {
        items: [{ description: opts.descriptive, quantity: 1, value: opts.value }],
        value: opts.value,
      },
      customer: { name: opts.customerName, email: opts.customerEmail, key: opts.key },
    },
  })
}

// MB WAY/Multibanco: pagamento único (não recorrente) do valor total do
// período escolhido — ver nota em encodeMerchantKey(). type: ['single'] em
// vez de ['frequent']: sem token para reutilizar depois, não faz sentido
// tokenizar. Multibanco devolve entidade/referência diretamente ligadas a
// este pagamento (ver getSingle() para os obter depois de confirmado).
export async function createSinglePaymentCheckout(opts: {
  method: 'MBW' | 'MB'
  value: number
  key: string
  descriptive: string
  customerName: string
  customerEmail: string
}): Promise<EasyPayCheckoutManifest> {
  return easypayFetch<EasyPayCheckoutManifest>('/checkout', {
    method: 'POST',
    body: {
      type: ['single'],
      payment: {
        methods: [opts.method],
        type: 'sale',
        currency: 'EUR',
        key: opts.key,
        capture: { descriptive: opts.descriptive },
      },
      order: {
        items: [{ description: opts.descriptive, quantity: 1, value: opts.value }],
        value: opts.value,
      },
      customer: { name: opts.customerName, email: opts.customerEmail, key: opts.key },
    },
  })
}

// ─── Verificação de autenticidade dos webhooks ────────────────────────────────
// A EasyPay não assina os webhooks (confirmado na doc de Webhooks consultada
// via Context7) — a prática recomendada é nunca confiar no corpo recebido e
// consultar sempre a API pelo `id` do recurso antes de processar o evento.

export interface EasyPayResource {
  id?: string
  key?: string
  status?: string
  payment_status?: string
  method?: { type?: string; status?: string; entity?: string; reference?: string; expiration_date?: string } | string
  customer?: { key?: string; email?: string; name?: string }
  subscription_id?: string
  frequent_id?: string
  [key: string]: unknown
}

export async function getSingle(id: string): Promise<EasyPayResource> {
  return easypayFetch<EasyPayResource>(`/single/${id}`)
}

export async function getSubscriptionResource(id: string): Promise<EasyPayResource> {
  // Caminho SINGULAR (`/subscription/{id}`, confirmado na documentação oficial
  // e contra a sandbox em 2026-09-24). Durante a Fase 2 usou-se o plural
  // (`/subscriptions/{id}`), que devolve "404 page not found" — foi isso, e não
  // o id, que fazia o endpoint "não bater certo" nos testes de sandbox.
  return easypayFetch<EasyPayResource>(`/subscription/${id}`)
}

// Verificação pelo id do **checkout** (o que o nosso servidor recebeu ao
// criar o checkout, `manifest.id` — sempre válido, ao contrário de tentar
// adivinhar entre /subscriptions/{id}, /frequent/{id} ou /single/{id} a
// partir do `payment.id` devolvido pelo SDK no onSuccess, que em sandbox
// devolveu 404 nos três em 2026-09-18). Schema confirmado via Context7
// ("Checkout Get Details Response Schema").
export interface EasyPayCheckoutStatus {
  status?: string
  message?: string[]
  checkout?: { id?: string; status?: string }
  payment?: { id?: string; status?: string; methods?: string[]; key?: string }
  value?: number
  [key: string]: unknown
}

export async function getCheckoutStatus(checkoutId: string): Promise<EasyPayCheckoutStatus> {
  return easypayFetch<EasyPayCheckoutStatus>(`/checkout/${checkoutId}`)
}

// ─── Subscription nativa (CC/DD) ──────────────────────────────────────────────

export async function cancelSubscription(subscriptionId: string): Promise<void> {
  // `DELETE /subscription/{id}` (singular) — o plural dava 404 e o botão
  // "cancelar renovação automática" falhava sempre com 502.
  await easypayFetch<unknown>(`/subscription/${subscriptionId}`, { method: 'DELETE' })
}
