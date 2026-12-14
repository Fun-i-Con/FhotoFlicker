<script setup lang="ts">
const supabase = useSupabase()
const { turnstileSiteKey } = useRuntimeConfig().public
const widget = ref<HTMLElement | null>(null)
const error = ref('')
let widgetId: string | undefined

async function signIn(captchaToken?: string) {
  if (!supabase) {
    return
  }

  error.value = ''
  const { error: signInError } = await supabase.auth.signInAnonymously({ options: { captchaToken } })

  if (signInError) {
    error.value = '準備に失敗しました。時間をおいて再度お試しください。'
    return
  }

  await navigateTo('/')
}

function loadTurnstile() {
  return new Promise<void>((resolve, reject) => {
    if (window.turnstile) {
      resolve()
      return
    }

    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Turnstile を読み込めませんでした。'))
    document.head.appendChild(script)
  })
}

// トークンは1回しか使えないので、失敗したらウィジェットを作り直して新しいトークンを取る
function retry() {
  if (widgetId && window.turnstile) {
    window.turnstile.reset(widgetId)
  } else {
    void signIn()
  }
}

onMounted(async () => {
  if (!turnstileSiteKey) {
    await signIn()
    return
  }

  try {
    await loadTurnstile()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '準備に失敗しました。'
    return
  }

  widgetId = window.turnstile?.render(widget.value!, {
    sitekey: turnstileSiteKey,
    callback: (token) => void signIn(token),
    'error-callback': () => {
      error.value = '確認に失敗しました。再度お試しください。'
    }
  })
})
</script>

<template>
  <main class="app-main">
    <h1 class="page-title">準備しています</h1>
    <p class="page-lead">写真の保存先を用意しています。</p>

    <div ref="widget" />

    <template v-if="error">
      <p class="message error">{{ error }}</p>
      <div class="button-row">
        <button class="primary-button" type="button" @click="retry">再試行</button>
      </div>
    </template>
  </main>
</template>
