<script lang="ts">
export type { CameraAssignment, PlanItem } from './workspace.ts'
</script>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { EXERCISES, type Exercise, type Side, type Target } from './motion.ts'
import {
  buildPlanPayload, MODE_LABEL, REVIEW_STATUS_LABEL, ROLE_LABEL, SIDE_LABEL, TARGET_FIELDS,
  WORKSPACE_TOKEN_KEY, WorkspaceError, workspaceRequest, unfinishedSets,
  type Actor, type CameraAssignment, type Plan, type PlanDraft, type PlanDraftItem, type PlanItem,
  type ReportSummary, type ReportPage, type ReportStatistics, type ReviewStatus, type Role, type Trainee,
} from './workspace.ts'
import WorkspaceReport from './WorkspaceReport.vue'
import FlowerGame from './FlowerGame.vue'
import { demonstrationFor } from './demonstration.ts'
import { isShoulderExercise, type PostureTarget } from './shoulder.ts'

const props = defineProps<{ recentReportId?: number }>()
const emit = defineEmits<{ start: [assignment: CameraAssignment]; intro: [] }>()

type Panel = 'trainees' | 'plans' | 'reports' | 'accounts' | 'flower'
type Resource<T> = { data: T[]; loading: boolean; ready: boolean; error: string }

const panels: { key: Panel; label: string; roles: readonly Role[] }[] = [
  { key: 'accounts', label: '账号管理', roles: ['ADMIN'] },
  { key: 'trainees', label: '训练者', roles: ['ADMIN', 'GUIDE'] },
  { key: 'plans', label: '训练计划', roles: ['GUIDE', 'TRAINEE'] },
  { key: 'reports', label: '训练报告', roles: ['ADMIN', 'GUIDE', 'TRAINEE'] },
  { key: 'flower', label: '手势花园', roles: ['TRAINEE'] },
]
const introductions: Record<Role, string> = {
  ADMIN: '管理账号和指导关系，查看训练档案与报告。',
  GUIDE: '登记基线、发布训练计划并复核训练报告。',
  TRAINEE: '按计划进入摄像头跟练，查看记录与指导意见。',
}
const demos = [
  { username: 'trainee', label: '训练者' }, { username: 'teacher', label: '指导者' },
  { username: 'admin', label: '管理员' }, { username: 'trainee2', label: '训练者 2' },
  { username: 'teacher2', label: '指导者 2' },
]
const exerciseOptions = Object.entries(EXERCISES) as [Exercise, (typeof EXERCISES)[Exercise]][]
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
const todayLabel = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date())
const token = ref(sessionStorage.getItem(WORKSPACE_TOKEN_KEY) ?? '')
const actor = ref<Actor | null>(null)
const flowerGame = ref<InstanceType<typeof FlowerGame>>()
const activePanel = ref<Panel>('plans')
const checkingSession = ref(!!token.value)
const loginPending = ref(false)
const credentials = reactive({ username: '', password: '' })
const authError = ref('')
const actionMessage = ref('')
const actionError = ref('')
const actionPending = ref(false)
const trainees = reactive<Resource<Trainee>>({ data: [], loading: false, ready: false, error: '' })
const guides = reactive<Resource<Actor>>({ data: [], loading: false, ready: false, error: '' })
const plans = reactive<Resource<Plan>>({ data: [], loading: false, ready: false, error: '' })
const reports = reactive<Resource<ReportSummary>>({ data: [], loading: false, ready: false, error: '' })
const progress = reactive<Resource<ReportSummary>>({ data: [], loading: false, ready: false, error: '' })
const reportPage = ref(1)
const reportTotal = ref(0)
const reportSize = 10
const statistics = ref<ReportStatistics>()
const statisticsOpen = ref(false)
const statisticsLoading = ref(false)
const statisticsError = ref('')
let reportRequest = 0
let statisticsRequest = 0
const selectedTraineeId = ref<number | null>(null)
const selectedTrainee = computed(() => trainees.data.find(trainee => trainee.id === selectedTraineeId.value))
const eligibleTrainees = computed(() => trainees.data.filter(trainee => trainee.enabled !== false))
const assignGuideId = ref<number | null>(null)
const baseline = reactive<{ side: Side; note: string }>({ side: 'RIGHT', note: '' })
const planDraft = reactive<PlanDraft>({ traineeId: null, title: '', scheduledDate: localDate(), items: [] })
const account = reactive<{ username: string; password: string; displayName: string; role: 'GUIDE' | 'TRAINEE'; guideId: number | null }>({
  username: '', password: '', displayName: '', role: 'TRAINEE', guideId: null,
})
const selectedSets = reactive<Record<number, number>>({})
const selectedReportId = ref<number | null>(null)
const selectedReport = computed(() => [...reports.data, ...progress.data].find(report => report.id === selectedReportId.value))
const reviewFilter = ref<ReviewStatus | 'ALL'>('ALL')
const reportPages = computed(() => Math.max(1, Math.ceil(reportTotal.value / reportSize)))
const recentReportOpened = ref<number | null>(null)
const planScope = ref<'today' | 'all'>('today')
const todayPlans = computed(() => plans.data.filter(plan => plan.scheduledDate === localDate()))
const displayedPlans = computed(() => actor.value?.role !== 'TRAINEE' || planScope.value === 'all' ? plans.data : todayPlans.value)
const progressReady = computed(() => progress.ready && !progress.loading && !progress.error)
const latestTraining = computed(() => progress.data.reduce<ReportSummary | undefined>((latest, report) => {
  if (!latest) return report
  const difference = Date.parse(report.createdAt) - Date.parse(latest.createdAt)
  return difference > 0 || (difference === 0 && report.id > latest.id) ? report : latest
}, undefined))
function selectedSet(item: PlanItem) {
  return selectedSets[item.id] || unfinishedSets(item.sets, [...(reportBySet.value.get(item.id)?.keys() ?? [])])[0]
}
let mounted = true
const availablePanels = computed(() => panels.filter(panel => actor.value && panel.roles.includes(actor.value.role)))

