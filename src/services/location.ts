import { cityNames, regionCodes, regionNameOverrides, provinceNames } from './locationData.js'

export { regionCodes } from './locationData.js'

export const provinces = Object.entries(provinceNames).map(([code, name]) => ({
  code,
  name,
  cities: Object.entries(cityNames)
    .filter(([city]) => city.startsWith(code.slice(0, 2)))
    .map(([code, name]) => ({ code, name })),
}))

export type UserLocation = {
  region: string
  province?: string
  city?: string
}

const regions = new Set(regionCodes)
const regionNames = {
  'zh-CN': new Intl.DisplayNames(['zh-CN'], { type: 'region' }),
  'en-US': new Intl.DisplayNames(['en-US'], { type: 'region' }),
}

export const getRegionName = (code: string, locale: 'zh-CN' | 'en-US'): string =>
  regions.has(code)
    ? (regionNameOverrides[locale][code] ?? regionNames[locale].of(code) ?? code)
    : ''

export const normalizeLocation = (value: unknown): UserLocation | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  const location = value as Record<string, unknown>
  const { region, province, city } = location
  if (typeof region !== 'string' || !regions.has(region)) {
    return null
  }
  if (region !== 'CN') {
    return { region }
  }
  if (province === undefined) {
    return city === undefined ? { region } : null
  }
  const selectedProvince = provinces.find((item) => item.code === province)
  if (!selectedProvince) {
    return null
  }
  if (city === undefined) {
    return { region, province: selectedProvince.code }
  }
  const selectedCity = selectedProvince.cities.find((item) => item.code === city)
  return selectedCity ? { region, province: selectedProvince.code, city: selectedCity.code } : null
}

/**
 * 行政区名归一化：系统反查给出的是全称，内置数据也是全称，
 * 统一去掉「省 / 市 / 自治区 / 特别行政区 / 自治州 / 地区 / 盟」等后缀后再比对，
 * 例如「内蒙古自治区 → 内蒙古」「广西壮族自治区 → 广西」「北京市 → 北京」。
 */
const normalizeRegionName = (raw: string): string => {
  const name = raw.trim().replace(/\s+/g, '')
  if (!name) {
    return ''
  }
  return name
    .replace(/特别行政区$/, '')
    .replace(/(?:维吾尔|壮族|回族)?自治区$/, '')
    .replace(/自治州$/, '')
    .replace(/(?:地区|盟)$/, '')
    .replace(/[省市]$/, '')
}

/** 两个地名是否指同一行政区；反查结果可能省略或补全省 / 市层级，做一次前缀兜底 */
const sameRegion = (left: string, right: string): boolean => {
  const a = normalizeRegionName(left)
  const b = normalizeRegionName(right)
  if (!a || !b) {
    return false
  }
  return a === b || a.startsWith(b) || b.startsWith(a)
}

/**
 * 把系统定位反查到的省 / 市名映射到内置行政区码。
 * 省匹配不到返回 null；省能匹配但市匹配不到时只回填省。
 * 直辖市省市同名（北京市 → 110000 / 110100）时，没拿到市名也取同名条目。
 */
export const matchLocationName = (provinceName: string, cityName = ''): UserLocation | null => {
  let province = provinceName
    ? provinces.find((item) => sameRegion(item.name, provinceName))
    : undefined
  if (!province && cityName) {
    // 反查只给出市名时，按市名反查所属省份
    province = provinces.find((item) =>
      item.cities.some((city) => sameRegion(city.name, cityName))
    )
  }
  if (!province) {
    return null
  }
  const matchedCity = cityName
    ? province.cities.find((item) => sameRegion(item.name, cityName))
    : undefined
  const city = matchedCity ?? province.cities.find((item) => sameRegion(item.name, province.name))
  return city
    ? { region: 'CN', province: province.code, city: city.code }
    : { region: 'CN', province: province.code }
}
