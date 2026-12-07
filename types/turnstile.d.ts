// 使う API だけを宣言する（https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/ ）
interface TurnstileRenderOptions {
  sitekey: string
  callback?: (token: string) => void
  'error-callback'?: () => void
}

interface Turnstile {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string | undefined
  reset: (widgetId: string) => void
}

interface Window {
  turnstile?: Turnstile
}
