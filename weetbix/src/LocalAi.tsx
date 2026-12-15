import { useState } from 'react'
import { SettingsStatus } from './SettingsKit'
import { SettingsToggle } from './SettingsToggle'

/**
 * Settings → Storage → Models: the notes model and the search model beside it (localAi.mjs). Off, they are neither
 * downloaded nor used, so the list below lets them be removed. It takes effect when the app starts, so it restarts.
 */
export function LocalAi() {
  const on = !window.yogurt.models.aiOff
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const toggle = async () => {
    setBusy(true); setMessage(undefined)
    const result = await window.yogurt.models.setAi(!on).catch(() => 'failed' as const)
    if (result === 'restarting') { setMessage('Restarting Yogurt…'); return }
    setBusy(false)
    setMessage(result === 'recording' ? 'Try again once the recording and its transcript are finished.' : 'Couldn’t save your changes')
  }
  return <div className="settings-group"><div className="settings-row" data-testid="local-ai">
    <div className="settings-row-copy">
      <span className="settings-label">Summaries and Ask on this computer</span>
      <p className="settings-description">{on
        ? 'Turn off to only record and transcribe. Yogurt restarts, and then you can remove the models for this below.'
        : 'Off: Yogurt only records and transcribes. An AI app connected in Settings can write summaries and titles. Turning this on restarts Yogurt and downloads the models again.'}</p>
      {message && <SettingsStatus>{message}</SettingsStatus>}
    </div>
    <SettingsToggle data-testid="local-ai-toggle" role="switch" aria-checked={on} aria-label="Summaries and Ask on this computer"
      disabled={busy} onClick={toggle} className="settings-toggle"><span className="settings-toggle-knob" /></SettingsToggle>
  </div></div>
}
