import clsx from 'clsx'
import { useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { setUserToken, useSettings } from '../../services/settings.js'
import { useTranslate } from '../../i18n/index.js'
import { IconEditOutline16, IconHelpOutline16 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import styles from './Settings.module.css'

/**
 * UserToken：平台登录态，只用于读取已发生的用量与余额。
 * 样式与 API Key 一致：保存后只显示掩码，点编辑才重新输入；说明右侧的问号展开帮助。
 */
export const UserTokenField = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const userToken = useSettings((state) => state.userToken)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)

  const save = () => {
    const token = value.trim()
    if (!token) {
      return
    }
    setUserToken(token)
    setValue('')
    setEditing(false)
  }

  return (
    <div className={styles.cell}>
      <div className={styles.apiKey}>
        <div className={styles.label}>{t('userTokenLabel')}</div>
        <div className={styles.descRow}>
          <span className={styles.description}>{t('userTokenDescription')}</span>
          <button
            type="button"
            className={clsx(styles.helpButton, helpOpen && styles.helpButtonActive)}
            aria-label={t('userTokenHelpTitle')}
            aria-expanded={helpOpen}
            onClick={() => setHelpOpen((open) => !open)}
          >
            <IconHelpOutline16 />
          </button>
        </div>
        {helpOpen ? (
          <div className={styles.helpPanel} role="region" aria-label={t('userTokenHelpTitle')}>
            <div className={styles.helpSection}>
              <div className={styles.helpTitle}>{t('userTokenWhyTitle')}</div>
              <p className={styles.helpText}>{t('userTokenWhyBody')}</p>
            </div>
            <div className={styles.helpSection}>
              <div className={styles.helpTitle}>{t('userTokenHowTitle')}</div>
              <ol className={styles.helpSteps}>
                <li>{t('userTokenHowStep1')}</li>
                <li>{t('userTokenHowStep2')}</li>
                <li>{t('userTokenHowStep3')}</li>
                <li>{t('userTokenHowStep4')}</li>
              </ol>
              <p className={styles.helpText}>{t('userTokenJsonHint')}</p>
            </div>
          </div>
        ) : null}

        {userToken && !editing ? (
          <div className={styles.apiKeySaved}>
            <span className={styles.apiKeyMask}>{'*'.repeat(Math.min(userToken.length, 32))}</span>
            <IconButton
              tone="primary"
              icon={<IconEditOutline16 />}
              tooltip={t('userTokenEdit')}
              onClick={() => setEditing(true)}
            />
          </div>
        ) : (
          <div className={styles.apiKeyInput}>
            <input
              type="password"
              placeholder={t('userTokenPlaceholder')}
              autoComplete="off"
              spellCheck={false}
              autoFocus={!isMobile || editing}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  save()
                }
              }}
              onBlur={() => {
                if (userToken && !value.trim()) {
                  setEditing(false)
                }
              }}
            />
            {value.trim() ? (
              <>
                <span className={styles.divider} />
                <button
                  type="button"
                  className={styles.confirm}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={save}
                >
                  {t('confirm')}
                </button>
              </>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
}
