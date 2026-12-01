import { fetchPlatform } from './native/usageApi.js'

export type UsageDay = {
  /** YYYY-MM-DD（GMT+8） */
  date: string
  /** 日号，图表横轴用 */
  day: number
  cost: number
  tokens: number
  requests: number
}

export type UsageModel = {
  model: string
  cost: number
  tokens: number
  requests: number
  days: UsageDay[]
}

export type UsageReport = {
  currency: string
  /** 充值余额（normal_wallets 合计） */
  balance: number
  /** 赠送余额（bonus_wallets 合计） */
  granted: number
  totals: { cost: number; requests: number; tokens: number }
  days: UsageDay[]
  models: UsageModel[]
  fetchedAt: number
}

export type UsageErrorKind = 'expired' | 'network' | 'invalid'

export class UsageError extends Error {
  kind: UsageErrorKind

  constructor(kind: UsageErrorKind, message = '') {
    super(message)
    this.kind = kind
  }
}

/** 与官网用量页一致：按 GMT+8 切天 */
const TZ_SECONDS = 8 * 3600
const DAY_SECONDS = 86_400
export const USAGE_DAYS = 30

const toNumber = (value: unknown): number => {
  const num = typeof value === 'string' ? Number(value) : value
  return typeof num === 'number' && Number.isFinite(num) ? num : 0
}

/** GMT+8 的「今天 00:00」到「明天 00:00」，区间为最近 days 天（含今天） */
const rangeOfDays = (days: number) => {
  const shifted = new Date(Date.now() + TZ_SECONDS * 1000)
  const todayStart =
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) / 1000 - TZ_SECONDS
  const end = todayStart + DAY_SECONDS
  return { start: end - days * DAY_SECONDS, end }
}

