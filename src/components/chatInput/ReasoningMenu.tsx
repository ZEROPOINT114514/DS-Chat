import clsx from 'clsx'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import type { ReasoningEffort } from '../../services/settings.js'
import { IconCheckOutline16 } from '../base/icons.js'
import styles from './ChatInput.module.css'

const LEVELS: ReasoningEffort[] = ['low', 'high', 'max']

const LABELS: Record<ReasoningEffort, TranslationKey> = {
  low: 'reasoningEffortLow',
  high: 'reasoningEffortHigh',
  max: 'reasoningEffortMax',
}

const HINTS: Record<ReasoningEffort, TranslationKey> = {
  low: 'reasoningEffortLowHint',
  high: 'reasoningEffortHighHint',
  max: 'reasoningEffortMaxHint',
}

/**
 * 推理等级菜单：输入框圆角容器会裁切浮层，所以挂到 body 上按按钮位置固定定位。
 * 点击外部、Esc、滚动都收起。
 */
export const ReasoningMenu = ({
  anchor,
  value,
  onSelect,
  onClose,
}: {
  anchor: HTMLElement | null
  value: ReasoningEffort
  onSelect: (level: ReasoningEffort) => void
  onClose: () => void
}) => {
  const t = useTranslate()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const node = ref.current
      const target = event.target as Node
      if (node && !node.contains(target) && !anchor?.contains(target)) {
        onClose()
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    const dismiss = () => onClose()
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', dismiss)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
    }
  }, [anchor, onClose])

  if (!anchor) {
    return null
  }
  const rect = anchor.getBoundingClientRect()
  const width = 184
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={t('reasoningEffort')}
      className={styles.effortMenu}
      style={{ left, bottom: window.innerHeight - rect.top + 8, width }}
    >
      <div className={styles.effortTitle}>{t('reasoningEffort')}</div>
      {LEVELS.map((level) => (
        <button
          key={level}
          type="button"
          role="menuitemradio"
          aria-checked={value === level}
          className={clsx(styles.effortItem, value === level && styles.effortItemActive)}
          onClick={() => {
            onSelect(level)
            onClose()
          }}
        >
          <span className={styles.effortItemText}>
            <span>{t(LABELS[level])}</span>
            <span className={styles.effortHint}>{t(HINTS[level])}</span>
          </span>
          {value === level ? <IconCheckOutline16 /> : null}
        </button>
      ))}
    </div>,
    document.body
  )
}
