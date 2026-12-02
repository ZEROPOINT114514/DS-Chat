import { Capacitor, registerPlugin } from '@capacitor/core'

/** 系统定位结果：省市为原始中文名，反查失败时可能为空字符串 */
export type DetectedLocation = {
  latitude: number
  longitude: number
  province: string
  city: string
}

type LocationPluginType = {
  /** 取一次当前位置并反查省 / 市，需要定位权限 */
  current(): Promise<DetectedLocation>
}

const Location = registerPlugin<LocationPluginType>('Location')

/** 只有原生壳里才有系统定位能力 */
export const supportsNativeLocation = (): boolean => Capacitor.isNativePlatform()

/** 原生侧拒绝授权时用 PERMISSION_DENIED 错误码，其余错误一律视为定位失败 */
export const isLocationPermissionDenied = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === 'PERMISSION_DENIED'

/**
 * 定位当前省市：授权、取点与反查都在原生侧完成，
 * 失败时（未授权、超时、无定位服务）以 reject 抛出，由调用方提示用户。
 */
export const locate = async (): Promise<DetectedLocation> => {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('当前平台不支持系统定位')
  }
  return Location.current()
}
