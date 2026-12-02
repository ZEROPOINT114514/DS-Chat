import { Capacitor, registerPlugin } from '@capacitor/core'
import { showToast } from '../../components/base/toastState.js'

type TopUpPlugin = {
  /** 交给系统默认浏览器打开充值页 */
  open(): Promise<void>
}

const TopUp = registerPlugin<TopUpPlugin>('TopUp')

export const TOP_UP_URL = 'https://platform.deepseek.com/top_up'

/**
 * 打开充值页：原生端交给系统默认浏览器（应用内不再承载登录态），
 * 浏览器预览里没有原生壳，直接新开标签页；原生打开失败时提示用户检查浏览器。
 */
export const openTopUp = async () => {
  if (!Capacitor.isNativePlatform()) {
    window.open(TOP_UP_URL, '_blank', 'noreferrer')
    return
  }
  try {
    await TopUp.open()
  } catch {
    showToast({ key: 'topUpOpenFailed', type: 'error' })
  }
}
