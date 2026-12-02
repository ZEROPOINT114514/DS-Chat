import clsx from 'clsx'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { openTopUp } from '../../services/native/topUp.js'
import { useSettings } from '../../services/settings.js'
import {
  buildRange,
  fetchUsageReport,
  UsageError,
  type UsageDay,
  type UsageRange,
  type UsageRangeKind,
  type UsageReport,
} from '../../services/usage.js'
import { Button } from '../base/Button.js'
import { IconChevronDownOutline14, IconRefreshOutline16 } from '../base/icons.js'
import styles from './UsagePanel.module.css'

const symbolOf = (currency: string) => (currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '¥')

const money = (value: number) => value.toFixed(2)

/** 消费金额图表的刻度与明细：带币种符号、固定两位小数，能表达 0.5 元级别的值 */
const moneyValue = (value: number) => `¥${money(value)}`

const count = (value: number) => Math.round(value).toLocaleString('zh-CN')

const METRIC_LABELS: Record<string, TranslationKey> = {
  PAGE: 'usageMetricPage',
  PAGE_COUNT: 'usageMetricPage',
  CHAR: 'usageMetricChar',
  CHAR_COUNT: 'usageMetricChar',
  SECOND: 'usageMetricSecond',
  DURATION: 'usageMetricSecond',
}

const tickText = (value: number, format: ChartFormat = 'count') => {
  if (value >= 1_000_000) {
    return `${Math.round(value / 100_000) / 10}M`
  }
  if (value >= 1000) {
    return `${Math.round(value / 100) / 10}K`
  }
  if (format === 'money') {
    // 金额刻度最多两位小数，0.5 元这类值不会被整数化
    return String(Math.round(value * 100) / 100)
  }
  if (value > 0 && value < 10) {
    return String(Math.round(value * 10) / 10)
  }
  return String(Math.round(value))
}

/** 纵轴上限取整到 1 / 1.2 / 1.5 / 2 / 2.5 / 3 / 4 / 5 / 6 / 8 / 10 × 10^n */
const niceMax = (value: number) => {
  if (value <= 0) {
    return 1
  }
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const scaled = value / magnitude
  const step = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((item) => scaled <= item) ?? 10
  return step * magnitude
}

const WIDTH = 340
const HEIGHT = 168
const PAD = { left: 38, right: 8, top: 10, bottom: 142 }

/** 图表数值格式：金额精确到分，请求次数与 Tokens 取整 */
type ChartFormat = 'money' | 'count'

type ChartSeries = { label: string; values: number[]; color: string; format?: ChartFormat }

/** 明细里的数值：金额 ¥0.93，其他按整数 */
const formatValue = (value: number, format?: ChartFormat) =>
  format === 'money' ? moneyValue(value) : count(value)