function localDate() {
  const today = new Date()
  const twoDigits = (value: number) => String(value).padStart(2, '0')
  return [today.getFullYear(), twoDigits(today.getMonth() + 1), twoDigits(today.getDate())].join('-')
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : dateFormat.format(date)
}

function messageFor(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请重试。'
}

function selectDemo(username: string) {
  credentials.username = username
  credentials.password = 'Demo123!'
  authError.value = ''
}

function clearSession(message = '') {
  if (sessionStorage.getItem(WORKSPACE_TOKEN_KEY) === token.value) sessionStorage.removeItem(WORKSPACE_TOKEN_KEY)
  token.value = ''
  actor.value = null
  credentials.password = ''
  authError.value = message
  actionError.value = ''
  actionMessage.value = ''
  selectedTraineeId.value = null
  selectedReportId.value = null
  recentReportOpened.value = null
  reviewFilter.value = 'ALL'
  reportRequest++
  statisticsRequest++
  reportPage.value = 1
  reportTotal.value = 0
  statistics.value = undefined
  statisticsOpen.value = false
  statisticsLoading.value = false
  statisticsError.value = ''
  baseline.note = ''
  assignGuideId.value = null
  Object.assign(account, { username: '', password: '', displayName: '', role: 'TRAINEE', guideId: null })
  Object.assign(planDraft, { traineeId: null, title: '', scheduledDate: localDate(), items: [] })
  for (const key of Object.keys(selectedSets)) delete selectedSets[Number(key)]
  for (const resource of [trainees, guides, plans, reports, progress]) {
    Object.assign(resource, { data: [], loading: false, ready: false, error: '' })
  }
}

function expireSession(expiredToken: string) {
  if (mounted && expiredToken === token.value) clearSession('登录已失效，请重新登录。')
}

function activate(member: Actor) {
  actor.value = member
  activePanel.value = availablePanels.value[0]!.key
  void refreshWorkspace()
}

async function restoreSession() {
  if (!token.value) return
  const currentToken = token.value
  checkingSession.value = true
  authError.value = ''
  try {
    activate(await workspaceRequest<Actor>('/workspace/me', currentToken))
  } catch (error) {
    if (error instanceof WorkspaceError && error.status === 401) expireSession(currentToken)
    else authError.value = messageFor(error)
  } finally {
    checkingSession.value = false
  }
}

async function login() {
  if (loginPending.value) return
  loginPending.value = true
  authError.value = ''
  try {
    const result = await workspaceRequest<{ token: string; actor: Actor }>('/workspace/login', undefined, 'POST', {
      username: credentials.username.trim(), password: credentials.password,
    })
    if (!mounted) return
    token.value = result.token
    sessionStorage.setItem(WORKSPACE_TOKEN_KEY, result.token)
    credentials.password = ''
    activate(result.actor)
  } catch (error) {
    if (mounted) authError.value = messageFor(error)
  } finally {
    loginPending.value = false
  }
}

async function logout() {
  if (actionPending.value) return
  actionPending.value = true
  actionError.value = ''
  try {
    await workspaceRequest<void>('/workspace/logout', token.value, 'POST')
    if (mounted) clearSession()
  } catch (error) {
    if (!mounted) return
    if (error instanceof WorkspaceError && error.status === 401) clearSession()
    else actionError.value = messageFor(error)
  } finally {
    actionPending.value = false
  }
}

async function load<T>(resource: Resource<T>, path: string) {
  const currentToken = token.value
  if (!currentToken || resource.loading) return
  resource.loading = true
  resource.error = ''
  try {
    const result = await workspaceRequest<T[]>(path, currentToken)
    if (token.value !== currentToken) return
    resource.data = result
    resource.ready = true
  } catch (error) {
    if (token.value !== currentToken) return
    if (error instanceof WorkspaceError && error.status === 401) expireSession(currentToken)
    else resource.error = messageFor(error)
  } finally {
    if (token.value === currentToken) resource.loading = false
  }
}

function loadTrainees() { return load(trainees, '/workspace/trainees') }
function loadGuides() { return load(guides, '/workspace/guides') }
function loadPlans() { return load(plans, '/plans') }
function loadProgress() { return load(progress, '/training-progress') }

async function loadReports(page = 1) {
  const currentToken = token.value
  if (!currentToken) return
  const request = ++reportRequest
  const filter = reviewFilter.value === 'ALL' ? '' : 'review=' + reviewFilter.value
  const valid = () => mounted && request === reportRequest && currentToken === token.value
  reports.loading = true
  reports.error = ''
  try {
    const result = await workspaceRequest<ReportPage>(`/observation-pages?page=${page}&size=${reportSize}&${filter}`, currentToken)
    if (!valid()) return
    const lastPage = Math.max(1, Math.ceil(result.total / reportSize))
    if (page > lastPage) return await loadReports(lastPage)
    reports.data = result.items
    reports.ready = true
    reportPage.value = result.page
    reportTotal.value = result.total
  } catch (error) {
    if (!valid()) return
    if (error instanceof WorkspaceError && error.status === 401) expireSession(currentToken)
    else reports.error = messageFor(error)
  } finally {
    if (valid()) reports.loading = false
  }
}

async function loadStatistics() {
  const currentToken = token.value
  if (!currentToken) return
  const request = ++statisticsRequest
  const valid = () => mounted && request === statisticsRequest && currentToken === token.value
  const filter = reviewFilter.value === 'ALL' ? '' : '?review=' + reviewFilter.value
  statisticsLoading.value = true
  statisticsError.value = ''
  try {
    const result = await workspaceRequest<ReportStatistics>('/observation-statistics' + filter, currentToken)
    if (valid()) statistics.value = result
  } catch (error) {
    if (!valid()) return
    if (error instanceof WorkspaceError && error.status === 401) expireSession(currentToken)
    else statisticsError.value = messageFor(error)
  } finally {
    if (valid()) statisticsLoading.value = false
  }
}

