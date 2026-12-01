import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSettings } from '../settings.js'

type TopUpPlugin = {
  /** 在应用内打开充值页（带上平台登录态） */
  open(options: { token: string }): Promise<void>
  /** 应用内不可用时退化为系统浏览器 */
  openExternal(): Promise<void>
}

const TopUp = registerPlugin<TopUpPlugin>('TopUp')

export const TOP_UP_URL = 'https://platform.deepseek.com/top_up'

/**
 * 优先在应用内用 WebView 打开充值页；原生插件不可用时交给系统浏览器。
 * 浏览器预览里没有原生壳，直接新开标签页。
 */
export const openTopUp = async () => {
  const token = useSettings.getState().userToken ?? ''
  if (Capacitor.isNativePlatform()) {
    try {
      await TopUp.open({ token })
      return
    } catch {
      await TopUp.openExternal().catch(() => {})
      return
    }
  }
  window.open(TOP_UP_URL, '_blank', 'noreferrer')
}
