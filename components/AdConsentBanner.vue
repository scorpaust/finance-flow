<template>
  <div
    v-if="mounted && ads.askConsent.value"
    class="fixed inset-x-0 bottom-0 z-[150] p-4 pb-[calc(1rem+var(--safe-area-inset-bottom,_env(safe-area-inset-bottom,_0px)))]"
    role="dialog"
    aria-live="polite"
    :aria-label="t('adConsent.title')"
    data-testid="ad-consent"
  >
    <div class="mx-auto max-w-2xl rounded-2xl border border-white/10 bg-surface-800/95 backdrop-blur p-4 shadow-xl sm:flex sm:items-center sm:gap-4">
      <p class="text-sm text-white/70 flex-1">
        {{ t('adConsent.text') }}
        <NuxtLink to="/privacy" class="underline hover:text-white">{{ t('adConsent.policy') }}</NuxtLink>
      </p>
      <!-- Recusar e aceitar com o mesmo peso: recusar tem de ser tão fácil como aceitar. -->
      <div class="mt-3 flex gap-2 sm:mt-0 sm:shrink-0">
        <button type="button" class="btn-secondary text-sm py-2 px-4 flex-1" data-testid="ad-consent-reject" @click="ads.setConsent('denied')">
          {{ t('adConsent.reject') }}
        </button>
        <button type="button" class="btn-secondary text-sm py-2 px-4 flex-1" data-testid="ad-consent-accept" @click="ads.setConsent('granted')">
          {{ t('adConsent.accept') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const { t } = useI18n()
const ads = useAdTracking()
// Só depois de montar: o servidor não sabe se é a app Android nem lê a escolha
// da mesma forma, e a hidratação tem de dar o mesmo HTML.
const mounted = ref(false)
onMounted(() => { mounted.value = true })
</script>