function toggleStatistics(event: Event) {
  statisticsOpen.value = (event.currentTarget as HTMLDetailsElement).open
  if (statisticsOpen.value && !statistics.value && !statisticsLoading.value) void loadStatistics()
}

function refreshReports() {
  void loadReports(reportPage.value)
  if (statisticsOpen.value) void loadStatistics()
}

async function refreshWorkspace() {
  const role = actor.value?.role
  await Promise.all([
    role === 'TRAINEE' ? loadProgress() : null,
    role === 'TRAINEE' ? null : loadTrainees(),
    role === 'ADMIN' ? loadGuides() : loadPlans(),
  ])
}

function navigate(panel: Panel) {
  if (panel !== 'flower' && flowerGame.value?.hasUnsaved) {
    actionError.value = '请先结束并保存本次互动，或放弃记录后再切换。'
    return
  }
  activePanel.value = panel
  actionMessage.value = ''
  actionError.value = ''
  selectedReportId.value = null
  if (panel === 'reports') void loadReports()
}

function chooseTrainee(trainee: Trainee) {
  selectedTraineeId.value = trainee.id
  baseline.side = trainee.side ?? 'RIGHT'
  baseline.note = trainee.baseline ?? ''
  assignGuideId.value = trainee.guideId
  actionError.value = ''
  actionMessage.value = ''
}

function guideName(guideId: number | null) {
  if (!guideId) return '未分配'
  return guides.data.find(guide => guide.id === guideId)?.displayName ?? '指导者 #' + guideId
}

async function mutate(path: string, method: string, body: unknown, success: string, refresh: () => Promise<unknown>) {
  if (actionPending.value) return false
  const currentToken = token.value
  actionPending.value = true
  actionError.value = ''
  actionMessage.value = ''
  try {
    await workspaceRequest(path, currentToken, method, body)
    if (token.value !== currentToken) return false
    actionMessage.value = success
    await refresh()
    return token.value === currentToken
  } catch (error) {
    if (token.value !== currentToken) return false
    if (error instanceof WorkspaceError && error.status === 401) expireSession(currentToken)
    else actionError.value = messageFor(error)
    return false
  } finally {
    actionPending.value = false
  }
}

function saveBaseline() {
  if (selectedTrainee.value) {
    void mutate('/workspace/trainees/' + selectedTrainee.value.id + '/baseline', 'PUT', { ...baseline }, '已保存基线。', loadTrainees)
  }
}

function assignGuide() {
  if (selectedTrainee.value && assignGuideId.value) {
    void mutate('/workspace/trainees/' + selectedTrainee.value.id + '/guide', 'PUT', { guideId: assignGuideId.value }, '已更新指导关系。', loadTrainees)
  }
}

async function createAccount() {
  const { username, password, displayName, role, guideId } = account
  const saved = await mutate('/workspace/accounts', 'POST', {
    username: username.trim(), password, displayName: displayName.trim(), role,
    ...(role === 'TRAINEE' && guideId !== null ? { guideId } : {}),
  }, '已创建账号。', () => Promise.all([loadTrainees(), loadGuides()]))
  if (saved) Object.assign(account, { username: '', password: '', displayName: '', role: 'TRAINEE', guideId: null })
}

function toggleAccount(member: Actor | Trainee) {
  const enabled = member.enabled === false
  void mutate('/workspace/accounts/' + member.id, 'PATCH', { enabled },
    enabled ? '已启用账号。' : '已停用账号。', () => Promise.all([loadTrainees(), loadGuides()]))
}

function emptyTarget(): Target {
  return { angleMin: NaN, angleMax: NaN, cycleMin: NaN, cycleMax: NaN, hold: NaN }
}

function addPlanItem() {
  if (planDraft.items.length >= 20) return
  const side = trainees.data.find(trainee => trainee.id === planDraft.traineeId)?.side ?? 'RIGHT'
  planDraft.items.push({ exercise: 'assisted_abduction', side, mode: 'observe', sets: 1, reps: 5, target: emptyTarget() })
}

function planFor(trainee: Trainee) {
  const started = planDraft.traineeId !== null
  planDraft.traineeId = trainee.id
  if (!started && planDraft.items[0]) planDraft.items[0].side = trainee.side ?? 'RIGHT'
  navigate('plans')
}

function setTarget(item: PlanDraftItem, key: Exclude<keyof Target, 'posture'>, event: Event) {
  if (item.target) item.target[key] = (event.target as HTMLInputElement).valueAsNumber
}
const postureFields = [
  { key: 'elbowMin', label: '最小肘屈曲（°）', max: 180 }, { key: 'elbowMax', label: '最大肘屈曲（°）', max: 180 },
  { key: 'trunkMax', label: '最大躯干偏移（°）', max: 60 }, { key: 'shiftMax', label: '最大髋位移／躯干长度', max: 1 },
] as const
function togglePosture(item: PlanDraftItem, event: Event) {
  if (item.target) item.target.posture = (event.target as HTMLInputElement).checked ? { elbowMin: NaN, elbowMax: NaN, trunkMax: NaN, shiftMax: NaN } : undefined
}
function setPosture(item: PlanDraftItem, key: keyof PostureTarget, event: Event) {
  if (item.target?.posture) item.target.posture[key] = (event.target as HTMLInputElement).valueAsNumber
}

async function publishPlan() {
  if (actionPending.value) return
  try {
    const payload = buildPlanPayload(planDraft)
    const saved = await mutate('/plans', 'POST', payload, '已发布计划，训练者现在可以开练。', loadPlans)
    if (saved) {
      planDraft.title = ''
      planDraft.items = []
      addPlanItem()
    }
  } catch (error) {
    actionMessage.value = ''
    actionError.value = messageFor(error)
  }
}

const reportBySet = computed(() => {
  const result = new Map<number, Map<number, ReportSummary>>()
  for (const report of progress.data) {
    const itemReports = result.get(report.planItemId) ?? new Map<number, ReportSummary>()
    const previous = itemReports.get(report.setNumber)
    if (!previous || report.id > previous.id) itemReports.set(report.setNumber, report)
    result.set(report.planItemId, itemReports)
  }
  return result
})