/** 折线 / 柱状图：点击某一天显示当天明细，再点同一位置收起 */
const UsageChart = ({
  days,
  values,
  kind,
  color,
  series,
}: {
  days: UsageDay[]
  values: number[]
  kind: 'bar' | 'area'
  color: string
  series: ChartSeries[]
}) => {
  const gradientId = useId().replace(/:/g, '')
  const [selected, setSelected] = useState<number | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const max = niceMax(Math.max(0, ...values))
  const plotWidth = WIDTH - PAD.left - PAD.right
  const plotHeight = PAD.bottom - PAD.top
  const step = plotWidth / Math.max(values.length, 1)
  const yOf = (value: number) => PAD.bottom - (value / max) * plotHeight
  const points = values.map((value, index) => ({
    x: PAD.left + step * (index + 0.5),
    y: yOf(value),
  }))
  const line = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(' ')
  const area = `${line} L${(WIDTH - PAD.right).toFixed(1)} ${PAD.bottom} L${PAD.left} ${PAD.bottom} Z`
  const labels = [
    0,
    Math.floor((days.length - 1) / 3),
    Math.floor(((days.length - 1) * 2) / 3),
    days.length - 1,
  ]
  const barWidth = Math.min(18, Math.max(2.5, step * 0.56))
  // 只有一两天时画面积图会被拉成横跨整宽的三角形，改为窄柱
  const drawBars = kind === 'bar' || values.length <= 3

  useEffect(() => {
    if (selected === null) {
      return
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setSelected(null)
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [selected])

  const active = selected !== null ? points[selected] : null
  const flip = active ? active.x > WIDTH * 0.62 : false

  return (
    <div ref={wrapRef} className={styles.chartWrap}>
      <svg
        className={styles.chart}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={series.map((item) => item.label).join(', ')}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          const x = ((event.clientX - rect.left) / rect.width) * WIDTH
          const index = Math.min(
            Math.max(Math.floor((x - PAD.left) / step), 0),
            values.length - 1
          )
          setSelected((current) => (current === index ? null : index))
        }}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.55} />
            <stop offset="100%" stopColor={color} stopOpacity={0.05} />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((ratio) => {
          const y = PAD.bottom - plotHeight * ratio
          return (
            <g key={ratio}>
              <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y} y2={y} className={styles.gridLine} />
              <text x={PAD.left - 6} y={y + 4} textAnchor="end" className={styles.axisText}>
                {tickText(max * ratio, series[0]?.format)}
              </text>
            </g>
          )
        })}
        {labels.map((index) => (
          <text
            key={index}
            x={PAD.left + step * (index + 0.5)}
            y={HEIGHT - 8}
            textAnchor="middle"
            className={styles.axisText}
          >
            {days[index]?.date.slice(5).replace('-', '/') ?? ''}
          </text>
        ))}
        {!drawBars ? (
          <>
            <path d={area} fill={`url(#${gradientId})`} />
            <path d={line} fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" />
          </>
        ) : (
          points.map((point, index) => (
            <rect
              key={index}
              x={point.x - barWidth / 2}
              y={point.y}
              width={barWidth}
              height={Math.max(PAD.bottom - point.y, values[index] > 0 ? 1.5 : 0)}
              rx={1.5}
              fill={color}
            />
          ))
        )}
        {active ? (
          <>
            <line
              x1={active.x}
              x2={active.x}
              y1={PAD.top}
              y2={PAD.bottom}
              className={styles.selectedLine}
            />
            <circle cx={active.x} cy={active.y} r={3.2} className={styles.selectedDot} />
          </>
        ) : null}
      </svg>
      {active && selected !== null ? (
        <div
          className={clsx(styles.tip, flip && styles.tipLeft)}
          style={{ left: `${(active.x / WIDTH) * 100}%`, top: `${(active.y / HEIGHT) * 100}%` }}
        >
          <div className={styles.tipDate}>{days[selected]?.date}</div>
          {series.map((item) => (
            <div key={item.label} className={styles.tipRow}>
              <span className={styles.tipDot} style={{ backgroundColor: item.color }} />
              <span className={styles.tipLabel}>{item.label}</span>
              <span className={styles.tipValue}>
                {formatValue(item.values[selected] ?? 0, item.format)}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

const Metric = ({ label, value, unit }: { label: string; value: string; unit?: string }) => (
  <div className={styles.metric}>
    <div className={styles.metricLabel}>{label}</div>
    <div className={styles.metricValue}>
      {value}
      {unit ? <span className={styles.metricUnit}>{unit}</span> : null}
    </div>
  </div>
)

const RANGE_OPTIONS: { kind: UsageRangeKind; label: TranslationKey }[] = [
  { kind: 'today', label: 'usageRangeToday' },
  { kind: 'yesterday', label: 'usageRangeYesterday' },
  { kind: '7d', label: 'usageRange7d' },
  { kind: '30d', label: 'usageRange30d' },
  { kind: 'month', label: 'usageRangeMonth' },
  { kind: 'lastMonth', label: 'usageRangeLastMonth' },
  { kind: 'custom', label: 'usageRangeCustom' },
]

const isoDate = (epoch: number) => new Date((epoch + 8 * 3600) * 1000).toISOString().slice(0, 10)

const defaultCustom = () => {
  const range = buildRange('7d')
  return { start: isoDate(range.start), end: isoDate(range.end - 86_400) }
}

const RangeMenu = ({
  anchor,
  kind,
  custom,
  onApply,
  onCustom,
  onClose,
}: {
  anchor: HTMLElement | null
  kind: UsageRangeKind
  custom: { start: string; end: string }
  onApply: (kind: UsageRangeKind, custom: { start: string; end: string }) => void
  /** 自定义日期改用独立弹窗，避免下拉在窄屏上被裁切 */
  onCustom: () => void
  onClose: () => void
}) => {
  const t = useTranslate()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (ref.current && !ref.current.contains(target) && !anchor?.contains(target)) {
        onClose()
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [anchor, onClose])

  if (!anchor) {
    return null
  }
  const rect = anchor.getBoundingClientRect()
  const width = 236
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
  // 下方空间不够时向上弹，并限制高度，避免「应用」按钮跑到屏幕外
  const spaceBelow = window.innerHeight - rect.bottom - 16
  const openUp = spaceBelow < 460 && rect.top > spaceBelow
  const position = openUp
    ? { left, bottom: window.innerHeight - rect.top + 6, width, maxHeight: Math.min(480, rect.top - 16) }
    : { left, top: rect.bottom + 6, width, maxHeight: Math.min(480, spaceBelow) }

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={t('usagePeriod')}
      className={styles.rangeMenu}
      style={position}
    >
      {RANGE_OPTIONS.map((option) => (
        <button
          key={option.kind}
          type="button"
          role="menuitemradio"
          aria-checked={kind === option.kind}
          className={clsx(styles.rangeItem, kind === option.kind && styles.rangeItemActive)}
          onClick={() => {
            if (option.kind === 'custom') {
              onCustom()
              return
            }
            onApply(option.kind, custom)
            onClose()
          }}
        >
          {t(option.label)}
          {kind === option.kind ? <span className={styles.rangeCheck}>✓</span> : null}
        </button>
      ))}
    </div>,
    document.body
  )
}

const CustomRangeDialog = ({
  initial,
  onApply,
  onClose,
}: {
  initial: { start: string; end: string }
  onApply: (custom: { start: string; end: string }) => void
  onClose: () => void
}) => {
  const t = useTranslate()
  const [start, setStart] = useState(initial.start)
  const [end, setEnd] = useState(initial.end)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return createPortal(
    <div className={styles.customMask} onClick={onClose}>
      <div
        className={styles.customDialog}
        role="dialog"
        aria-modal="true"
        aria-label={t('usageRangeCustom')}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.customTitle}>{t('usageRangeCustom')}</div>
        <label className={styles.customField}>
          <span>{t('usageRangeStart')}</span>
          <input type="date" value={start} max={end} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className={styles.customField}>
          <span>{t('usageRangeEnd')}</span>
          <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <div className={styles.customActions}>
          <Button variant="outlined" size="s" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            size="s"
            disabled={!start || !end || end < start}
            onClick={() => {
              onApply({ start, end })
              onClose()
            }}
          >
            {t('usageRangeApply')}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; kind: 'expired' | 'network' | 'invalid' }
  | { status: 'ready'; report: UsageReport }

const RANGE_LABEL_KEY: Record<UsageRangeKind, TranslationKey> = {
  today: 'usageRangeToday',
  yesterday: 'usageRangeYesterday',
  '7d': 'usageRange7d',
  '30d': 'usageRange30d',
  month: 'usageRangeMonth',
  lastMonth: 'usageRangeLastMonth',
  custom: 'usageRangeCustom',
}

/** 设置 → 查询用量：有 UserToken 时自动读取 platform.deepseek.com 的真实用量 */
export const UsagePanel = ({ onGoToToken }: { onGoToToken?: () => void }) => {
  const t = useTranslate()
  const userToken = useSettings((state) => state.userToken)
  const [rangeKind, setRangeKind] = useState<UsageRangeKind>('30d')
  const [custom, setCustom] = useState(defaultCustom)
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState<State>({ status: 'idle' })
  const [rangeAnchor, setRangeAnchor] = useState<HTMLButtonElement | null>(null)
  const [rangeOpen, setRangeOpen] = useState(false)
  const [customOpen, setCustomOpen] = useState(false)
  const range = useMemo(() => buildRange(rangeKind, custom), [rangeKind, custom])
  const rangeKey = `${range.start}-${range.end}`

  useEffect(() => {
    if (!userToken) {
      setState({ status: 'idle' })
      return
    }
    let cancelled = false
    setState({ status: 'loading' })
    const activeRange: UsageRange = buildRange(rangeKind, custom)
    fetchUsageReport(userToken, activeRange)
      .then((report) => {
        if (!cancelled) {
          setState({ status: 'ready', report })
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState({
            status: 'error',
            kind: error instanceof UsageError ? error.kind : 'invalid',
          })
        }
      })
    return () => {
      cancelled = true
    }
    // rangeKey 覆盖起止时间，避免同一个对象每次渲染都触发重新拉取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userToken, nonce, rangeKey])

  const errorText = (kind: 'expired' | 'network' | 'invalid') => {
    if (kind === 'expired') {
      return t('usageTokenExpired')
    }
    if (kind === 'network') {
      return t('usageNetworkFailed')
    }
    return t('usageInvalid')
  }
  const metricLabel = (key: string) => {
    const label = METRIC_LABELS[key]
    return label ? t(label) : key
  }

  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <div>
          <div className={styles.title}>{t('usageTitle')}</div>
          <div className={styles.subtitle}>{t('usageSubtitle')}</div>
        </div>
        {userToken ? (
          <Button
            variant="outlined"
            size="s"
            className={styles.refresh}
            aria-label={t('usageRefresh')}
            disabled={state.status === 'loading'}
            onClick={() => setNonce((value) => value + 1)}
          >
            <IconRefreshOutline16 />
          </Button>
        ) : null}
      </div>

      {!userToken ? (
        <div className={styles.notice}>
          <div className={styles.noticeTitle}>{t('usageNoToken')}</div>
          <div className={styles.noticeBody}>{t('usageNoTokenHint')}</div>
          {onGoToToken ? (
            <Button variant="outlined" size="s" onClick={onGoToToken}>
              {t('usageGoToToken')}
            </Button>
          ) : null}
        </div>
      ) : state.status === 'loading' || state.status === 'idle' ? (
        <div className={styles.notice}>
          <div className={styles.loadingBar} />
          <div className={styles.noticeBody}>{t('usageLoading')}</div>
        </div>
      ) : state.status === 'error' ? (
        <div className={clsx(styles.notice, styles.noticeError)} role="alert">
          <div className={styles.noticeTitle}>{errorText(state.kind)}</div>
          <div className={styles.noticeBody}>{t('usageErrorHint')}</div>
          {state.kind === 'expired' && onGoToToken ? (
            <Button variant="outlined" size="s" onClick={onGoToToken}>
              {t('usageGoToToken')}
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <div className={styles.balanceCard}>
            <div className={styles.balanceTop}>
              <div className={styles.balanceLabel}>{t('usageBalance')}</div>
              <button type="button" className={styles.topUp} onClick={() => void openTopUp()}>
                {t('usageTopUp')}
              </button>
            </div>
            <div className={styles.balanceValue}>
              {symbolOf(state.report.currency)}
              {money(state.report.balance)}
              <span className={styles.balanceCurrency}>{state.report.currency}</span>
            </div>
            {state.report.granted > 0 ? (
              <div className={styles.balanceExtra}>
                {t('usageGranted')} {symbolOf(state.report.currency)}
                {money(state.report.granted)}
              </div>
            ) : null}
          </div>

          <div className={styles.toolbar}>
            <button
              ref={setRangeAnchor}
              type="button"
              className={styles.periodChip}
              aria-haspopup="menu"
              aria-expanded={rangeOpen}
              onClick={() => setRangeOpen((open) => !open)}
            >
              {t('usagePeriod')} · {t(RANGE_LABEL_KEY[rangeKind])}
              <IconChevronDownOutline14 />
            </button>
            <span className={styles.updated}>
              {new Date(state.report.fetchedAt).toLocaleTimeString('zh-CN', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>

          <div className={styles.metrics}>
            <Metric
              label={t('usageCost')}
              value={`${symbolOf(state.report.currency)}${money(state.report.totals.cost)}`}
              unit={state.report.currency}
            />
            <Metric
              label={t('usageRequests')}
              value={count(state.report.totals.requests)}
              unit={t('usageTimes')}
            />
            <Metric label={t('usageTokens')} value={count(state.report.totals.tokens)} />
          </div>

          <div className={styles.card}>
            <div className={styles.cardHead}>
              <span className={styles.cardTitle}>
                {t('usageCost')}（{state.report.currency}）
              </span>
              <span className={styles.cardValue}>
                {symbolOf(state.report.currency)}
                {money(state.report.totals.cost)}
              </span>
            </div>
            <UsageChart
              days={state.report.days}
              values={state.report.days.map((day) => day.cost)}
              kind="bar"
              color="#f97316"
              series={[
                {
                  label: t('usageCost'),
                  values: state.report.days.map((day) => day.cost),
                  color: '#f97316',
                  format: 'money',
                },
              ]}
            />
          </div>

          {state.report.models.length === 0 ? (
            <div className={styles.notice}>
              <div className={styles.noticeBody}>{t('usageEmpty')}</div>
            </div>
          ) : (
            state.report.models.map((model) => (
              <section key={model.model} className={styles.modelSection}>
                <div className={styles.modelName}>{model.model}</div>
                <div className={styles.modelGrid}>
                  <div className={styles.card}>
                    <div className={styles.cardHead}>
                      <span className={styles.cardTitle}>{t('usageRequests')}</span>
                      <span className={styles.cardValue}>{count(model.requests)}</span>
                    </div>
                    <UsageChart
                      days={model.days}
                      values={model.days.map((day) => day.requests)}
                      kind="area"
                      color="#3b82f6"
                      series={[
                        {
                          label: t('usageRequests'),
                          values: model.days.map((day) => day.requests),
                          color: '#3b82f6',
                        },
                      ]}
                    />
                  </div>
                  {model.tokens > 0 ? (
                    <div className={styles.card}>
                      <div className={styles.cardHead}>
                        <span className={styles.cardTitle}>{t('usageTokens')}</span>
                        <span className={styles.cardValue}>{count(model.tokens)}</span>
                      </div>
                      <UsageChart
                        days={model.days}
                        values={model.days.map((day) => day.tokens)}
                        kind="bar"
                        color="#93c5fd"
                        series={[
                          {
                            label: t('usageInputHit'),
                            values: model.days.map((day) => day.cacheHit),
                            color: '#93c5fd',
                          },
                          {
                            label: t('usageInputMiss'),
                            values: model.days.map((day) => day.cacheMiss),
                            color: '#3b82f6',
                          },
                          {
                            label: t('usageOutput'),
                            values: model.days.map((day) => day.output),
                            color: '#1d4ed8',
                          },
                        ]}
                      />
                    </div>
                  ) : null}
                  {model.metrics.map((metric) => (
                    <div key={metric.key} className={styles.card}>
                      <div className={styles.cardHead}>
                        <span className={styles.cardTitle}>{metricLabel(metric.key)}</span>
                        <span className={styles.cardValue}>{count(metric.total)}</span>
                      </div>
                      <UsageChart
                        days={model.days}
                        values={metric.days}
                        kind="area"
                        color="#60a5fa"
                        series={[
                          {
                            label: metricLabel(metric.key),
                            values: metric.days,
                            color: '#60a5fa',
                          },
                        ]}
                      />
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
          <div className={styles.footnote}>{t('usageFootnote', { days: range.days })}</div>
        </>
      )}

      {rangeOpen ? (
        <RangeMenu
          anchor={rangeAnchor}
          kind={rangeKind}
          custom={custom}
          onApply={(nextKind, nextCustom) => {
            setRangeKind(nextKind)
            setCustom(nextCustom)
          }}
          onCustom={() => {
            setRangeOpen(false)
            setCustomOpen(true)
          }}
          onClose={() => setRangeOpen(false)}
        />
      ) : null}
      {customOpen ? (
        <CustomRangeDialog
          initial={custom}
          onApply={(nextCustom) => {
            setCustom(nextCustom)
            setRangeKind('custom')
          }}
          onClose={() => setCustomOpen(false)}
        />
      ) : null}
    </div>
  )
}
