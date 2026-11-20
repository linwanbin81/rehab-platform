<script setup lang="ts">
import { ref, watch } from 'vue'
import type { DemoProfile } from './demonstration.ts'

const props = defineProps<{ profile: DemoProfile }>()
const emit = defineEmits<{ ready: [ready: boolean]; play: []; pause: []; waiting: []; failure: [] }>()
const player = ref<HTMLVideoElement>()
const loaded = ref(false), failed = ref(false)
watch(loaded, value => emit('ready', value && !failed.value), { immediate: true })
function available() { failed.value = false; loaded.value = true }
function fail() { failed.value = true; loaded.value = false; emit('failure') }
function retry() { failed.value = false; loaded.value = false; player.value?.load() }
async function play(restart = false) {
  const element = player.value
  if (!element || !loaded.value || failed.value) throw new Error('请先重试示范视频，待加载完成后继续。')
  if (restart) element.currentTime = 0
  await element.play()
}
function pause() { player.value?.pause() }
defineExpose({ play, pause })
</script>

<template>
  <section class="camera-card demonstration-panel" aria-labelledby="demonstration-title">
    <div class="camera-title"><h2 id="demonstration-title">动作示范</h2><span class="indicator">循环播放 · 可随时暂停</span></div>
    <div class="demo-viewport">
      <video ref="player" :src="profile.video" controls loop playsinline preload="auto" data-testid="demonstration-video"
        :aria-label="profile.title + '示范视频'" @loadeddata="available" @canplay="available" @error="fail"
        @playing="emit('play')" @pause="emit('pause')" @waiting="emit('waiting')"></video>
    </div>
    <p v-if="failed" class="callout error" role="alert">示范视频暂时无法播放，本组已暂停。已采集内容保留，可重试或结束保存。
      <button class="secondary small" @click="retry">重试示范视频</button></p>
    <p v-else-if="!loaded" class="demo-caption" role="status">正在准备示范视频…</p>
    <p v-else class="demo-caption">跟随示范理解动作，幅度与节奏以个人计划为准。暂停视频也会暂停本组采集。</p>
    <details class="demo-details"><summary>动作准备与器械说明</summary>
      <p><strong>准备：</strong>{{ profile.setup }}</p><p><strong>机位：</strong>{{ profile.camera }}</p>
      <p><strong>器械：</strong>{{ profile.equipment }}</p><p>{{ profile.limitations }} {{ profile.source }}。</p>
    </details>
  </section>
</template>
