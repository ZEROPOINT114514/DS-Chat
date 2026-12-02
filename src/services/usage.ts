import { fetchPlatform } from './native/usageApi.js'

export type UsageDay = {
  /** YYYY-MM-DD（GMT+8） */
  date: string
  /** 日号，图表横轴用 */
  day: number
  cost: number
  /** 输入（命中缓存） */
  cacheHit: number
  /** 输入（未命中缓存） */
  cacheMiss: number
  output: number
  tokens: number
  requests: number
  /** 平台返回的其他计费维度，例如页码、字数、时长 */
  extra: Record<string, number>
}

export type UsageMetric = {
  key: string
  total: number
  days: number[]
}

export type UsageModel = {
  model: string
  cost: number
  tokens: number
  cacheHit: number
  cacheMiss: number
  output: number
  requests: number
  days: UsageDay[]
  metrics: UsageMetric[]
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

export type UsageRangeKind =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | 'month'
  | 'lastMonth'
  | 'custom'

export type UsageRange = {
  kind: UsageRangeKind
  start: number
  end: number
  days: number
}

/** GMT+8 的某个日历日 00:00（epoch 秒） */
const dayStart = (year: number, month: number, date: number) =>
  Date.UTC(year, month, date) / 1000 - TZ_SECONDS

const shiftedToday = () => {
  const shifted = new Date(Date.now() + TZ_SECONDS * 1000)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    date: shifted.getUTCDate(),
  }
}

const parseDateParts = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) {
    return null
  }
  return { year: Number(match[1]), month: Number(match[2]) - 1, date: Number(match[3]) }
}

/** 把预设或自定义日期换算成 [start, end) 的 epoch 秒区间 */
export const buildRange = (
  kind: UsageRangeKind,
  custom?: { start: string; end: string }
): UsageRange => {
  const today = shiftedToday()
  const todayStart = dayStart(today.year, today.month, today.date)
  const make = (start: number, end: number): UsageRange => ({
    kind,
    start,
    end,
    days: Math.max(1, Math.round((end - start) / DAY_SECONDS)),
  })

  switch (kind) {
    case 'today':
      return make(todayStart, todayStart + DAY_SECONDS)
    case 'yesterday':
      return make(todayStart - DAY_SECONDS, todayStart)
    case '7d':
      return make(todayStart + DAY_SECONDS - 7 * DAY_SECONDS, todayStart + DAY_SECONDS)
    case 'month':
      return make(dayStart(today.year, today.month, 1), dayStart(today.year, today.month + 1, 1))
    case 'lastMonth':
      return make(dayStart(today.year, today.month - 1, 1), dayStart(today.year, today.month, 1))
    case 'custom': {
      const start = custom ? parseDateParts(custom.start) : null
      const end = custom ? parseDateParts(custom.end) : null
      if (!start || !end) {
        return make(todayStart + DAY_SECONDS - 30 * DAY_SECONDS, todayStart + DAY_SECONDS)
      }
      const startEpoch = dayStart(start.year, start.month, start.date)
      const endEpoch = dayStart(end.year, end.month, end.date) + DAY_SECONDS
      return endEpoch > startEpoch
        ? make(startEpoch, endEpoch)
        : make(startEpoch, startEpoch + DAY_SECONDS)
    }
    case '30d':
    default:
      return make(todayStart + DAY_SECONDS - 30 * DAY_SECONDS, todayStart + DAY_SECONDS)
  }
}

const toNumber = (value: unknown): number => {
  const num = typeof value === 'string' ? Number(value) : value
  return typeof num === 'number' && Number.isFinite(num) ? num : 0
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
  const wallets = (key: string) =>
    Array.isArray(biz[key]) ? (biz[key] as Record<string, unknown>[]) : []
  const normal = wallets('normal_wallets')
  const bonus = wallets('bonus_wallets')
  const sum = (list: Record<string, unknown>[]) =>
    list.reduce((total, wallet) => total + toNumber(wallet.balance), 0)
  const currency = String(normal[0]?.currency ?? bonus[0]?.currency ?? 'CNY')
  return { balance: sum(normal), granted: sum(bonus), currency }
}

/** usage 里已单列出图的类型；其余类型进入 extra */
const KNOWN_USAGE = new Set([
  'PROMPT_TOKEN',
  'PROMPT_CACHE_HIT_TOKEN',
  'PROMPT_CACHE_MISS_TOKEN',
  'RESPONSE_TOKEN',
  'REQUEST',
])

const emptyDay = (date: string, day: number): UsageDay => ({
  date,
  day,
  cost: 0,
  cacheHit: 0,
  cacheMiss: 0,
  output: 0,
  tokens: 0,
  requests: 0,
  extra: {},
})