const dayKey = (epochSeconds: number) => {
  const date = new Date((epochSeconds + TZ_SECONDS) * 1000)
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${month}-${day}`
}

/** 平台接口统一包一层 data.biz_data；兼容直接返回 data 的情况 */
const bizDataOf = (json: unknown): Record<string, unknown> => {
  const root = json as { data?: { biz_data?: unknown } } | null
  const biz = root?.data?.biz_data ?? (root?.data as unknown)
  return biz && typeof biz === 'object' ? (biz as Record<string, unknown>) : {}
}

const bizCodeOf = (json: unknown): number | null => {
  const root = json as { code?: unknown; data?: { biz_code?: unknown } } | null
  const raw = root?.code ?? root?.data?.biz_code
  const code = typeof raw === 'string' ? Number(raw) : raw
  return typeof code === 'number' && Number.isFinite(code) ? code : null
}

export const parseSummary = (json: unknown) => {
  const biz = bizDataOf(json)
  const wallets = (key: string) => (Array.isArray(biz[key]) ? (biz[key] as Record<string, unknown>[]) : [])
  const normal = wallets('normal_wallets')
  const bonus = wallets('bonus_wallets')
  const sum = (list: Record<string, unknown>[]) =>
    list.reduce((total, wallet) => total + toNumber(wallet.balance), 0)
  const currency = String(normal[0]?.currency ?? bonus[0]?.currency ?? 'CNY')
  return { balance: sum(normal), granted: sum(bonus), currency }
}

/** 把 amount / cost 的按天桶聚合到「日期 × 模型」上 */
export const parseUsage = (
  amountJson: unknown,
  costJson: unknown,
  days: number,
  currency: string
) => {
  const { start } = rangeOfDays(days)
  const buckets = new Map<string, UsageDay>()
  const list: UsageDay[] = []
  for (let index = 0; index < days; index += 1) {
    const epoch = start + index * DAY_SECONDS
    const date = dayKey(epoch)
    const day: UsageDay = {
      date,
      day: new Date((epoch + TZ_SECONDS) * 1000).getUTCDate(),
      cost: 0,
      tokens: 0,
      requests: 0,
    }
    list.push(day)
    buckets.set(date, day)
  }
  const models = new Map<string, UsageModel>()
  const modelOf = (name: unknown) => {
    const model = typeof name === 'string' && name.trim() ? name.trim() : 'unknown'
    let entry = models.get(model)
    if (!entry) {
      entry = {
        model,
        cost: 0,
        tokens: 0,
        requests: 0,
        days: list.map((day) => ({ ...day, cost: 0, tokens: 0, requests: 0 })),
      }
      models.set(model, entry)
    }
    return entry
  }
  const dayIndex = (time: unknown) => {
    const epoch = toNumber(time)
    return epoch > 0 ? dayKey(epoch) : null
  }

  // 用量：tokens 与请求数
  const amountBiz = bizDataOf(amountJson)
  const amountSeries = Array.isArray(amountBiz.series)
    ? (amountBiz.series as Record<string, unknown>[])
    : []
  for (const series of amountSeries) {
    const model = modelOf(series.model)
    const seriesBuckets = Array.isArray(series.buckets) ? (series.buckets as Record<string, unknown>[]) : []
    for (const bucket of seriesBuckets) {
      const key = dayIndex(bucket.time)
      const day = key ? buckets.get(key) : undefined
      const modelDay = key ? model.days.find((item) => item.date === key) : undefined
      if (!day || !modelDay) {
        continue
      }
      const usage = (bucket.usage ?? {}) as Record<string, unknown>
      const tokens =
        toNumber(usage.PROMPT_TOKEN) +
        toNumber(usage.PROMPT_CACHE_HIT_TOKEN) +
        toNumber(usage.PROMPT_CACHE_MISS_TOKEN) +
        toNumber(usage.RESPONSE_TOKEN)
      const requests = toNumber(usage.REQUEST)
      day.tokens += tokens
      day.requests += requests
      modelDay.tokens += tokens
      modelDay.requests += requests
      model.tokens += tokens
      model.requests += requests
    }
  }

  // 花费：按币种分组，取账户币种那一组
  const costBiz = bizDataOf(costJson)
  const groups = Array.isArray(costBiz.data) ? (costBiz.data as Record<string, unknown>[]) : []
  const group =
    groups.find((item) => item.currency === currency) ??
    groups.find((item) => item.currency === 'CNY') ??
    groups[0]
  const costSeries = group && Array.isArray(group.series) ? (group.series as Record<string, unknown>[]) : []
  for (const series of costSeries) {
    const model = modelOf(series.model)
    const seriesBuckets = Array.isArray(series.buckets) ? (series.buckets as Record<string, unknown>[]) : []
    for (const bucket of seriesBuckets) {
      const key = dayIndex(bucket.time)
      const day = key ? buckets.get(key) : undefined
      const modelDay = key ? model.days.find((item) => item.date === key) : undefined
      if (!day || !modelDay) {
        continue
      }
      const cost = toNumber(bucket.cost)
      day.cost += cost
      modelDay.cost += cost
      model.cost += cost
    }
  }

  const totals = list.reduce(
    (sum, day) => ({
      cost: sum.cost + day.cost,
      requests: sum.requests + day.requests,
      tokens: sum.tokens + day.tokens,
    }),
    { cost: 0, requests: 0, tokens: 0 }
  )
  const sorted = [...models.values()].sort((a, b) => b.cost - a.cost || b.tokens - a.tokens)
  return { days: list, models: sorted, totals }
}

const readJson = async (token: string, path: string) => {
  let response: { status: number; body: string }
  try {
    response = await fetchPlatform(token, path)
  } catch (error) {
    throw new UsageError('network', error instanceof Error ? error.message : String(error))
  }
  if (response.status === 401 || response.status === 403) {
    throw new UsageError('expired')
  }
  let json: unknown
  try {
    json = JSON.parse(response.body)
  } catch {
    throw new UsageError('invalid', `HTTP ${response.status}`)
  }
  const code = bizCodeOf(json)
  if (code === 40_002 || code === 40_003) {
    throw new UsageError('expired')
  }
  if (response.status >= 400 || (code !== null && code !== 0)) {
    throw new UsageError('invalid', `HTTP ${response.status}`)
  }
  return json
}

/** 一次拉取账户摘要 + 最近 30 天的用量与花费 */
export const fetchUsageReport = async (token: string): Promise<UsageReport> => {
  const { start, end } = rangeOfDays(USAGE_DAYS)
  const query = `start=${start}&end=${end}&tz=${TZ_SECONDS}`
  const summary = await readJson(token, '/api/v0/users/get_user_summary').catch(() => null)
  const account = summary ? parseSummary(summary) : { balance: 0, granted: 0, currency: 'CNY' }
  const amount = await readJson(token, `/api/v0/usage/by_api_key/amount?${query}`)
  const cost = await readJson(token, `/api/v0/usage/by_api_key/cost?${query}`).catch(() => null)
  const usage = parseUsage(amount, cost, USAGE_DAYS, account.currency)
  return {
    ...account,
    ...usage,
    fetchedAt: Date.now(),
  }
}
