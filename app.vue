<template>
  <div class="min-h-screen bg-surface-900 pt-[var(--safe-area-inset-top,_env(safe-area-inset-top,_0px))] pb-[var(--safe-area-inset-bottom,_env(safe-area-inset-bottom,_0px))] pl-[var(--safe-area-inset-left,_env(safe-area-inset-left,_0px))] pr-[var(--safe-area-inset-right,_env(safe-area-inset-right,_0px))]">
    <!-- Global loading screen — v-show (not v-if/v-else) so this and
         NuxtPage are always both mounted as stable siblings; toggling a
         v-if/v-else branch right after hydration settles can corrupt the
         DOM (Vue nests the newly-revealed branch inside the old one). -->
    <div
      v-show="showLoadingScreen"
      class="fixed inset-0 z-[200] flex items-center justify-center auth-bg pt-[var(--safe-area-inset-top,_env(safe-area-inset-top,_0px))] pb-[var(--safe-area-inset-bottom,_env(safe-area-inset-bottom,_0px))]"
    >
      <!-- Upgrade 03 — um só elemento animado (os 3 pontos pulsam juntos, só
           opacidade); o logótipo e o contentor ficam parados. -->
      <div class="flex flex-col items-center gap-4">
        <div class="w-16 h-16 rounded-3xl bg-gradient-to-br from-brand-500 to-purple-600 flex items-center justify-center neon-brand">
          <span class="text-3xl">💹</span>
        </div>
        <div class="flex gap-1.5 animate-pulse">
          <div v-for="i in 3" :key="i" class="w-2 h-2 rounded-full bg-brand-400" />
        </div>
        <p class="text-white/30 text-sm font-medium">{{ t('common.loading') }}</p>
      </div>
    </div>

    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
    <ToastContainer />
    <AppLockOverlay />
    <AdConsentBanner />
  </div>
</template>

<script setup lang="ts">
import { isBlogPath } from '~/shared/blog'
import { SITE_URL, landingLocaleFromPath, landingSlugFor } from '~/shared/landing'

const { t, locale } = useI18n()

// Lighthouse (2026-10-08) — <html lang> e descrição da página no idioma ativo
// (leitores de ecrã escolhem a pronúncia pela língua; a descrição aparece nos
// resultados de pesquisa).
useHead({
  htmlAttrs: { lang: () => locale.value },
  meta: [{ name: 'description', content: () => t('meta.description') }],
})
// Upgrade 12 — partilha em redes sociais (Open Graph e cartões do X). Imagem na
// língua ativa; as páginas públicas acrescentam título, descrição e endereço.
useSeoMeta({
  ogSiteName: 'FinanceFlow',
  ogType: 'website',
  ogTitle: 'FinanceFlow',
  ogDescription: () => t('meta.description'),
  ogImage: () => `${SITE_URL}/og/og-${landingSlugFor(locale.value)}.png`,
  ogImageWidth: 1200,
  ogImageHeight: 630,
  ogImageAlt: 'FinanceFlow',
  twitterCard: 'summary_large_image',
})
const auth = useAuthStore()
const appLock = useAppLockStore()
const route = useRoute()

// Upgrade 03 — o ecrã de carregamento tapava o login (e /privacy, /terms) até o
// JS carregar e /api/auth/session responder: era isso que atrasava o LCP. Numa
// rota pública sem cookie de sessão no pedido sabemos já no SSR que não há
// sessão, por isso não há nada a esperar. O cookie é httpOnly — só o servidor o
// lê; o resultado viaja no payload para a hidratação dar o mesmo HTML. Com
// cookie (pode haver sessão) fica tudo como antes.
const hadSessionCookie = useState('had-session-cookie', () => !!useCookie('session').value)
const PUBLIC_ROUTES = ['/login', '/privacy', '/terms', '/help']
const showLoadingScreen = computed(() =>
  auth.loading &&
  !((PUBLIC_ROUTES.some(r => route.path.startsWith(r)) || landingLocaleFromPath(route.path) || isBlogPath(route.path)) && !hadSessionCookie.value)
)

// A sessão é carregada por plugins/init.client.ts antes da 1.ª navegação; o
// bloqueio biométrico inicia-se só aqui (nunca no SSR/hidratação — ver
// stores/appLock.ts).
onMounted(() => {
  appLock.init()
})

// Fase 10 — moeda de apresentação: carrega a da conta quando há sessão e
// volta aos euros ao sair (só no cliente; os valores da API vêm em euros).
const currency = useCurrencyStore()
watch(
  () => auth.user?._id,
  (id) => {
    if (!import.meta.client) return
    if (id) currency.load()
    else currency.reset()
  },
  { immediate: true }
)
</script>
