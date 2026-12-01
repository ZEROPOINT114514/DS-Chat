import { Capacitor, registerPlugin } from '@capacitor/core'

type UsageApiPlugin = {
  /** 带 UserToken 请求 platform.deepseek.com 的只读接口 */
  fetch(options: { token: string; path: string }): Promise<{ status: number; body: string }>
}

const UsageApi = registerPlugin<UsageApiPlugin>('UsageApi')

/**
 * 平台接口没有开放 CORS，WebView 里直接 fetch 会被浏览器拦下，
 * 所以原生端用 HttpURLConnection 发请求；浏览器预览里退回普通 fetch（会受 CORS 限制）。
 */
export const fetchPlatform = async (token: string, path: string) => {
  if (!Capacitor.isNativePlatform()) {
    const response = await fetch(`https://platform.deepseek.com${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    return { status: response.status, body: await response.text() }
  }
  return UsageApi.fetch({ token, path })
}
