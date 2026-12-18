<script setup lang="ts">
import { nextTick, ref, shallowRef } from 'vue'
import CameraTraining from './CameraTraining.vue'
import LandscapeIntro from './LandscapeIntro.vue'
import Workspace from './Workspace.vue'
import { nextAssignedSet, WORKSPACE_TOKEN_KEY, type CameraAssignment } from './workspace.ts'

const introKey = 'rehab.intro.entered'
const introVisible = ref(!sessionStorage.getItem(introKey) && !sessionStorage.getItem(WORKSPACE_TOKEN_KEY))
const assignment = shallowRef<CameraAssignment>()
const camera = ref<InstanceType<typeof CameraTraining>>()
const recentReportId = ref<number>()
const message = ref('')

async function enterPlatform() {
  sessionStorage.setItem(introKey, '1')
  introVisible.value = false
  window.scrollTo(0, 0)
  await nextTick()
  document.getElementById('workspace-username')?.focus({ preventScroll: true })
}

async function returnToIntro() {
  sessionStorage.removeItem(introKey)
  introVisible.value = true
  window.scrollTo(0, 0)
  await nextTick()
  document.getElementById('intro-start')?.focus({ preventScroll: true })
}

function openWorkspace() {
  if (camera.value?.hasUnsaved) {
    message.value = '本组仍有未保存的采集。请先结束并保存，或取消本组再返回工作台。'
    return
  }
  assignment.value = undefined
  message.value = ''
}

function startAssigned(selected: CameraAssignment) {
  assignment.value = selected
  message.value = ''
  window.scrollTo(0, 0)
}

function nextSet() {
  const current = assignment.value
  const number = current && nextAssignedSet(current)
  if (!current || !number || camera.value?.hasUnsaved) return
  startAssigned({ ...current, setNumber: number })
}

function rememberReport(id: number) {
  if (assignment.value) {
    recentReportId.value = id
    const current = assignment.value
    if (current.pendingSetNumbers) assignment.value = { ...current, pendingSetNumbers: current.pendingSetNumbers.filter(number => number !== current.setNumber) }
  }
  message.value = ''
}

function renewAssignment(token: string) {
  if (assignment.value) assignment.value = { ...assignment.value, token }
}
</script>

<template>
  <LandscapeIntro v-if="introVisible" @enter="enterPlatform" />
  <template v-else>
    <header class="site-header">
      <div class="header-inner">
        <div class="identity"><span class="brand-mark" aria-hidden="true"></span><span>舒展 <small>上肢康复训练</small></span></div>
        <nav v-if="assignment" class="app-nav" aria-label="平台导航">
          <button class="secondary small" @click="openWorkspace">训练工作台</button>
        </nav>
      </div>
    </header>
    <div v-if="message" class="workspace navigation-message" role="status">{{ message }}</div>
    <Workspace v-if="!assignment" :recent-report-id="recentReportId" @start="startAssigned" @intro="returnToIntro" />
    <CameraTraining v-else ref="camera" :key="assignment ? `${assignment.item.id}:${assignment.setNumber}` : 'trial'"
      :assignment="assignment" @saved="rememberReport" @next-set="nextSet" @reauthenticated="renewAssignment" @back="openWorkspace" />
  </template>
</template>