/** 把 amount / cost 的按天桶聚合到「日期 × 模型」上 */
export const parseUsage = (
  amountJson: unknown,
  costJson: unknown,
  range: UsageRange,
  currency: string
) => {
  const days: UsageDay[] = []
  const byDate = new Map<string, UsageDay>()
  for (let index = 0; index < range.days; index += 1) {
    const epoch = range.start + index * DAY_SECONDS
    const date = dayKey(epoch)
    const day = emptyDay(date, new Date((epoch + TZ_SECONDS) * 1000).getUTCDate())
    days.push(day)
    byDate.set(date, day)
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
        cacheHit: 0,
        cacheMiss: 0,
        output: 0,
        requests: 0,
        days: days.map((day) => emptyDay(day.date, day.day)),
        metrics: [],
      }
      models.set(model, entry)
    }
    return entry
  }
  const dayOf = (time: unknown) => {
    const epoch = toNumber(time)
    return epoch > 0 ? dayKey(epoch) : null
  }

  const amountBiz = bizDataOf(amountJson)
  const amountSeries = Array.isArray(amountBiz.series)
    ? (amountBiz.series as Record<string, unknown>[])
    : []
  for (const series of amountSeries) {
    const model = modelOf(series.model)
    const seriesBuckets = Array.isArray(series.buckets)
      ? (series.buckets as Record<string, unknown>[])
      : []
    for (const bucket of seriesBuckets) {
      const key = dayOf(bucket.time)
      const day = key ? byDate.get(key) : undefined
      const modelDay = key ? model.days.find((item) => item.date === key) : undefined
      if (!day || !modelDay) {
        continue
      }
      const usage = (bucket.usage ?? {}) as Record<string, unknown>
      const hit = toNumber(usage.PROMPT_CACHE_HIT_TOKEN)
      const missRaw = toNumber(usage.PROMPT_CACHE_MISS_TOKEN)
      const prompt = toNumber(usage.PROMPT_TOKEN)
      // 有些系列只给 PROMPT_TOKEN 总量，没有命中/未命中拆分，按未命中计价
      const miss = hit + missRaw === 0 ? prompt : missRaw
      const output = toNumber(usage.RESPONSE_TOKEN)
      const tokens = hit + miss + output
      const requests = toNumber(usage.REQUEST)

      for (const target of [day, modelDay]) {
        target.cacheHit += hit
        target.cacheMiss += miss
        target.output += output
        target.tokens += tokens
        target.requests += requests
      }
      model.cacheHit += hit
      model.cacheMiss += miss
      model.output += output
      model.tokens += tokens
      model.requests += requests

      for (const [type, raw] of Object.entries(usage)) {
        if (KNOWN_USAGE.has(type)) {
          continue
        }
        const amount = toNumber(raw)
        if (amount === 0) {
          continue
        }
        day.extra[type] = (day.extra[type] ?? 0) + amount
        modelDay.extra[type] = (modelDay.extra[type] ?? 0) + amount
      }
    }
  }

  const costBiz = bizDataOf(costJson)
  const groups = Array.isArray(costBiz.data) ? (costBiz.data as Record<string, unknown>[]) : []
  const group =
    groups.find((item) => item.currency === currency) ??
    groups.find((item) => item.currency === 'CNY') ??
    groups[0]
  const costSeries =
    group && Array.isArray(group.series) ? (group.series as Record<string, unknown>[]) : []
  for (const series of costSeries) {
    const model = modelOf(series.model)
    const seriesBuckets = Array.isArray(series.buckets)
      ? (series.buckets as Record<string, unknown>[])
      : []
    for (const bucket of seriesBuckets) {
      const key = dayOf(bucket.time)
      const day = key ? byDate.get(key) : undefined
      const modelDay = key ? model.days.find((item) => item.date === key) : undefined
      if (!day || !modelDay) {
        continue
      }
      // 成本先以「分」为整数单位累加，避免浮点累加产生 5.309999 之类的尾数
      const cents = Math.round(toNumber(bucket.cost) * 100)
      day.cost += cents
      modelDay.cost += cents
    }
  }

  // 逐日 / 逐模型的合计都来自整数「分」，最后统一换算成元，
  // 因此 totals.cost 恒等于各日之和、model.cost 恒等于该模型各日之和
  const totalCents = days.reduce((sum, day) => sum + day.cost, 0)
  for (const day of days) {
    day.cost = day.cost / 100
  }
  for (const model of models.values()) {
    const modelCents = model.days.reduce((sum, modelDay) => sum + modelDay.cost, 0)
    for (const modelDay of model.days) {
      modelDay.cost = modelDay.cost / 100
    }
    model.cost = modelCents / 100
  }

  // 每个模型的其他计费维度换算成图表序列
  for (const model of models.values()) {
    const keys = new Set<string>()
    for (const day of model.days) {
      Object.keys(day.extra).forEach((key) => keys.add(key))
    }
    model.metrics = [...keys]
      .map((key) => ({
        key,
        total: model.days.reduce((sum, day) => sum + (day.extra[key] ?? 0), 0),
        days: model.days.map((day) => day.extra[key] ?? 0),
      }))
      .filter((metric) => metric.total > 0)
      .sort((a, b) => b.total - a.total)
  }

  const sums = days.reduce(
    (sum, day) => ({
      requests: sum.requests + day.requests,
      tokens: sum.tokens + day.tokens,
    }),
    { requests: 0, tokens: 0 }
  )
  const totals = { cost: totalCents / 100, ...sums }
  const sorted = [...models.values()].sort((a, b) => b.cost - a.cost || b.tokens - a.tokens)
  return { days, models: sorted, totals }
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

/** 拉取账户摘要 + 指定区间的用量与花费 */
export const fetchUsageReport = async (
  token: string,
  range: UsageRange
): Promise<UsageReport> => {
  const query = `start=${range.start}&end=${range.end}&tz=${TZ_SECONDS}`
  const summary = await readJson(token, '/api/v0/users/get_user_summary').catch(() => null)
  const account = summary ? parseSummary(summary) : { balance: 0, granted: 0, currency: 'CNY' }
  const amount = await readJson(token, `/api/v0/usage/by_api_key/amount?${query}`)
  const cost = await readJson(token, `/api/v0/usage/by_api_key/cost?${query}`).catch(() => null)
  const usage = parseUsage(amount, cost, range, account.currency)
  return {
    ...account,
    ...usage,
    fetchedAt: Date.now(),
  }
}
