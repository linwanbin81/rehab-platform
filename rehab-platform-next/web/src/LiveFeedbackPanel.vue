<script setup lang="ts">
import type { LiveFeedback } from './live-feedback.ts'
defineProps<{ feedback: LiveFeedback; voiceEnabled: boolean; voiceSupported: boolean; voiceProblem: string }>()
const emit = defineEmits<{ voice: [enabled: boolean] }>()
const labels = { instruction: '动作引导', observation: '动作观察', unavailable: '暂无法判断', deviation: '具体偏差', success: '符合已检查要求', paused: '已暂停' }
</script>

<template>
  <section class="live-coach" :class="'coach-' + feedback.kind" aria-label="训练即时提示" :data-feedback-kind="feedback.kind" :data-feedback-key="feedback.key">
    <div class="coach-symbol" aria-hidden="true">{{ feedback.kind === 'deviation' ? '!' : feedback.kind === 'unavailable' ? '?' : feedback.kind === 'success' ? '✓' : '·' }}</div>
    <div class="coach-message"><p class="coach-label">{{ labels[feedback.kind] }}</p>
      <h2 role="status" aria-live="polite" aria-atomic="true">{{ feedback.title }}</h2><p class="coach-detail">{{ feedback.detail }}</p>
    </div>
    <div class="coach-voice"><label><input type="checkbox" :checked="voiceEnabled" :disabled="!voiceSupported" @change="emit('voice', ($event.target as HTMLInputElement).checked)" />语音提醒</label>
      <p v-if="!voiceSupported">当前浏览器不支持语音，文字提醒正常。</p>
      <p v-else-if="voiceProblem" role="status">{{ voiceProblem }}</p>
    </div>
  </section>
</template>
