import type { MessageUsage } from './api/types.js'

/** 高峰时段（北京时间，周一至周五）：09:00–12:00、14:00–18:00 */
export const PEAK_WINDOWS = [
  { start: 9 * 60, end: 12 * 60 },
  { start: 14 * 60, end: 18 * 60 },
] as const

/** 空闲时段单价：元 / 百万 tokens；高峰时段翻倍 */
export const UNIT_PRICE = { hit: 0.02, miss: 1, output: 4 } as const

/** 按北京时间判断是否处于高峰时段 */
export const isPeakTime = (at = Date.now()): boolean => {
  const beijing = new Date(at + 8 * 3600 * 1000)
  const weekday = beijing.getUTCDay()
  if (weekday === 0 || weekday === 6) {
    return false
  }
  const minutes = beijing.getUTCHours() * 60 + beijing.getUTCMinutes()
  return PEAK_WINDOWS.some((window) => minutes >= window.start && minutes < window.end)
}

export type CostBreakdown = {
  peak: boolean
  factor: number
  /** 单价：元 / 百万 tokens（已含时段倍率） */
  unit: { hit: number; miss: number; output: number }
  tokens: { hit: number; miss: number; output: number }
  amounts: { hit: number; miss: number; output: number }
  total: number
}

/** 本轮额度：命中缓存 0.02、未命中 1、输出 4 元/百万 tokens，高峰时段 ×2 */
export const costOf = (usage: MessageUsage | undefined, at = Date.now()): CostBreakdown => {
  const peak = isPeakTime(at)
  const factor = peak ? 2 : 1
  const tokens = {
    hit: usage?.cache_read_input_tokens ?? 0,
    miss: (usage?.input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0),
    output: usage?.output_tokens ?? 0,
  }
  const unit = {
    hit: UNIT_PRICE.hit * factor,
    miss: UNIT_PRICE.miss * factor,
    output: UNIT_PRICE.output * factor,
  }
  const amounts = {
    hit: (tokens.hit / 1_000_000) * unit.hit,
    miss: (tokens.miss / 1_000_000) * unit.miss,
    output: (tokens.output / 1_000_000) * unit.output,
  }
  return {
    peak,
    factor,
    unit,
    tokens,
    amounts,
    total: amounts.hit + amounts.miss + amounts.output,
  }
}

/** 金额展示：最多 7 位小数，去掉末尾 0，至少保留两位 */
export const formatYuan = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) {
    return '0.00'
  }
  const fixed = value.toFixed(7).replace(/0+$/, '').replace(/\.$/, '')
  const decimals = fixed.split('.')[1]?.length ?? 0
  return decimals >= 2 ? fixed : value.toFixed(2)
}

/** DeepSeek 上下文窗口上限（tokens） */
export const CONTEXT_WINDOW = 1_000_000

export type ContextUsage = {
  /** 已占用 tokens，超过窗口时截断到上限 */
  tokens: number
  /** 占窗口比例，0~1 */
  ratio: number
  /** 百分比文本：<10% 保留一位小数（去掉 .0），其余取整 */
  percent: string
}

/** 百分比文本：0 显示 0，小于 10% 保留一位小数，其余取整 */
const formatPercent = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) {
    return '0'
  }
  if (value < 10) {
    return value.toFixed(1).replace(/\.0$/, '')
  }
  return String(Math.round(value))
}

/**
 * 本轮结束后上下文占用量：本轮 prompt 三段（未命中缓存、创建缓存、命中缓存）
 * 加上本轮输出，都计入下一轮请求的上下文。
 */
export const contextUsageOf = (usage: MessageUsage | undefined): ContextUsage => {
  const used =
    (usage?.input_tokens ?? 0) +
    (usage?.cache_creation_input_tokens ?? 0) +
    (usage?.cache_read_input_tokens ?? 0) +
    (usage?.output_tokens ?? 0)
  const tokens = Math.min(Math.max(used, 0), CONTEXT_WINDOW)
  const ratio = tokens / CONTEXT_WINDOW
  return { tokens, ratio, percent: formatPercent(ratio * 100) }
}

/** 单价展示：1 元不要写成 1.00，0.02 保留两位 */
export const formatUnitPrice = (value: number) => {
  const fixed = value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')
  return fixed || '0'
}