const todayTraining = computed(() => {
  let total = 0
  let completed = 0
  let next: { plan: Plan; item: PlanItem; group: number } | undefined
  for (const plan of todayPlans.value) {
    for (const item of plan.items) {
      const pending = unfinishedSets(item.sets, [...(reportBySet.value.get(item.id)?.keys() ?? [])])
      total += item.sets
      completed += item.sets - pending.length
      if (!next && pending[0]) next = { plan, item, group: pending[0] }
    }
  }
  return { total, completed, next }
})

function beginPlan(plan: Plan, item: PlanItem, setNumber = selectedSet(item)) {
  if (!token.value || actor.value?.role !== 'TRAINEE' || !setNumber) return
  emit('start', { token: token.value, planTitle: plan.title, item, setNumber,
    pendingSetNumbers: unfinishedSets(item.sets, [...(reportBySet.value.get(item.id)?.keys() ?? [])]),
    traineeId: plan.traineeId, username: actor.value.username })
}

function configureTargets(plan: Plan) {
  planDraft.title = plan.title.slice(0, 75) + ' · 个人目标'
  planDraft.traineeId = plan.traineeId
  planDraft.scheduledDate = localDate()
  planDraft.items = plan.items.map(item => ({ exercise: item.exercise, side: item.side, sets: item.sets, reps: item.reps,
    mode: 'target', target: item.target ? { ...item.target, ...(item.target.posture ? { posture: { ...item.target.posture } } : {}) } : emptyTarget() }))
  navigate('plans')
  actionMessage.value = '已复制为新的目标计划草稿。请填写个人目标后发布；原计划和历史记录保留。'
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function openReport(id: number) {
  if (activePanel.value !== 'reports') navigate('reports')
  selectedReportId.value = id
}

function savedReview(id: number, status: ReviewStatus) {
  const summary = reports.data.find(report => report.id === id)
  if (summary) summary.reviewStatus = status
  refreshReports()
}

watch(selectedTrainee, trainee => {
  if (!trainee && trainees.ready && trainees.data[0]) chooseTrainee(trainees.data[0])
})
watch(() => trainees.data, records => {
  if (records[0] && !selectedTrainee.value) chooseTrainee(records[0])
})
watch([() => props.recentReportId, () => progress.data], ([id, summaries]) => {
  if (id && recentReportOpened.value !== id && actor.value?.role === 'TRAINEE' && summaries.some(report => report.id === id)) {
    recentReportOpened.value = id
    openReport(id)
  }
})
watch(reviewFilter, () => {
  statisticsRequest++
  statistics.value = undefined
  statisticsLoading.value = false
  statisticsError.value = ''
  if (activePanel.value === 'reports' && actor.value) {
    void loadReports()
    if (statisticsOpen.value) void loadStatistics()
  }
})

onMounted(() => {
  addPlanItem()
  void restoreSession()
})
onUnmounted(() => { mounted = false })
watch(() => actor.value?.role, role => {
  if (role === 'GUIDE' && !planDraft.items.length) addPlanItem()
})
</script>

<template>
  <main class="workspace rehab-workspace">
    <p v-if="checkingSession" class="ws-state" role="status">正在恢复登录…</p>

    <div v-else-if="!actor" class="editorial-hero login-hero">
      <div class="hero-copy">
        <button class="text-button intro-back" type="button" @click="emit('intro')">返回开场</button>
        <h1 id="workspace-login-heading">登录舒展</h1>
        <p>查看训练计划，开始今天的练习。</p>
        <form id="workspace-login" class="ws-login-card" aria-labelledby="workspace-login-heading" @submit.prevent="login">
          <label class="field">用户名 <input id="workspace-username" v-model="credentials.username" name="username" autocomplete="username" maxlength="64" required></label>
          <label class="field">密码 <input v-model="credentials.password" name="password" type="password" autocomplete="current-password" maxlength="128" required></label>
          <p v-if="authError" class="callout error" role="alert">{{ authError }}</p>
          <button class="primary" :disabled="loginPending">{{ loginPending ? '登录中…' : '登录' }}</button>
          <details class="ws-demo">
            <summary>使用演示账号</summary>
            <div class="actions">
              <button v-for="demo in demos" :key="demo.username" type="button" class="secondary small" :disabled="loginPending" @click="selectDemo(demo.username)">
                {{ demo.label }}
              </button>
            </div>
          </details>
        </form>
      </div>
      <img class="hero-photo" src="/rehab-salt-lake.webp" alt="青海茶卡盐湖映出蓝天白云与岸边木屋，原图署名中国国家地理" width="1536" height="1024" fetchpriority="high">
      <small class="hero-photo-credit" aria-hidden="true">青海茶卡盐湖 · 中国国家地理</small>
    </div>

    <template v-else>
      <div class="ws-shell" :class="{ 'ws-shell-trainee': actor.role === 'TRAINEE' }">
        <aside class="ws-rail">
          <div class="ws-identity">
            <span class="ws-avatar" aria-hidden="true">{{ actor.displayName.slice(0, 1) }}</span>
            <div><strong>{{ actor.displayName }}</strong><small>{{ actor.username }}</small></div>
          </div>
          <nav class="ws-nav" aria-label="工作台功能">
            <button v-for="panel in availablePanels" :key="panel.key" type="button" :aria-pressed="activePanel === panel.key" @click="navigate(panel.key)">
              {{ panel.label }}
            </button>
          </nav>
          <button class="secondary small ws-logout" type="button" :disabled="actionPending" @click="logout">退出登录</button>
        </aside>
        <div class="ws-content">
      <header v-if="activePanel !== 'flower' && !(actor.role === 'TRAINEE' && activePanel === 'plans')" class="ws-heading"
        :class="{ 'ws-landscape-heading': actor.role !== 'TRAINEE' && activePanel !== 'reports' }">
        <div>
          <h1>{{ actor.role === 'TRAINEE' ? (activePanel === 'plans' ? '今日训练' : '训练记录') : ROLE_LABEL[actor.role] + '工作台' }}</h1>
          <p v-if="actor.role !== 'TRAINEE'">{{ introductions[actor.role] }}</p>
        </div>
      </header>
      <p v-if="actionError" class="callout error" role="alert">{{ actionError }}</p>
      <p v-if="actionMessage" class="callout good" role="status">{{ actionMessage }}</p>

      <FlowerGame v-if="activePanel === 'flower' && actor.role === 'TRAINEE'" ref="flowerGame" :token="token" @settled="actionError = ''" />
      <div v-else-if="activePanel === 'trainees'" class="ws-grid">
        <section class="card ws-section">
          <h2>训练者档案</h2>
          <p v-if="trainees.loading" class="muted" role="status">正在加载训练者…</p>
          <p v-if="trainees.error" class="callout error" role="alert">
            {{ trainees.error }} <button class="secondary small" type="button" @click="loadTrainees">重试</button>
          </p>
          <p v-else-if="trainees.ready && !trainees.data.length" class="ws-state">暂无训练者。</p>
          <div v-if="trainees.data.length" class="ws-people">
            <button v-for="trainee in trainees.data" :key="trainee.id" class="ws-person" type="button"
              :aria-pressed="selectedTraineeId === trainee.id" @click="chooseTrainee(trainee)">
              <span><strong>{{ trainee.displayName }}</strong><small>{{ trainee.username }}</small></span>
              <span class="ws-tag">{{ trainee.side ? SIDE_LABEL[trainee.side] : '待登记' }}</span>
            </button>
          </div>
        </section>

        <section v-if="selectedTrainee" class="card ws-section">
          <div class="ws-section-heading">
            <h2>{{ selectedTrainee.displayName }}的基线</h2>
            <button v-if="actor.role === 'GUIDE' && selectedTrainee.enabled !== false" class="secondary small" type="button" @click="planFor(selectedTrainee)">为该训练者创建计划</button>
          </div>
          <p v-if="actor.role === 'ADMIN'" class="muted">当前指导者 · {{ guideName(selectedTrainee.guideId) }}</p>
          <p v-if="selectedTrainee.side === null" class="muted">尚未登记基线。</p>
          <form class="ws-form" @submit.prevent="saveBaseline">
            <label class="field">训练侧
              <select v-model="baseline.side"><option value="LEFT">左侧</option><option value="RIGHT">右侧</option></select>
            </label>
            <label class="field">基线备注 <textarea v-model="baseline.note" rows="4" maxlength="1000" placeholder="记录起始状态和观察条件"></textarea></label>
            <div><button class="primary" :disabled="actionPending">保存基线</button></div>
          </form>
          <form v-if="actor.role === 'ADMIN'" class="ws-divider ws-form" @submit.prevent="assignGuide">
            <label class="field">分配指导者
              <select v-model="assignGuideId" required>
                <option :value="null" disabled>请选择指导者</option>
                <option v-for="guide in guides.data" :key="guide.id" :value="guide.id" :disabled="guide.enabled === false">{{ guide.displayName }}</option>
              </select>
            </label>
            <p v-if="guides.error" class="muted">指导者名单加载失败。 <button class="secondary small" type="button" @click="loadGuides">重试</button></p>
            <div><button class="secondary" :disabled="actionPending || !assignGuideId || assignGuideId === selectedTrainee.guideId">保存分配</button></div>
          </form>
        </section>
      </div>

      <div v-else-if="activePanel === 'plans'" class="ws-stack">
        <section v-if="actor.role === 'TRAINEE'" class="editorial-hero training-hero" aria-labelledby="training-home-heading">
          <div class="hero-copy">
            <time :datetime="localDate()">{{ todayLabel }}</time>
            <h1 id="training-home-heading">今天，<br>活动一下。</h1>
            <p v-if="progressReady && !plans.error && todayTraining.next">下一组是{{ EXERCISES[todayTraining.next.item.exercise].title }}，{{ SIDE_LABEL[todayTraining.next.item.side] }}，共 {{ todayTraining.next.item.reps }} 次。</p>
            <p v-else-if="progressReady && !plans.error && todayTraining.total">今天安排的训练组均已保存。</p>
            <p v-else-if="plans.loading || progress.loading" role="status">正在查看今天的训练安排…</p>
            <p v-else>查看指导者发布的计划，按自己的节奏跟练。</p>
            <div class="hero-actions">
              <button v-if="progressReady && !plans.error && todayTraining.next" class="primary" type="button"
                @click="beginPlan(todayTraining.next.plan, todayTraining.next.item, todayTraining.next.group)">
                {{ todayTraining.completed ? '继续今日训练' : '开始今日训练' }}
              </button>
              <a :class="todayTraining.next && progressReady && !plans.error ? 'secondary' : 'primary'" href="#published-plans">查看训练计划</a>
            </div>
          </div>
          <img class="hero-photo" src="/rehab-salt-lake.webp" alt="青海茶卡盐湖映出蓝天白云与岸边木屋，原图署名中国国家地理" width="1536" height="1024">
          <small class="hero-photo-credit" aria-hidden="true">青海茶卡盐湖 · 中国国家地理</small>
        </section>
        <div v-if="actor.role === 'TRAINEE'" class="home-overview">
        <section v-if="todayTraining.total && progressReady && !plans.error" class="today-focus" aria-label="今日训练进度">
          <div class="today-action">
            <template v-if="todayTraining.next">
              <p class="today-label">下一组训练</p>
              <h2>{{ EXERCISES[todayTraining.next.item.exercise].title }}</h2>
              <p class="today-plan-name">{{ todayTraining.next.plan.title }}</p>
              <dl class="today-meta">
                <div><dt>训练侧</dt><dd>{{ SIDE_LABEL[todayTraining.next.item.side] }}</dd></div>
                <div><dt>当前组次</dt><dd>第 {{ todayTraining.next.group }} / {{ todayTraining.next.item.sets }} 组</dd></div>
                <div><dt>本组目标</dt><dd>{{ todayTraining.next.item.reps }} 次</dd></div>
              </dl>
            </template>
            <template v-else>
              <h2>今日计划已完成</h2>
              <p>今天安排的训练组均已保存。</p>
              <button class="primary today-start" type="button" @click="navigate('reports')">查看训练记录</button>
            </template>
          </div>
          <div class="today-progress">
            <span>今日训练进度</span>
            <p><strong>{{ todayTraining.completed }}</strong><span> / {{ todayTraining.total }} 组</span></p>
            <progress aria-label="今日已保存的训练组数" :value="todayTraining.completed" :max="todayTraining.total" />
            <small>每组保存后更新进度</small>
          </div>
        </section>
        <section v-else class="home-empty">
          <h2>今日训练</h2>
          <p v-if="plans.loading || progress.loading" class="muted" role="status">正在读取计划和进度…</p>
          <p v-else-if="plans.error || progress.error" class="muted">暂时无法读取今日进度。请在下方重新加载。</p>
          <p v-else class="muted">今天暂无训练安排。可以查看其他日期的计划。</p>
        </section>
        <section class="home-recent" aria-labelledby="recent-training-heading">
          <h2 id="recent-training-heading">最近一次训练</h2>
          <template v-if="latestTraining">
            <p class="recent-title">{{ EXERCISES[latestTraining.exercise].title }}</p>
            <p class="muted"><time :datetime="latestTraining.createdAt">{{ formatDate(latestTraining.createdAt) }}</time></p>
            <div class="actions recent-actions">
              <span><strong>{{ latestTraining.repetitionCount }}</strong> 次完整动作</span>
              <button class="secondary small" type="button" @click="openReport(latestTraining.id)">查看最近报告</button>
            </div>
          </template>
          <p v-else class="muted">{{ progress.loading ? '正在读取训练记录…' : progress.error ? '暂时无法读取训练记录。' : '保存首组训练后，报告会显示在这里。' }}</p>
        </section>
        </div>

        <section v-if="actor.role === 'GUIDE'" class="card ws-section">
          <h2>发布训练计划</h2>
          <p v-if="trainees.loading" class="muted" role="status">正在加载训练者…</p>
          <p v-if="trainees.error" class="callout error" role="alert">
            {{ trainees.error }} <button class="secondary small" type="button" @click="loadTrainees">重试</button>
          </p>
          <p v-else-if="trainees.ready && !eligibleTrainees.length" class="ws-state">暂无可分配计划的训练者。</p>
          <form v-if="eligibleTrainees.length" class="ws-form" @submit.prevent="publishPlan">
            <div class="ws-fields ws-fields-plan">
              <label class="field">计划名称 <input v-model="planDraft.title" maxlength="100" required></label>
              <label class="field">训练者
                <select v-model="planDraft.traineeId" required>
                  <option :value="null" disabled>请选择训练者</option>
                  <option v-for="trainee in eligibleTrainees" :key="trainee.id" :value="trainee.id">{{ trainee.displayName }}</option>
                </select>
              </label>
              <label class="field">计划日期 <input v-model="planDraft.scheduledDate" type="date" required></label>
            </div>

            <fieldset v-for="(item, index) in planDraft.items" :key="index" class="ws-plan-editor">
              <legend>动作 {{ index + 1 }}</legend>
              <div class="ws-fields ws-fields-item">
                <label class="field">动作
                  <select v-model="item.exercise">
                    <option v-for="[key, exercise] in exerciseOptions" :key="key" :value="key">{{ exercise.title }} · {{ demonstrationFor(key) ? '视频示范' : '自由动作（兼容）' }}</option>
                  </select>
                </label>
                <label class="field">训练侧
                  <select v-model="item.side"><option value="LEFT">左侧</option><option value="RIGHT">右侧</option></select>
                </label>
                <label class="field">组数 <input v-model.number="item.sets" type="number" min="1" max="20" required></label>
                <label class="field">每组次数 <input v-model.number="item.reps" type="number" min="1" max="100" required></label>
                <label class="field">记录方式
                  <select v-model="item.mode"><option value="observe">仅观察</option><option value="target">目标比较</option></select>
                </label>
              </div>
              <div v-if="item.mode === 'target' && item.target" class="ws-target-editor">
                <div class="ws-fields ws-fields-item">
                  <label v-for="field in TARGET_FIELDS" :key="field.key" class="field">{{ field.label }}
                    <input type="number" min="0" step="any" :value="Number.isFinite(item.target[field.key]) ? item.target[field.key] : ''" required @input="setTarget(item, field.key, $event)">
                  </label>
                </div>
                <p class="muted">幅度 0–180°，单次循环 0.6–30 秒。最低保持时长最多 10 秒，且不得超过最长循环时长。</p>
                <template v-if="isShoulderExercise(item.exercise)">
                  <label class="learning-confirm"><input type="checkbox" :checked="!!item.target.posture" @change="togglePosture(item, $event)" />配置肩部姿态容差（由指导者填写）</label>
                  <div v-if="item.target.posture" class="ws-fields ws-fields-item">
                    <label v-for="field in postureFields" :key="field.key" class="field">{{ field.label }}
                      <input type="number" min="0" :max="field.max" step="any" :value="Number.isFinite(item.target.posture[field.key]) ? item.target.posture[field.key] : ''" required @input="setPosture(item, field.key, $event)">
                    </label>
                  </div>
                  <p class="muted">容差没有默认临床值。躯干和位移相对本组起始校准；未配置时只显示姿态观测，不宣称整体规范。</p>
                </template>
              </div>
              <button v-if="planDraft.items.length > 1" class="secondary small" type="button" :aria-label="'移除动作 ' + (index + 1)" @click="planDraft.items.splice(index, 1)">移除</button>
            </fieldset>
            <div class="actions">
              <button class="secondary" type="button" :disabled="actionPending || planDraft.items.length >= 20" @click="addPlanItem">添加动作</button>
              <button class="primary" :disabled="actionPending">发布计划</button>
            </div>
          </form>
        </section>

        <section class="ws-section ws-plan-section" aria-labelledby="published-plans">
          <div class="ws-section-heading">
            <h2 id="published-plans" tabindex="-1">{{ actor.role === 'TRAINEE' ? '我的训练计划' : '已发布计划' }}</h2>
            <button class="secondary small" type="button" :disabled="plans.loading" @click="loadPlans">刷新计划</button>
          </div>
          <p v-if="plans.loading" class="ws-state" role="status">正在加载计划…</p>
          <p v-if="plans.error" class="callout error" role="alert">{{ plans.error }}</p>
          <p v-else-if="plans.ready && !plans.data.length" class="ws-state">{{ actor.role === 'TRAINEE' ? '指导者尚未发布训练计划。' : '暂无已发布计划。' }}</p>
          <p v-if="actor.role === 'TRAINEE' && progress.error" class="callout error" role="alert">
            训练记录暂时无法加载。 <button class="secondary small" type="button" @click="loadProgress">重试记录</button>
          </p>
          <div v-if="actor.role === 'TRAINEE'" class="plan-scope" aria-label="计划日期范围">
            <button class="secondary small" :aria-pressed="planScope === 'today'" @click="planScope = 'today'">今日计划</button>
            <button class="secondary small" :aria-pressed="planScope === 'all'" @click="planScope = 'all'">全部计划</button>
            <span class="muted">{{ displayedPlans.length }} 个计划</span>
          </div>
          <div v-if="actor.role === 'TRAINEE' && plans.ready && plans.data.length && !displayedPlans.length" class="card ws-state">
            <h3>今天暂无训练安排</h3><p>可以查看其他日期的计划，或联系指导者安排训练。</p><button class="secondary" @click="planScope = 'all'">查看全部计划</button>
          </div>
          <article v-for="plan in displayedPlans" :key="plan.id" :data-plan-id="plan.id" class="card ws-plan-card">
            <div class="ws-section-heading">
              <h3>{{ plan.title }}</h3>
              <span class="muted"><template v-if="actor.role === 'GUIDE'">{{ plan.traineeName }} · </template>{{ plan.scheduledDate }}</span>
              <button v-if="actor.role === 'GUIDE'" class="secondary small" type="button" @click="configureTargets(plan)">配置个人目标并另建计划</button>
            </div>
            <div v-for="item in plan.items" :key="item.id" :data-plan-item-id="item.id" class="ws-plan-item">
              <div>
                <div class="ws-item-title"><strong>{{ EXERCISES[item.exercise].title }}</strong><span class="ws-tag">{{ MODE_LABEL[item.mode] }}</span></div>
                <p class="muted">{{ SIDE_LABEL[item.side] }} · {{ item.sets }} 组，每组 {{ item.reps }} 次 · {{ demonstrationFor(item.exercise) ? '有视频示范' : '自由动作' }}</p>
                <p v-if="actor.role === 'TRAINEE' && progressReady" class="plan-progress">已保存 {{ reportBySet.get(item.id)?.size ?? 0 }} / {{ item.sets }} 组</p>
                <p v-if="item.target" class="muted">目标幅度 {{ item.target.angleMin }}–{{ item.target.angleMax }}° · 循环 {{ item.target.cycleMin }}–{{ item.target.cycleMax }} 秒 · 保持至少 {{ item.target.hold }} 秒</p>
              </div>
              <div v-if="actor.role === 'TRAINEE'" class="ws-train-actions">
                <label class="field">选择训练组
                  <select :value="selectedSet(item) ?? 0" @change="selectedSets[item.id] = Number(($event.target as HTMLSelectElement).value)">
                    <option :value="0" disabled>所有组已有记录，选择一组重练</option>
                    <option v-for="number in item.sets" :key="number" :value="number">
                      第 {{ number }} 组{{ reportBySet.get(item.id)?.has(number) ? ' · 已保存记录' : '' }}
                    </option>
                  </select>
                </label>
                <div class="actions">
                  <button class="secondary small" type="button" :disabled="!selectedSet(item) || !progressReady" @click="beginPlan(plan, item)">{{ selectedSet(item) && reportBySet.get(item.id)?.has(selectedSet(item)!) ? '重练本组' : '开始跟练' }}</button>
                  <button v-if="selectedSet(item) && reportBySet.get(item.id)?.has(selectedSet(item)!)" class="secondary small" type="button"
                    @click="openReport(reportBySet.get(item.id)!.get(selectedSet(item)!)!.id)">查看该组报告</button>
                </div>
              </div>
            </div>
          </article>
        </section>
      </div>

      <div v-else-if="activePanel === 'reports'" class="ws-stack">
        <WorkspaceReport v-if="selectedReportId !== null" :key="selectedReportId" :report-id="selectedReportId" :summary="selectedReport"
          :token="token" :can-review="actor.role === 'GUIDE'" @back="selectedReportId = null" @saved="savedReview" @expired="expireSession" />
        <section v-else class="card ws-section">
          <div class="ws-section-heading">
            <h2>{{ actor.role === 'TRAINEE' ? '我的训练报告' : '训练报告' }}</h2>
            <div class="actions ws-report-filters">
              <label class="ws-inline-field">复核状态
                <select v-model="reviewFilter">
                  <option value="ALL">全部</option>
                  <option v-for="(label, value) in REVIEW_STATUS_LABEL" :key="value" :value="value">{{ label }}</option>
                </select>
              </label>
              <button class="secondary small" type="button" :disabled="reports.loading" @click="refreshReports">刷新报告</button>
            </div>
          </div>
          <p v-if="reports.loading" class="ws-state" role="status">正在加载报告…</p>
          <p v-if="reports.error" class="callout error" role="alert">{{ reports.error }}</p>
          <p v-else-if="reports.ready && !reports.data.length" class="ws-state">{{ reviewFilter === 'ALL' ? '暂无已保存的计划训练报告。' : '没有符合筛选条件的报告。' }}</p>
          <div v-if="reports.data.length && !reports.error && !reports.loading" class="report-table-wrap">
            <table class="report-table ws-reports-table" role="table" aria-label="训练报告列表">
              <thead role="rowgroup"><tr role="row"><th scope="col">计划与动作</th><th scope="col">保存时间</th><th scope="col">完整次数</th><th scope="col">复核状态</th><th scope="col">操作</th></tr></thead>
              <tbody role="rowgroup">
                <tr v-for="report in reports.data" :key="report.id" :data-report-id="report.id" role="row">
                  <td role="cell"><strong>{{ report.planTitle || EXERCISES[report.exercise].title }}</strong>
                    <small><template v-if="actor.role !== 'TRAINEE'">{{ report.traineeName }} · </template>{{ EXERCISES[report.exercise].title }} · {{ SIDE_LABEL[report.side] }} · 第 {{ report.setNumber }} 组</small>
                  </td>
                  <td role="cell">{{ formatDate(report.createdAt) }}</td><td role="cell">{{ report.repetitionCount }} 次</td>
                  <td role="cell"><span class="ws-tag" :data-status="report.reviewStatus">{{ REVIEW_STATUS_LABEL[report.reviewStatus] }}</span></td>
                  <td role="cell"><button class="secondary small" type="button" @click="openReport(report.id)">查看报告</button></td>
                </tr>
              </tbody>
            </table>
          </div>
          <nav v-if="reports.ready && reportTotal > 0 && !reports.error" class="actions" aria-label="报告分页">
            <button class="secondary small" type="button" :disabled="reports.loading || reportPage <= 1" @click="loadReports(reportPage - 1)">上一页</button>
            <span class="muted">第 {{ reportPage }} / {{ reportPages }} 页，共 {{ reportTotal }} 份报告</span>
            <button class="secondary small" type="button" :disabled="reports.loading || reportPage >= reportPages" @click="loadReports(reportPage + 1)">下一页</button>
          </nav>
          <details class="reference-feedback" :open="statisticsOpen" @toggle="toggleStatistics">
            <summary>训练汇总与交叉分析</summary>
            <p v-if="statisticsLoading" class="muted" role="status">正在汇总筛选范围内的报告…</p>
            <p v-else-if="statisticsError" class="callout error" role="alert">{{ statisticsError }} <button class="secondary small" @click="loadStatistics">重试统计</button></p>
            <template v-else-if="statistics">
            <p>报告 {{ statistics.totals.reports }} 份 · 完整动作 {{ statistics.totals.repetitions }} 次 · 已复核 {{ statistics.totals.finalized }} 份 · 可用帧比例 {{ statistics.totals.coveragePercent == null ? '—' : statistics.totals.coveragePercent + '%' }}</p>
            <p class="muted">统计当前筛选范围内的全部报告，含同组重练。可用帧比例按全部观测帧加权。</p>
            <div v-if="statistics.breakdown.length" class="report-table-wrap">
              <table class="report-table">
                <thead><tr><th>动作</th><th>训练侧</th><th>评价方式</th><th>报告数</th><th>完整动作</th><th>已复核</th><th>可用帧比例</th></tr></thead>
                <tbody><tr v-for="row in statistics.breakdown" :key="row.exercise + row.side + row.mode">
                  <td>{{ EXERCISES[row.exercise].title }}</td><td>{{ SIDE_LABEL[row.side] }}</td><td>{{ MODE_LABEL[row.mode] }}</td>
                  <td>{{ row.reports }}</td><td>{{ row.repetitions }}</td><td>{{ row.finalized }}</td>
                  <td>{{ row.coveragePercent == null ? '—' : row.coveragePercent + '%' }}</td>
                </tr></tbody>
              </table>
            </div>
            </template>
          </details>
        </section>
      </div>

      <div v-else-if="activePanel === 'accounts'" class="ws-grid">
        <section class="card ws-section">
          <h2>创建账号</h2>
          <form class="ws-form" @submit.prevent="createAccount">
            <label class="field">角色
              <select v-model="account.role"><option value="TRAINEE">训练者</option><option value="GUIDE">指导者</option></select>
            </label>
            <label class="field">姓名 <input v-model="account.displayName" maxlength="100" required></label>
            <label class="field">用户名
              <input v-model="account.username" maxlength="64" pattern="[A-Za-z0-9._\-]+" title="字母、数字、句点、下划线或连字符" autocomplete="off" required>
            </label>
            <label class="field">初始密码 <input v-model="account.password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label>
            <label v-if="account.role === 'TRAINEE'" class="field">指导者
              <select v-model="account.guideId">
                <option :value="null">暂不分配</option>
                <option v-for="guide in guides.data" :key="guide.id" :value="guide.id" :disabled="guide.enabled === false">{{ guide.displayName }}</option>
              </select>
            </label>
            <div><button class="primary" :disabled="actionPending">创建账号</button></div>
          </form>
        </section>
        <section class="card ws-section">
          <h2>训练者与指导者</h2>
          <p v-if="guides.loading || trainees.loading" class="muted" role="status">正在加载账号…</p>
          <p v-if="guides.error || trainees.error" class="callout error" role="alert">
            {{ guides.error || trainees.error }}
            <button class="secondary small" type="button" @click="refreshWorkspace">重试</button>
          </p>
          <p v-else-if="guides.ready && trainees.ready && !guides.data.length && !trainees.data.length" class="ws-state">暂无账号。</p>
          <div class="ws-account-list">
            <div v-for="member in [...guides.data, ...trainees.data]" :key="member.id" class="ws-account-row">
              <span><strong>{{ member.displayName }}</strong><small>{{ member.username }} · {{ 'role' in member ? '指导者' : '训练者' }}</small></span>
              <span class="ws-tag">{{ member.enabled === false ? '已停用' : '已启用' }}</span>
              <button class="secondary small" type="button" :disabled="actionPending" :aria-label="(member.enabled === false ? '启用 ' : '停用 ') + member.displayName" @click="toggleAccount(member)">
                {{ member.enabled === false ? '启用' : '停用' }}
              </button>
            </div>
          </div>
        </section>
      </div>
        </div>
      </div>
    </template>
  </main>
</template>
