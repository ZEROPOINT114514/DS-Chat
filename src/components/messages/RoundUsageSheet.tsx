import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { formatUnitPrice, formatYuan, type CostBreakdown } from '../../services/cost.js'
import { IconChartOutline16 } from '../base/icons.js'
import styles from './RoundUsageSheet.module.css'

const count = (value: number) => Math.round(value).toLocaleString('zh-CN')

const Line = ({ left, name, value }: { left?: string; name?: string; value: string }) => (
  <div className={styles.line}>
    <span className={styles.name}>{left ?? ''}</span>
    <span className={styles.key}>{name ?? ''}</span>
    <span className={styles.value}>{value}</span>
  </div>
)

/** 每轮回答下方的「用量」明细：累计额度 + 本轮额度 + 三段计价 */
export const RoundUsageSheet = ({
  open,
  round,
  cumulative,
  onClose,
}: {
  open: boolean
  round: CostBreakdown
  cumulative: number
  onClose: () => void
}) => {
  const t = useTranslate()

  useEffect(() => {
    if (!open) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) {
    return null
  }

  return createPortal(
    <div className={styles.mask} role="presentation" onClick={onClose}>
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={t('roundUsage')}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.handle} />
        <div className={styles.header}>
          <span className={styles.headerLabel}>
            <IconChartOutline16 />
            {t('usageUpToRound')}
            <span className={styles.badge}>{round.peak ? t('usagePeak') : t('usageOffPeak')}</span>
          </span>
          <span className={styles.headerValue}>
            {formatYuan(cumulative)}
            <span className={styles.unit}>{t('usageYuan')}</span>
          </span>
        </div>
        <div className={styles.roundRow}>
          <span className={styles.roundLabel}>{t('usageThisRound')}</span>
          <span className={styles.roundValue}>
            {formatYuan(round.total)} {t('usageYuan')}
          </span>
        </div>

        <div className={styles.table}>
          <div className={styles.block}>
            <Line
              left={t('usageInput')}
              name={t('usageUnitPrice')}
              value={`${formatUnitPrice(round.unit.hit)} ${t('usagePerMillion')}`}
            />
            <Line
              left={t('usageInputHit')}
              name={t('usageAmountLabel')}
              value={`${count(round.tokens.hit)} tokens`}
            />
            <Line name={t('usageMoney')} value={`${formatYuan(round.amounts.hit)} ${t('usageYuan')}`} />
          </div>
          <div className={styles.block}>
            <Line
              left={t('usageInput')}
              name={t('usageUnitPrice')}
              value={`${formatUnitPrice(round.unit.miss)} ${t('usagePerMillion')}`}
            />
            <Line
              left={t('usageInputMiss')}
              name={t('usageAmountLabel')}
              value={`${count(round.tokens.miss)} tokens`}
            />
            <Line name={t('usageMoney')} value={`${formatYuan(round.amounts.miss)} ${t('usageYuan')}`} />
          </div>
          <div className={styles.block}>
            <Line
              left={t('usageOutput')}
              name={t('usageUnitPrice')}
              value={`${formatUnitPrice(round.unit.output)} ${t('usagePerMillion')}`}
            />
            <Line name={t('usageAmountLabel')} value={`${count(round.tokens.output)} tokens`} />
            <Line name={t('usageMoney')} value={`${formatYuan(round.amounts.output)} ${t('usageYuan')}`} />
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
