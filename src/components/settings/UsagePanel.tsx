import clsx from 'clsx'
import { useEffect, useId, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useSettings } from '../../services/settings.js'
import {
  fetchUsageReport,
  USAGE_DAYS,
  UsageError,
  type UsageDay,
  type UsageReport,
} from '../../services/usage.js'
import { IconRefreshOutline16 } from '../base/icons.js'
import { Button } from '../base/Button.js'
import styles from './UsagePanel.module.css'

const symbolOf = (currency: string) => (currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '¥')

const money = (value: number) => value.toFixed(2)

const count = (value: number) => Math.round(value).toLocaleString('zh-CN')

const tickText = (value: number) => {
  if (value >= 1_000_000) {
    return `${Math.round(value / 100_000) / 10}M`
  }
  if (value >= 1000) {
    return `${Math.round(value / 100) / 10}K`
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

/** 30 天折线 / 柱状图：纯 SVG，不引第三方图表库 */
const UsageChart = ({
  days,
  values,
  kind,
  color,
}: {
  days: UsageDay[]
  values: number[]
  kind: 'bar' | 'area'
  color: string
}) => {
  // useId 带冒号，直接拼进 url(#…) 在部分 WebView 里取不到渐变，去掉冒号更稳
  // useId 带冒号，直接拼进 url(#…) 在部分 WebView 里取不到渐变，去掉冒号更稳
  const gradientId = useId().replace(/:/g, '').replace(/:/g, '')
  const max = niceMax(Math.max(0, ...values))
  const plotWidth = WIDTH - PAD.left - PAD.right
  const plotHeight = PAD.bottom - PAD.top
  const step = plotWidth / Math.max(values.length, 1)
  const yOf = (value: number) => PAD.bottom - (value / max) * plotHeight
  const points = values.map((value, index) => ({
    x: PAD.left + step * (index + 0.5),
    y: yOf(value),
  }))
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ')
  const area = `${line} L${(PAD.left + plotWidth).toFixed(1)} ${PAD.bottom} L${PAD.left} ${PAD.bottom} Z`
  const labels = [0, Math.floor((days.length - 1) / 3), Math.floor(((days.length - 1) * 2) / 3), days.length - 1]
  const barWidth = Math.max(2.5, step * 0.56)

  return (
    <svg className={styles.chart} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-hidden="true">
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
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={y}
              y2={y}
              className={styles.gridLine}
            />
            <text x={PAD.left - 6} y={y + 4} textAnchor="end" className={styles.axisText}>
              {tickText(max * ratio)}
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
      {kind === 'area' ? (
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
    </svg>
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

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; kind: 'expired' | 'network' | 'invalid' }
  | { status: 'ready'; report: UsageReport }

/** 设置 → 查询用量：有 UserToken 时自动读取 platform.deepseek.com 的真实用量 */
export const UsagePanel = ({ onGoToToken }: { onGoToToken?: () => void }) => {
  const t = useTranslate()
  const userToken = useSettings((state) => state.userToken)
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState<State>({ status: 'idle' })

  useEffect(() => {
    if (!userToken) {
      setState({ status: 'idle' })
      return
    }
    let cancelled = false
    setState({ status: 'loading' })
    fetchUsageReport(userToken)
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
  }, [userToken, nonce])

  const errorText = (kind: 'expired' | 'network' | 'invalid') => {
    if (kind === 'expired') {
      return t('usageTokenExpired')
    }
    if (kind === 'network') {
      return t('usageNetworkFailed')
    }
    return t('usageInvalid')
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
            <div className={styles.balanceLabel}>{t('usageBalance')}</div>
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
            <span className={styles.periodChip}>
              {t('usagePeriod')} · {t('usagePeriod30')}
            </span>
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
                    />
                  </div>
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
                    />
                  </div>
                </div>
              </section>
            ))
          )}
        </>
      )}
      <div className={styles.footnote}>{t('usageFootnote', { days: USAGE_DAYS })}</div>
    </div>
  )
}
