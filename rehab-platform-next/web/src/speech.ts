import type { LiveFeedback } from './live-feedback.ts'

export type SpeechPort = { speak: (text: string, onFailure: (reason: string) => void) => void; cancel: () => void }
export function createVoiceCoach(port?: SpeechPort, onProblem?: (reason: string) => void) {
  let enabled = true, disposed = false, generation = 0, activeKey: string | null = null, lastTime = -Infinity
  const spoken = new Map<string, number>()
  function stop() {
    generation++
    if (activeKey) { activeKey = null; port?.cancel() }
  }
  return {
    stop,
    setEnabled(value: boolean) {
      if (enabled !== value && value) { spoken.clear(); lastTime = -Infinity }
      enabled = value
      if (!value) stop()
    },
    dispose() { disposed = true; stop() },
    offer(value: LiveFeedback, now: number) {
      if (!port || disposed || !enabled) return
      if (activeKey && activeKey !== value.key) stop()
      if (!value.speech) { stop(); return }
      if (now - lastTime < 3 || now - (spoken.get(value.key) ?? -Infinity) < 8) return
      stop()
      const token = ++generation
      activeKey = value.key; lastTime = now; spoken.set(value.key, now)
      const failed = (reason: string) => {
        if (disposed || token !== generation) return
        stop(); enabled = false; onProblem?.(reason)
      }
      try { port.speak(value.speech, failed) } catch { failed('当前设备语音暂不可用，请使用文字提醒或重新开启语音。') }
    },
  }
}

export function browserSpeechPort(): SpeechPort | undefined {
  if (typeof window === 'undefined' || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return
  const synthesis = window.speechSynthesis
  return {
    cancel() { synthesis.cancel() },
    speak(text, onFailure) {
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'zh-CN'; utterance.rate = 1
      const chinese = synthesis.getVoices().find(voice => /^zh(-|_)/i.test(voice.lang))
      if (chinese) utterance.voice = chinese
      utterance.onerror = event => { if (!['canceled','interrupted'].includes(event.error)) onFailure('当前设备语音暂不可用，请使用文字提醒或重新开启语音。') }
      synthesis.speak(utterance)
    },
  }
}
