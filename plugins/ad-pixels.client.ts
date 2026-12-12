import { isAdTrackedPath } from '~/shared/adTracking'

// Liga os pixels do Reddit e da Meta ao router (ver composables/useAdTracking.ts):
// - PageVisit em cada página pública, depois de o visitante aceitar;
// - ao passar de uma página pública para a conta com os pixels já carregados, a
//   navegação passa a ser um carregamento completo, para as páginas da conta
//   (e o checkout de pagamento) nunca correrem com scripts de publicidade.
export default defineNuxtPlugin((nuxtApp) => {
  const ads = useAdTracking()
  if (!ads.supported.value) return
  const router = useRouter()
  let lastVisit = ''

  function pageVisit(fullPath: string, path: string) {
    if (fullPath === lastVisit || !isAdTrackedPath(path)) return
    lastVisit = fullPath
    void ads.track('PageVisit', undefined, path)
  }

  router.beforeEach((to) => {
    if (isAdPixelLoaded() && !isAdTrackedPath(to.path)) {
      window.location.assign(to.fullPath)
      return false
    }
  })
  router.afterEach((to) => pageVisit(to.fullPath, to.path))
  nuxtApp.hook('app:mounted', () => {
    const current = router.currentRoute.value
    pageVisit(current.fullPath, current.path)
  })
  // Aceitou agora: conta a página em que está.
  watch(ads.consent, (value) => {
    if (value !== 'granted') return
    const current = router.currentRoute.value
    lastVisit = ''
    pageVisit(current.fullPath, current.path)
  })
})
