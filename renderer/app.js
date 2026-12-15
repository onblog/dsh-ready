const $ = (id) => document.getElementById(id)
const t = (key, params) => window.i18n.t(key, params)

const els = {
  boot: $('boot'),
  petBox: $('petBox'),
  petImg: $('petImg'),
  petA: $('petA'),
  petB: $('petB'),
  dot: $('dot'),
  statusText: $('statusText'),
  versionTag: $('versionTag'),
  hint: $('hint'),
  addr: $('addr'),
  portValue: $('portValue'),
  actions: document.querySelector('.actions'),
  flow: $('flow'),
  flowTitle: $('flowTitle'),
  flowBack: $('flowBack'),
  flowSummary: $('flowSummary'),
  flowNote: $('flowNote'),
  flowReport: $('flowReport'),
  flowForceNote: $('flowForceNote'),
  flowPrimary: $('flowPrimary'),
  flowForce: $('flowForce'),
  targetLabel: $('targetLabel'),
  versionPicker: $('versionPicker'),
  versionValue: $('versionValue'),
  latestTag: $('latestTag'),
  versionList: $('versionList'),
  combo: document.querySelector('.combo'),
  primary: $('primary'),
  stopBtn: $('stopBtn'),
  upgradeBtn: $('upgradeBtn'),
  uninstallBtn: $('uninstallBtn'),
  secondary: document.querySelector('.secondary'),
  log: $('log'),
  clearBtn: $('clearBtn'),
  themeBtn: $('themeBtn'),
  langBtn: $('langBtn'),
  quitBtn: $('quitBtn'),
  modal: $('modal'),
  modalTitle: $('modalTitle'),
  modalBody: $('modalBody'),
  modalConfirm: $('modalConfirm'),
  modalCancel: $('modalCancel'),
  download: $('download'),
  downloadTitle: $('downloadTitle'),
  downloadVersion: $('downloadVersion'),
  downloadProgress: $('downloadProgress'),
  downloadFill: $('downloadFill'),
  downloadStats: $('downloadStats'),
  downloadCancel: $('downloadCancel'),
  downloadBackground: $('downloadBackground'),
  update: $('update'),
  updateTitle: $('updateTitle'),
  updateBody: $('updateBody'),
  updateInstall: $('updateInstall'),
  updateFolder: $('updateFolder'),
  updateLater: $('updateLater'),
  nodeInfo: $('nodeInfo'),
  runtimeInfo: $('runtimeInfo'),
  settings: $('settings'),
  settingsBtn: $('settingsBtn'),
  settingsClose: $('settingsClose'),
  settingsVersion: $('settingsVersion'),
  devName: $('devName'),
  devEmail: $('devEmail'),
  devEmailText: $('devEmailText'),
  devGithub: $('devGithub'),
  devSite: $('devSite'),
  autoLaunch: $('autoLaunch'),
  autoLaunchNote: $('autoLaunchNote'),
  portField: $('portField'),
  portNote: $('portNote'),
  openTargetSeg: $('openTargetSeg'),
  showTray: $('showTray'),
  showDock: $('showDock'),
  showDockRow: $('showDockRow'),
  preventSleep: $('preventSleep'),
  preventSleepRow: $('preventSleepRow'),
  themeSeg: $('themeSeg'),
  langSeg: $('langSeg'),
  registrySeg: $('registrySeg'),
  proxyField: $('proxyField'),
  proxyNote: $('proxyNote'),
  argsField: $('argsField'),
  argsNote: $('argsNote'),
  telemetry: $('telemetry'),
  autoUpdateCheck: $('autoUpdateCheck'),
  updateBtn: $('updateBtn'),
  updateNote: $('updateNote'),
  permRow: $('permRow'),
  permNote: $('permNote'),
  permBtn: $('permBtn'),
  perms: $('perms'),
  permsClose: $('permsClose'),
  permsSummary: $('permsSummary'),
  permsMeter: $('permsMeter'),
  permsOwner: $('permsOwner'),
  permsNote: document.querySelector('.perms-note'),
  permsList: $('permsList'),
  permsRecheck: $('permsRecheck'),
  sponsorBtn: $('sponsorBtn'),
}

const BUSY_STATUS = new Set(['starting', 'stopping', 'restarting', 'installing', 'upgrading', 'uninstalling', 'takingover'])
const THEMES = ['light', 'dark']
const LANGS = ['zh', 'en']

/* ---------- Text ---------- */

function applyStaticTexts() {
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n)
  for (const node of document.querySelectorAll('[data-i18n-aria]')) {
    node.setAttribute('aria-label', t(node.dataset.i18nAria))
  }
  for (const node of document.querySelectorAll('[data-i18n-title]')) node.title = t(node.dataset.i18nTitle)
  document.title = t('app.title')
}

function statusText(status) {
  return t(`status.${status}`)
}

/**
 * Icon buttons carry no text: the label lives in the tooltip / aria-label so the
 * header stays a single row of icons at 468px.
 */
function syncHeaderButtons(theme, lang) {
  const nextTheme = theme === 'light' ? 'dark' : 'light'
  const themeTitle = `${t('theme.aria')} · ${t(nextTheme === 'dark' ? 'theme.dark' : 'theme.light')}`
  els.themeBtn.title = themeTitle
  els.themeBtn.setAttribute('aria-label', themeTitle)

  const nextLang = lang === 'en' ? 'zh' : 'en'
  const langTitle = `${t('lang.aria')} · ${nextLang === 'en' ? 'English' : '中文'}`
  els.langBtn.title = langTitle
  els.langBtn.setAttribute('aria-label', langTitle)
}

let state = null
let versions = []
let versionTags = {}
let selectedVersion = null
let dropdownOpen = false
/**
 * Input modality, tracked so a window that comes back from a hidden state does not paint
 * a focus ring the user never asked for. A key press keeps the ring; a pointer click or a
 * programmatic refocus (tray click -> mainWindow.show()) must not.
 */
let keyboardNav = false
document.addEventListener('keydown', () => { keyboardNav = true }, true)
document.addEventListener('pointerdown', () => { keyboardNav = false }, true)

/**
 * Chromium keeps the previously focused control when a hidden window is shown again and can
 * paint its :focus-visible ring — with the header icons that reads as a stray border lighting
 * up on the language button. Only the header is touched: a field elsewhere keeps its focus.
 */
window.addEventListener('focus', () => {
  if (keyboardNav) return
  const active = document.activeElement
  if (active instanceof HTMLElement && active.closest('.bar')) active.blur()
})

let noticeTimer = null
let noticeText = ''
let noticeIsError = false
let flowMode = null
let flowPlan = null
let planSeq = 0
let manualVersionPick = false
/** Refreshes are serialized: a click while boot is still fetching queues one fresh request instead of dropping it. */
let versionsQueue = Promise.resolve(false)

/* ---------- Pet animation ---------- */

const PET_CLIPS = {
  idle: 'assets/pet/idle.webm',
  sleepy: 'assets/pet/sleepy.webm',
  busy: 'assets/pet/busy.webm',
  running: 'assets/pet/running.webm',
  look: 'assets/pet/look.webm',
  sad: 'assets/pet/sad.webm',
  happy: 'assets/pet/happy.webm',
  celebrate: 'assets/pet/celebrate.webm',
}

const STATUS_PET = {
  'not-installed': 'idle',
  stopped: 'sleepy',
  starting: 'busy',
  running: 'running',
  stopping: 'busy',
  restarting: 'busy',
  installing: 'busy',
  upgrading: 'busy',
  uninstalling: 'busy',
  external: 'look',
  takingover: 'busy',
}

const pet = { videos: [], active: -1, name: null, override: null, timer: null }

function petEnabled() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches && Boolean(els.petA && els.petB)
}

/** Two video layers alternate and cross-fade on state changes, so the frame never flashes black. */
function playPetClip(name) {
  if (!petEnabled() || !PET_CLIPS[name] || pet.name === name) return
  if (!pet.videos.length) pet.videos = [els.petA, els.petB]
  const nextIndex = pet.active === 1 ? 0 : 1
  const next = pet.videos[nextIndex]
  const prev = pet.active >= 0 ? pet.videos[pet.active] : null
  pet.name = name

  const activate = () => {
    if (pet.name !== name) return
    next.play().catch(() => {})
    next.classList.add('is-active')
    if (prev) {
      prev.pause()
      prev.classList.remove('is-active')
    }
    els.petImg.classList.add('is-hidden')
    pet.active = nextIndex
  }

  next.loop = true
  next.addEventListener('canplay', activate, { once: true })
  if (next.dataset.clip === name && next.readyState >= 2) {
    activate()
    return
  }
  // Swapping the source must wait for canplay before playing, otherwise load() interrupts play() and leaves it paused.
  next.dataset.clip = name
  next.src = PET_CLIPS[name]
  next.load()
}

function syncPet() {
  if (pet.override) return
  playPetClip(STATUS_PET[state?.status] ?? 'idle')
}

/** One-shot reactions: click response, upgrade celebration, failure sigh. */
function reactPet(name, duration = 2400) {
  if (!petEnabled()) return
  pet.override = name
  playPetClip(name)
  clearTimeout(pet.timer)
  pet.timer = setTimeout(() => {
    pet.override = null
    playPetClip(STATUS_PET[state?.status] ?? 'idle')
  }, duration)
}

els.petBox.addEventListener('click', () => reactPet('happy', 2000))

/* ---------- Log ---------- */

const MAX_LOG_NODES = 600
let logLines = []
const ERROR_PATTERN = /error|failed|failure|失败|错误|超时|异常|denied|not found/i
const OK_PATTERN = /完成|已就绪|已停止|校验通过/

/** Render only the small Markdown link subset emitted by trusted app messages. */
function renderInlineLinks(node, text) {
  node.textContent = ''
  const pattern = /\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g
  let offset = 0
  for (const match of String(text ?? '').matchAll(pattern)) {
    node.append(document.createTextNode(text.slice(offset, match.index)))
    const link = document.createElement('a')
    link.href = match[2]
    link.textContent = match[1]
    link.addEventListener('click', (event) => {
      event.preventDefault()
      openExternal(match[2])
    })
    node.append(link)
    offset = match.index + match[0].length
  }
  node.append(document.createTextNode(String(text ?? '').slice(offset)))
}

function decorate(text) {
  const line = document.createElement('div')
  line.className = 'line'
  if (ERROR_PATTERN.test(text)) line.classList.add('err')
  else if (OK_PATTERN.test(text)) line.classList.add('ok')
  renderInlineLinks(line, text)
  return line
}

function followLog() {
  const nearBottom = els.log.scrollHeight - els.log.scrollTop - els.log.clientHeight < 32
  if (nearBottom) els.log.scrollTop = els.log.scrollHeight
}

function appendLine(text) {
  logLines.push(text)
  if (logLines.length > MAX_LOG_NODES) logLines.splice(0, logLines.length - MAX_LOG_NODES)
  els.log.querySelector('.placeholder')?.remove()
  els.log.append(decorate(text))
  while (els.log.childElementCount > MAX_LOG_NODES) els.log.firstElementChild.remove()
  followLog()
}

function renderLogs(lines) {
  logLines = lines.slice(-MAX_LOG_NODES)
  els.log.textContent = ''
  if (!lines.length) {
    const empty = document.createElement('div')
    empty.className = 'line placeholder'
    empty.textContent = t('console.empty')
    els.log.append(empty)
    return
  }
  const fragment = document.createDocumentFragment()
  for (const text of lines.slice(-MAX_LOG_NODES)) fragment.append(decorate(text))
  els.log.append(fragment)
  els.log.scrollTop = els.log.scrollHeight
}

/* ---------- Hints ---------- */

function defaultHint(current) {
  if (!current) return t('hint.loading')
  const fromSystem = current.dshSource === 'system'
  switch (current.status) {
    case 'not-installed':
      return t('hint.notInstalled')
    case 'stopped':
      return fromSystem ? t('hint.stoppedSystem') : t('hint.stoppedApp')
    case 'external':
      return t('hint.external')
    case 'starting':
      return t('hint.starting')
    case 'running':
      return t('hint.running')
    case 'stopping':
      return t('hint.stopping')
    case 'restarting':
      return t('hint.restarting')
    case 'installing':
      return t('hint.installing')
    case 'upgrading':
      return t('hint.upgrading')
    case 'uninstalling':
      return t('hint.uninstalling')
    case 'takingover':
      return t('hint.takingover')
    default:
      return ''
  }
}

let downloadStatus = ''

function showHint() {
  if (downloadStatus) {
    els.hint.textContent = downloadStatus
    els.hint.classList.remove('err')
    return
  }
  if (noticeText) {
    renderInlineLinks(els.hint, noticeText)
    els.hint.classList.toggle('err', noticeIsError)
    return
  }
  els.hint.textContent = defaultHint(state)
  els.hint.classList.remove('err')
}

/** Persistent line while an installer is downloading; it outranks a transient notice. */
function setDownloadStatus(text) {
  downloadStatus = text
  showHint()
}

function notice(text, isError = false) {
  noticeText = text
  noticeIsError = isError
  clearTimeout(noticeTimer)
  showHint()
  noticeTimer = setTimeout(() => {
    noticeText = ''
    showHint()
  }, 4500)
}

/* ---------- Version picker ---------- */

function renderVersionValue() {
  els.versionValue.textContent = selectedVersion ?? t('flow.loading')
}

function renderVersionOptions() {
  els.versionList.textContent = ''
  if (!versions.length) {
    const empty = document.createElement('li')
    empty.className = 'empty'
    empty.textContent = t('flow.loadingVersions')
    els.versionList.append(empty)
    return
  }
  const fragment = document.createDocumentFragment()
  for (const version of versions) {
    const item = document.createElement('li')
    item.setAttribute('role', 'option')
    item.dataset.version = version
    item.textContent = version
    if (version === selectedVersion) item.classList.add('active')
    const tag = Object.entries(versionTags).find(([, value]) => value === version)?.[0]
    if (tag) {
      const badge = document.createElement('span')
      badge.className = 'tag'
      badge.textContent = tag
      item.append(badge)
    }
    item.addEventListener('click', () => {
      manualVersionPick = true
      selectedVersion = version
      renderVersionValue()
      renderVersionOptions()
      closeDropdown()
      if (flowMode === 'upgrade') buildPlan()
    })
    fragment.append(item)
  }
  els.versionList.append(fragment)
}

/**
 * Every call asks the main process for the registry's current list. The renderer keeps no
 * cache of its own: opening a flow or the version dropdown always refreshes, so a release
 * published after this window started is visible without restarting the app.
 */
function loadVersions() {
  versionsQueue = versionsQueue.catch(() => false).then(loadVersionsOnce)
  return versionsQueue
}

async function loadVersionsOnce() {
  let result
  try {
    result = await window.api.listVersions()
  } catch (error) {
    result = { error: error.message }
  }
  const listed = Array.isArray(result?.versions) ? result.versions : []
  // Keep the previous list when the refresh itself fails; an error response carries no versions.
  if (!result || (result.error && !listed.length)) {
    if (flowMode === 'upgrade' && !flowPlan) buildPlan()
    return false
  }
  const before = selectedVersion
  versions = listed
  versionTags = result.tags ?? {}
  const latest = result.latest ?? versions[0] ?? null
  const selectionGone = selectedVersion && !versions.includes(selectedVersion)
  // A fresh list replaces the automatic "latest" selection; an explicit user pick is kept.
  if (latest && (!manualVersionPick || !selectedVersion || selectionGone)) selectedVersion = latest
  renderVersionValue()
  if (result.latest) els.latestTag.textContent = t('flow.latest', { version: result.latest })
  renderVersionOptions()
  if (flowMode === 'upgrade' && (!flowPlan || selectedVersion !== before)) buildPlan()
  return true
}

function openDropdown() {
  if (dropdownOpen) return
  dropdownOpen = true
  els.versionList.hidden = false
  els.combo.classList.add('open')
  els.versionPicker.setAttribute('aria-expanded', 'true')
  renderVersionOptions()
}

function closeDropdown() {
  dropdownOpen = false
  els.versionList.hidden = true
  els.combo.classList.remove('open')
  els.versionPicker.setAttribute('aria-expanded', 'false')
}

/* ---------- Flow panel ---------- */

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function openFlow(mode) {
  flowMode = mode
  flowPlan = null
  els.flow.hidden = false
  els.actions.hidden = true
  els.flowReport.textContent = ''
  els.flowSummary.classList.remove('err')
  els.flowTitle.textContent = t(mode === 'install' ? 'flow.installTitle' : 'flow.upgradeTitle')
  els.targetLabel.textContent = t(mode === 'install' ? 'flow.installVersion' : 'flow.targetVersion')
  els.flowPrimary.textContent = t(mode === 'install' ? 'flow.startInstall' : 'flow.startUpgrade')
  els.flowPrimary.disabled = mode === 'upgrade'
  els.flowForce.hidden = true
  els.flowForceNote.hidden = true
  els.flowNote.hidden = true
  manualVersionPick = false
  closeDropdown()
  if (mode === 'install') {
    els.flowSummary.textContent = t('flow.installSummary')
  } else {
    els.flowSummary.textContent = t('flow.fetchingVersions')
  }
  // The registry is the source of truth: never plan an upgrade from a list fetched at boot.
  void loadVersions()
}

function closeFlow() {
  flowMode = null
  flowPlan = null
  planSeq += 1
  els.flow.hidden = true
  els.actions.hidden = false
  els.flowReport.textContent = ''
  els.flowForce.hidden = true
  els.flowForceNote.hidden = true
  closeDropdown()
}

async function buildPlan() {
  if (flowMode !== 'upgrade') return
  const seq = ++planSeq
  flowPlan = null
  els.flowReport.textContent = ''
  els.flowSummary.classList.remove('err')
  els.flowSummary.textContent = t('flow.checking', { version: selectedVersion ?? '' })
  els.flowPrimary.disabled = true
  els.flowForce.hidden = true
  els.flowForceNote.hidden = true

  let result
  try {
    result = await window.api.planUpgrade(selectedVersion)
  } catch (error) {
    if (seq !== planSeq) return
    els.flowSummary.textContent = error.message || t('flow.checkFailedUnknown')
    els.flowSummary.classList.add('err')
    return
  }
  if (seq !== planSeq || flowMode !== 'upgrade') return
  if (!result?.ok) {
    els.flowSummary.textContent = result?.message || t('flow.checkFailedUnknown')
    els.flowSummary.classList.add('err')
    return
  }
  flowPlan = result.plan
  renderPlan(result.plan)
}

function peerLabel(peer) {
  return peer ? `${peer.name} ${peer.range}` : ''
}

/** Builds a localized notice from the structured detail; falls back to the main-process copy when fields are missing. */
function pluginReason(item) {
  const detail = item.detail
  if (!detail) return item.reason ?? item.note ?? null
  if (detail.kind === 'pnpmMissing') return t('reason.pnpmMissing')
  if (detail.kind === 'unverified') return t('reason.unverified')
  if (detail.kind === 'optionalOnly') return t('reason.optionalOnly')
  if (detail.kind === 'localSource') {
    return t('reason.localSource', {
      name: item.name,
      version: item.current,
      peer: peerLabel(detail.peer),
      target: detail.target,
    })
  }
  if (detail.kind === 'queryFailed') {
    return t('reason.queryFailed', {
      name: item.name,
      version: item.current,
      peer: peerLabel(detail.peer),
      target: detail.target,
      error: detail.error,
    })
  }
  if (detail.kind === 'noCompatible') {
    return t('reason.noCompatible', {
      name: item.name,
      version: item.current,
      peer: peerLabel(detail.peer),
      target: detail.target,
      latest: detail.latest?.version ?? '—',
      latestPeer: peerLabel(detail.latest?.peer) || '—',
    })
  }
  if (detail.kind === 'noNewer') {
    return t('reason.noNewer', {
      name: item.name,
      version: item.current,
      peer: peerLabel(detail.peer),
      target: detail.target,
      picked: detail.picked,
    })
  }
  return item.reason ?? item.note ?? null
}

function renderPlan(plan) {
  const upgrades = plan.plugins.filter((item) => item.action === 'upgrade')
  const canForce = Boolean(plan.forceable) && Array.isArray(plan.incompatible) && plan.incompatible.length > 0 && !plan.ok
  els.flowSummary.classList.toggle('err', !plan.ok)
  if (plan.ok) {
    const pluginNote = upgrades.length
      ? t('flow.checkPassedPlugins', { count: upgrades.length })
      : t('flow.checkPassedNoPlugins')
    els.flowSummary.textContent = t('flow.checkPassed', {
      current: plan.currentDsh,
      target: plan.targetDsh,
      pluginNote,
    })
  } else {
    const names = plan.blockers.map((item) => item.name).join(', ')
    els.flowSummary.textContent = t(canForce ? 'flow.checkFailedForce' : 'flow.checkFailed', { names })
  }

  const running = state?.status === 'running' || state?.status === 'external'
  els.flowNote.hidden = !plan.ok || !running
  els.flowNote.textContent = t('flow.stopNote')

  els.flowReport.textContent = ''
  if (plan.plugins.length) {
    const list = el('div', 'plugin-list')
    for (const plugin of plan.plugins) {
      const row = el('div', `plugin-row ${plugin.action}`)
      row.append(el('span', 'plugin-name mono', plugin.name))
      const versions = plugin.action === 'upgrade' ? `${plugin.current} → ${plugin.next}` : plugin.current
      row.append(el('span', 'plugin-ver mono', versions || '—'))
      const label =
        plugin.action === 'upgrade'
          ? t('badge.upgrade')
          : plugin.action === 'blocked'
            ? t('badge.blocked')
            : plugin.verified
              ? t('badge.keep')
              : t('badge.unverified')
      row.append(el('span', `badge ${plugin.action}`, label))
      const tip = pluginReason(plugin)
      if (tip) row.title = tip
      list.append(row)
    }
    els.flowReport.append(list)
  } else {
    els.flowReport.append(el('p', 'flow-empty', t('flow.noPlugins')))
  }

  if (plan.blockers.length) {
    const box = el('div', 'blocker-box')
    for (const blocker of plan.blockers) {
      const reason = pluginReason(blocker) ?? ''
      box.append(el('p', 'blocker-item', reason ? `${blocker.name}: ${reason}` : blocker.name))
    }
    box.append(el('p', 'blocker-tip', t('flow.blockerTip')))
    els.flowReport.append(box)
  }

  if (plan.ok && plan.commands.length) {
    els.flowReport.append(el('p', 'cmd-label', t('flow.commandsLabel')))
    for (const command of plan.commands) els.flowReport.append(el('code', 'cmd mono', command))
  }

  els.flowPrimary.disabled = !plan.ok
  els.flowForce.textContent = t('flow.forceUpgrade')
  els.flowForce.hidden = !canForce
  els.flowForceNote.hidden = !canForce
  els.flowForceNote.textContent = canForce ? t('flow.forceTip', { count: plan.incompatible.length }) : ''
}

/* ---------- Status rendering ---------- */

function render(next) {
  state = next
  const status = next.status
  const busy = next.busy || BUSY_STATUS.has(status)
  const installed = Boolean(next.dshVersion)
  const outside = next.external ?? null
  const outsideRunning = status === 'external' && outside

  document.body.dataset.status = status
  els.statusText.textContent = statusText(status)
  els.dot.className = 'dot'
  if (busy) els.dot.classList.add('busy')
  else if (status === 'running' || status === 'external') els.dot.classList.add('on')

  if (next.dshVersion) {
    const suffix = outsideRunning
      ? t('version.external')
      : next.dshSource === 'system'
        ? t('version.system')
        : ''
    els.versionTag.textContent = `v${next.dshVersion}${suffix}`
  } else {
    els.versionTag.textContent = 'v—'
  }

  // Host is always 127.0.0.1 and is shown even when stopped; the port gets its own column.
  els.addr.textContent = '127.0.0.1'
  els.portValue.textContent = String(next.targetPort ?? 3080)
  els.portValue.title = t('sheet.portHint')
  if (next.latestVersion) {
    els.latestTag.textContent = t('flow.latest', { version: next.latestVersion })
    if (!selectedVersion) {
      selectedVersion = next.latestVersion
      renderVersionValue()
    }
  }

  els.secondary.hidden = !installed && !outsideRunning
  els.upgradeBtn.disabled = busy
  els.uninstallBtn.disabled = busy
  els.stopBtn.disabled = busy
  els.versionPicker.disabled = busy

  const canStop = status === 'running' || status === 'external'
  const managed = status === 'stopped' || status === 'running'
  els.stopBtn.hidden = !canStop
  els.upgradeBtn.hidden = !managed
  els.uninstallBtn.hidden = !managed

  if (status === 'running') {
    els.primary.textContent = t('action.open')
    els.primary.dataset.action = 'open'
    els.primary.disabled = false
  } else if (status === 'stopped') {
    els.primary.textContent = t('action.start')
    els.primary.dataset.action = 'start'
    els.primary.disabled = false
  } else if (status === 'not-installed') {
    els.primary.textContent = t('action.install')
    els.primary.dataset.action = 'install'
    els.primary.disabled = busy
  } else if (status === 'external') {
    els.primary.textContent = t('action.takeover')
    els.primary.dataset.action = 'takeover'
    els.primary.disabled = false
  } else {
    els.primary.textContent = t('action.working')
    els.primary.dataset.action = ''
    els.primary.disabled = true
  }

  syncPet()

  els.stopBtn.textContent = t('action.stop')
  els.upgradeBtn.textContent = t('action.upgrade')
  els.uninstallBtn.textContent = t('action.uninstall')

  els.nodeInfo.textContent = next.nodeVersion
    ? `Node ${next.nodeVersion}${next.npmVersion ? ` · npm ${next.npmVersion}` : ''}`
    : t('node.none')
  els.runtimeInfo.textContent = t(`runtime.${next.runtime === 'system' ? 'system' : 'missing'}`)

  const theme = THEMES.includes(next.theme) ? next.theme : 'dark'
  document.documentElement.dataset.theme = theme
  syncHeaderButtons(theme, next.lang)
  syncSettingsControls(theme, next.lang)
  renderSettingsSheet()
  showHint()
}

/* ---------- Custom confirm dialog ---------- */

let modalResolve = null

function closeModal(result) {
  if (els.modal.hidden) return
  els.modal.hidden = true
  document.removeEventListener('keydown', onModalKeydown, true)
  const resolve = modalResolve
  modalResolve = null
  if (resolve) resolve(result)
}

function onModalKeydown(event) {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeModal(false)
  } else if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    closeModal(true)
  }
}

/** In-app confirm dialog: returns true when the user clicks confirm. */
function showModal({ title, lines = [], confirmText, cancelText, danger = false }) {
  closeModal(false)
  els.modalTitle.textContent = title
  els.modalBody.textContent = ''
  for (const line of lines) {
    if (!line) continue
    els.modalBody.append(el('p', null, line))
  }
  els.modalConfirm.textContent = confirmText || t('action.working')
  els.modalCancel.textContent = cancelText || t('dialog.cancel')
  els.modalConfirm.classList.toggle('danger', danger)
  els.modal.hidden = false
  document.addEventListener('keydown', onModalKeydown, true)
  els.modalConfirm.focus()
  return new Promise((resolve) => {
    modalResolve = resolve
  })
}

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  // The update notice is the topmost layer; dismiss it before the sheets below.
  if (!els.update.hidden) {
    event.preventDefault()
    closeUpdateDialog()
    return
  }
  if (!els.download.hidden) {
    event.preventDefault()
    hideDownloadPanel({ dismissed: true })
    return
  }
  // The report sits on top of the sheet, so it is the first thing Escape dismisses.
  if (!els.perms.hidden) {
    event.preventDefault()
    closePermissions()
  } else if (!els.settings.hidden) {
    event.preventDefault()
    closeSettings()
  }
})

els.modalConfirm.addEventListener('click', () => closeModal(true))
els.modalCancel.addEventListener('click', () => closeModal(false))
els.modal.addEventListener('click', (event) => {
  if (event.target === els.modal) closeModal(false)
})

/* ---------- Actions ---------- */

async function runAction(fn, pendingText, doneText = '') {
  notice(pendingText, false)
  let result
  try {
    result = await fn()
  } catch (error) {
    reactPet('sad', 2200)
    notice(error.message || t('notice.actionFailed'), true)
    return
  }
  if (result && result.ok === false) {
    reactPet('sad', 2200)
    if (!result.cancelled) notice(result.message || t('notice.actionFailed'), true)
    else notice(t('notice.takeoverCancelled'))
    return
  }
  reactPet('celebrate', 2200)
  if (result?.url) notice(t('notice.startedUrl', { url: result.url }))
  else if (result?.message) notice(result.message)
  else notice(doneText || t('notice.actionFailed'))
  try {
    render(await window.api.getState())
  } catch {
    // Completed by the status event.
  }
}

els.primary.addEventListener('click', () => {
  const action = els.primary.dataset.action
  if (action === 'install') openFlow('install')
  else if (action === 'start') runAction(() => window.api.start(), t('notice.starting'), t('notice.started'))
  else if (action === 'open') runAction(() => window.api.open(), t('notice.opening'), t('notice.opened'))
  else if (action === 'takeover') confirmTakeover()
})

els.stopBtn.addEventListener('click', () => {
  runAction(() => window.api.stop(), t('notice.stopping'), t('notice.stopped'))
})

els.upgradeBtn.addEventListener('click', () => openFlow('upgrade'))

els.uninstallBtn.addEventListener('click', () => confirmUninstall())

async function confirmUninstall() {
  const running = state?.status === 'running' || state?.status === 'external'
  const localManaged = Boolean(state?.dshVersion)
  const lines = [t('uninstall.step1'), t('uninstall.keep')]
  if (running) lines.push(t('uninstall.running'))
  if (!localManaged) lines.push(t('uninstall.system'))
  const confirmed = await showModal({
    title: t('uninstall.title'),
    lines,
    confirmText: t('uninstall.confirm'),
    cancelText: t('dialog.cancel'),
    danger: true,
  })
  if (!confirmed) return
  runAction(() => window.api.uninstall(), t('notice.uninstalling'), t('notice.uninstalled'))
}

async function confirmTakeover() {
  const outside = state?.external
  const lines = outside ? [t('takeover.detail', { pid: outside.pid, port: outside.port })] : []
  const confirmed = await showModal({
    title: t('takeover.title'),
    lines,
    confirmText: t('takeover.confirm'),
    cancelText: t('dialog.cancel'),
  })
  if (!confirmed) return
  runAction(() => window.api.takeover(), t('notice.takingover'))
}

els.flowBack.addEventListener('click', closeFlow)

els.flowPrimary.addEventListener('click', () => {
  if (flowMode === 'install') {
    const version = selectedVersion
    closeFlow()
    runAction(() => window.api.install(version), t('notice.installing'), t('notice.installed'))
  } else if (flowMode === 'upgrade') {
    if (!flowPlan?.ok) return
    const plan = flowPlan
    closeFlow()
    runAction(() => window.api.applyUpgrade(plan), t('notice.upgrading'), t('notice.upgraded'))
  }
})

els.flowForce.addEventListener('click', async () => {
  if (!flowPlan?.forceable || !Array.isArray(flowPlan.incompatible) || !flowPlan.incompatible.length) return
  const plan = flowPlan
  const count = plan.incompatible.length
  const confirmed = await showModal({
    title: t('force.title'),
    lines: [t('force.detail', { count })],
    confirmText: t('force.confirm'),
    cancelText: t('dialog.cancel'),
    danger: true,
  })
  if (!confirmed) return
  closeFlow()
  runAction(
    () => window.api.forceUpgrade(plan),
    t('notice.forcingUpgrade'),
    t('notice.forceUpgraded', { count }),
  )
})

els.versionPicker.addEventListener('click', () => {
  if (dropdownOpen) {
    closeDropdown()
    return
  }
  openDropdown()
  void loadVersions()
})

document.addEventListener('mousedown', (event) => {
  if (dropdownOpen && !els.combo.contains(event.target)) closeDropdown()
})

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (dropdownOpen) closeDropdown()
    else if (flowMode) closeFlow()
  }
})

async function applyTheme(theme) {
  const next = THEMES.includes(theme) ? theme : 'dark'
  document.documentElement.dataset.theme = next
  syncHeaderButtons(next, state?.lang)
  syncSettingsControls(next, state?.lang)
  await window.api.setTheme(next)
}

async function switchLanguage(lang) {
  const next = LANGS.includes(lang) ? lang : 'zh'
  state = { ...(state ?? {}), lang: next }
  await applyLanguage(next)
  window.api.setLang(next)
}

els.themeBtn.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'
  void applyTheme(next)
})

els.langBtn.addEventListener('click', () => {
  void switchLanguage(state?.lang === 'en' ? 'zh' : 'en')
})

els.quitBtn.addEventListener('click', () => requestQuit())

els.clearBtn.addEventListener('click', async () => {
  await window.api.clearLogs()
  els.log.textContent = ''
  const empty = document.createElement('div')
  empty.className = 'line placeholder'
  empty.textContent = t('console.cleared')
  els.log.append(empty)
})

/* ---------- Settings sheet ---------- */

let appInfo = null
let settings = null
let updateNoteTimer = null
let updateNoteState = { kind: 'idle', version: '' }

/** Header icons and the settings controls always mirror the live state, wherever it was changed. */
function syncSettingsControls(theme, lang) {
  const currentTheme = THEMES.includes(theme) ? theme : 'dark'
  for (const item of els.themeSeg.querySelectorAll('.seg-item')) {
    item.setAttribute('aria-checked', item.dataset.value === currentTheme ? 'true' : 'false')
  }
  const currentLang = lang === 'en' ? 'en' : 'zh'
  for (const item of els.langSeg.querySelectorAll('.seg-item')) {
    item.setAttribute('aria-checked', item.dataset.value === currentLang ? 'true' : 'false')
  }
}

/** The switch is a real button, so the checked state lives in aria-checked + data-on. */
function renderAutoLaunch(info) {
  const supported = Boolean(info?.supported) && Boolean(appInfo)
  const enabled = Boolean(info?.enabled)
  els.autoLaunch.disabled = !supported
  els.autoLaunch.dataset.on = enabled ? 'true' : 'false'
  els.autoLaunch.setAttribute('aria-checked', enabled ? 'true' : 'false')
  els.autoLaunchNote.hidden = false
  if (!appInfo) els.autoLaunchNote.textContent = '—'
  else if (!supported) els.autoLaunchNote.textContent = t('sheet.autoLaunchUnsupported')
  else els.autoLaunchNote.textContent = t(enabled ? 'sheet.autoLaunchOn' : 'sheet.autoLaunchOff')
}

/** Switches are plain buttons: the state lives in aria-checked (and data-on for the CSS knob). */
function setSwitch(button, on) {
  button.dataset.on = on ? 'true' : 'false'
  button.setAttribute('aria-checked', on ? 'true' : 'false')
}

/**
 * macOS-only rows are not rendered at all elsewhere: a switch that can never be flipped is
 * noise, not information. `display:none` via [hidden] also keeps them out of the tab order.
 */
function renderShowDock() {
  const supported = Boolean(appInfo?.dock?.supported)
  els.showDockRow.hidden = !supported
  setSwitch(els.showDock, Boolean(settings?.showDock))
  els.showDock.disabled = !supported
}

/** macOS only, and applied when DSH is spawned rather than live (see the click handler below). */
function renderPreventSleep() {
  const supported = Boolean(appInfo?.preventSleep?.supported)
  els.preventSleepRow.hidden = !supported
  setSwitch(els.preventSleep, settings?.preventSleep !== false)
  els.preventSleep.disabled = !supported
}

/** Paint every control from the settings snapshot; called on open, after every write and on language change. */
function renderSettingsSheet() {
  if (!settings) return
  for (const item of els.openTargetSeg.querySelectorAll('.seg-item')) {
    item.setAttribute('aria-checked', item.dataset.value === (settings.openTarget === 'browser' ? 'browser' : 'app') ? 'true' : 'false')
  }
  setSwitch(els.showTray, settings.showTray !== false)
  renderShowDock()
  renderPreventSleep()
  setSwitch(els.telemetry, settings.telemetry !== false)
  setSwitch(els.autoUpdateCheck, settings.autoUpdateCheck !== false)

  for (const item of els.registrySeg.querySelectorAll('.seg-item')) {
    item.setAttribute('aria-checked', item.dataset.value === settings.npmRegistry ? 'true' : 'false')
  }

  if (document.activeElement !== els.proxyField) els.proxyField.value = settings.proxy ?? ''
  if (document.activeElement !== els.argsField) els.argsField.value = settings.dshArgs ?? ''
  if (document.activeElement !== els.portField) els.portField.value = String(settings.port ?? 3080)

  const locked = state?.status === 'running' || state?.status === 'external'
  els.portField.disabled = locked
  els.portNote.textContent = locked ? t('sheet.portLocked') : t('sheet.portHint')

  els.proxyNote.textContent = t('sheet.proxyHint')
  els.proxyNote.classList.remove('is-error')
  const droppedNow = parseArgsPreview(settings.dshArgs ?? '')
  els.argsNote.textContent = droppedNow.length
    ? t('sheet.argsDropped', { args: droppedNow.join(' ') })
    : t('sheet.argsHint')
  els.argsNote.classList.toggle('is-error', droppedNow.length > 0)
}

/**
 * Client-side mirror of the main-process whitelist, only to show the user what will be
 * ignored. The main process stays authoritative.
 */
function parseArgsPreview(text) {
  const tokens = String(text ?? '').trim().split(/\s+/).filter(Boolean)
  const longFlag = /^--[A-Za-z0-9][A-Za-z0-9._-]*(=[A-Za-z0-9._:@/%,+~=-]+)?$/
  const shortFlag = /^-[A-Za-z]$/
  const value = /^[A-Za-z0-9][A-Za-z0-9._:@,+~=-]*$/
  const portFlag = /^(--port|--listen|-p)(=|$)/
  const dropped = []
  let expectValue = false
  let dropValue = false
  for (const token of tokens) {
    if (token.startsWith('-')) {
      if (portFlag.test(token)) {
        dropped.push(token)
        dropValue = !token.includes('=')
        expectValue = false
        continue
      }
      if (!longFlag.test(token) && !shortFlag.test(token)) {
        dropped.push(token)
        dropValue = false
        expectValue = false
        continue
      }
      dropValue = false
      expectValue = !token.includes('=')
      continue
    }
    if (dropValue) {
      dropped.push(token)
      dropValue = false
      expectValue = false
      continue
    }
    if (expectValue && value.test(token)) {
      expectValue = false
      continue
    }
    dropped.push(token)
    expectValue = false
  }
  return dropped
}

/** Persist one patch and repaint; returns the main-process answer so callers can flag errors. */
async function patchSettings(patch) {
  const result = await window.api.setSettings(patch).catch(() => null)
  // A refused write still answers with the stored settings, so the sheet never drifts.
  if (result?.settings) settings = { ...(settings ?? {}), ...result.settings }
  renderSettingsSheet()
  return result
}

const UPDATE_NOTE_KEYS = {
  idle: 'sheet.updateCurrent',
  checking: 'sheet.updateChecking',
  found: 'sheet.updateFound',
  latest: 'sheet.updateLatest',
  failed: 'sheet.updateFailed',
}

/** One sentence per failure reason: "check failed" alone hid a build-time omission, an env kill
 *  switch and a dead network behind the same words. */
const UPDATE_FAIL_KEYS = {
  unconfigured: 'sheet.updateUnconfigured',
  disabled: 'sheet.updateDisabled',
  offline: 'sheet.updateOffline',
  server: 'sheet.updateServer',
}

/** One state object drives the note, so switching language re-renders the current message instead of a stale one. */
function renderUpdateNote(
  kind = updateNoteState.kind,
  version = updateNoteState.version,
  reason = updateNoteState.reason,
) {
  updateNoteState = { kind, version, reason }
  if (kind === 'failed') {
    const key = UPDATE_FAIL_KEYS[reason] || UPDATE_NOTE_KEYS.failed
    els.updateNote.textContent = t(key, { status: version || '—' })
    return
  }
  const key = UPDATE_NOTE_KEYS[kind] || UPDATE_NOTE_KEYS.idle
  els.updateNote.textContent = t(key, { version: version || appInfo?.version || '—' })
}

async function openSettings() {
  closeModal(false)
  try {
    appInfo = await window.api.getAppInfo()
  } catch {
    appInfo = null
  }
  try {
    settings = await window.api.getSettings()
  } catch {
    settings = null
  }
  els.settingsVersion.textContent = `v${appInfo?.version ?? '—'}`
  // The contact address is baked in at packaging time (CONTACT_EMAIL). Hide the entry
  // — and the separator before it — when this build shipped without one.
  const contactEmail = appInfo?.developer?.email || ''
  els.devEmailText.textContent = contactEmail
  els.devEmail.hidden = !contactEmail
  const emailSeparator = els.devEmail.previousElementSibling
  if (emailSeparator?.classList.contains('dev-sep')) emailSeparator.hidden = !contactEmail
  clearTimeout(updateNoteTimer)
  els.updateBtn.textContent = t('update.check')
  els.updateBtn.disabled = false
  renderUpdateNote('idle', appInfo?.version)
  renderAutoLaunch(appInfo?.autoLaunch)
  // Cheap, silent probes: the count is current before the sheet is visible, and a slow
  // read lands a moment later without blocking the open.
  renderPermissionNote()
  void readPermissions()
  syncSettingsControls(document.documentElement.dataset.theme, state?.lang)
  renderSettingsSheet()
  els.settings.hidden = false
  document.body.classList.add('sheet-open')
  // Focus the card, not the close button: a focused X draws a focus ring on open.
  document.querySelector('.sheet-card').focus({ preventScroll: true })
}

function closeSettings() {
  els.perms.hidden = true
  els.settings.hidden = true
  document.body.classList.remove('sheet-open')
}

async function openExternal(url) {
  if (!url) return
  await window.api.openExternal(url).catch(() => null)
}

/** Update checks report through the button label plus one line of status text. */
async function checkUpdates() {
  clearTimeout(updateNoteTimer)
  els.updateBtn.textContent = t('update.checking')
  els.updateBtn.disabled = true
  renderUpdateNote('checking')
  try {
    const result = await window.api.checkUpdate()
    if (!result?.ok) {
      els.updateBtn.textContent = t('update.failed')
      renderUpdateNote('failed', result?.status ? String(result.status) : '', result?.reason)
      return
    }
    if (result.hasUpdate) {
      els.updateBtn.textContent = t('update.found')
      renderUpdateNote('found', result.latest)
    } else {
      els.updateBtn.textContent = t('update.latest')
      renderUpdateNote('latest', result.latest || appInfo?.version)
    }
  } finally {
    els.updateBtn.disabled = false
    updateNoteTimer = setTimeout(() => {
      els.updateBtn.textContent = t('update.check')
      renderUpdateNote('idle', appInfo?.version)
    }, 4000)
  }
}

function formatSize(bytes) {
  const value = Number(bytes) || 0
  if (!value) return '0 B'
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(value / 1024))} KB`
}

let downloadDismissed = false
let lastDownloadProgress = null

/** Progress panel: the bar plus a tabular byte count; the download runs in the main process. */
function setDownloadProgress(info) {
  lastDownloadProgress = info
  const percent = Math.max(0, Math.min(100, Number(info.percent) || 0))
  els.downloadTitle.textContent = t('update.downloadingTitle')
  els.downloadVersion.textContent = t('update.downloadingBody', { version: info.latest || '' })
  els.downloadFill.style.width = `${percent}%`
  els.downloadProgress.setAttribute('aria-valuenow', String(percent))
  els.downloadStats.textContent = t('update.downloadingStats', {
    percent: String(percent),
    done: formatSize(info.received),
    total: formatSize(info.total),
  })
  els.downloadCancel.textContent = t('update.cancelDownload')
  els.downloadBackground.textContent = t('update.background')
  if (!downloadDismissed) els.download.hidden = false
}

function hideDownloadPanel({ dismissed = false } = {}) {
  els.download.hidden = true
  downloadDismissed = dismissed
}

els.downloadBackground.addEventListener('click', () => hideDownloadPanel({ dismissed: true }))
els.downloadCancel.addEventListener('click', async () => {
  hideDownloadPanel({ dismissed: true })
  downloadStatus = ''
  showHint()
  const result = await window.api.cancelUpdateDownload().catch(() => null)
  if (result?.ok) notice(t('update.cancelled'))
})
els.download.addEventListener('click', (event) => {
  if (event.target === els.download) hideDownloadPanel({ dismissed: true })
})

/** Completion dialog: install now, reveal the file, or deal with it later. */
function closeUpdateDialog() {
  els.update.hidden = true
}

function openUpdateDialog(info) {
  els.updateTitle.textContent = t('update.readyTitle')
  els.updateBody.textContent = ''
  els.updateBody.append(el('p', null, t('update.readyBody', { version: info.latest, size: formatSize(info.size) })))
  els.updateBody.append(el('p', null, t('update.readyHint')))
  els.updateInstall.textContent = t('update.installNow')
  els.updateFolder.textContent = t('update.openFolder')
  els.updateLater.textContent = t('update.later')
  els.update.hidden = false
  els.updateInstall.focus()
}

els.updateInstall.addEventListener('click', async () => {
  els.updateInstall.disabled = true
  const result = await window.api.installUpdate().catch(() => null)
  els.updateInstall.disabled = false
  closeUpdateDialog()
  if (result?.ok) notice(t('update.installStarted'))
  else notice(result?.message || t('update.installFailed'), true)
})

els.updateFolder.addEventListener('click', async () => {
  await window.api.showUpdateFile().catch(() => null)
  closeUpdateDialog()
})

els.updateLater.addEventListener('click', closeUpdateDialog)
els.update.addEventListener('click', (event) => {
  if (event.target === els.update) closeUpdateDialog()
})

/* ---------- System permissions (macOS only) ---------- */

/**
 * Latest report from the main process. Probes are silent (see electron/permissions.mjs), so
 * the sheet refreshes them whenever it matters: on open, on every return to the window and on
 * demand. The report is *not* cleared before a refresh — the previous counts stay on screen
 * instead of flashing "reading…" each time.
 */
let permissionReport = null

/** Row states the sheet knows; anything unexpected renders as the warning chip. */
const PERMISSION_STATES = new Set(['granted', 'missing'])

/** One-shot line above the footnote: what clicking "Open Settings" just did. Cleared by the
 *  next real check, so it never outlives the situation it describes. */
let permHintOverride = null

function permissionState(item) {
  return PERMISSION_STATES.has(item?.state) ? item.state : 'missing'
}

/** One sentence for the row note and the report head, so the two can never drift apart. */
function permissionSummary() {
  return permissionReport
    ? t('perm.summary', { granted: permissionReport.grantedCount, total: permissionReport.total })
    : t('sheet.permissionsChecking')
}

/** One line under the label, exactly like the update row above it: "已开通 2/4 项". */
function renderPermissionNote() {
  const supported = Boolean(appInfo?.permissions?.supported)
  els.permRow.hidden = !supported
  if (!supported) return
  els.permNote.textContent = permissionSummary()
}

/** Paint the report: one chip per row, one meter segment per permission. */
function renderPermissionPanel() {
  if (!permissionReport) return
  els.permsSummary.textContent = permissionSummary()
  const segments = els.permsMeter.children
  // Reuse the segments between refreshes so the bar animates instead of rebuilding.
  while (segments.length < permissionReport.items.length) els.permsMeter.append(el('i'))
  while (segments.length > permissionReport.items.length) segments[segments.length - 1].remove()
  permissionReport.items.forEach((item, index) => {
    segments[index].dataset.state = permissionState(item)
  })

  for (const row of els.permsList.querySelectorAll('.perm')) {
    const item = permissionReport.items.find((entry) => entry.id === row.dataset.perm)
    const state = permissionState(item)
    const chip = row.querySelector('.perm-state')
    chip.dataset.state = state
    // The chip carries no visible label, so the state has to reach assistive tech another way.
    chip.setAttribute('aria-label', t(`perm.${state}`))
    chip.title = t(`perm.${state}`)
    const hint = row.querySelector('.perm-hint')
    if (hint?.dataset.i18n) hint.textContent = t(hint.dataset.i18n)
  }

  // Which app is being authorised: the usual reason for "granted but still missing" is a
  // different copy (dmg, old build) or a translocated path, and both are visible here.
  const owner = permissionReport.owner
  if (owner) {
    els.permsOwner.textContent = owner.path
    els.permsOwner.classList.toggle('is-warning', Boolean(owner.transient))
  }
  els.permsNote.textContent = permHintOverride || (owner?.transient ? t('perm.transient') : t('perm.footnote'))
}

async function readPermissions() {
  if (!appInfo?.permissions?.supported) return
  permHintOverride = null
  const report = await window.api.readPermissions().catch(() => null)
  if (report?.supported) permissionReport = report
  renderPermissionNote()
  renderPermissionPanel()
  // Nothing to fall back on and the read failed: say so, do not leave a dash behind.
  if (!permissionReport) els.permNote.textContent = t('sheet.permissionsFailed')
}

function openPermissions() {
  els.perms.hidden = false
  document.body.classList.add('sheet-open')
  document.querySelector('.perms-card').focus({ preventScroll: true })
  void readPermissions()
}

function closePermissions() {
  if (els.perms.hidden) return
  els.perms.hidden = true
  els.permBtn.focus({ preventScroll: true })
}

/** System Settings is a separate app: coming back to this window is when the answer changes. */
window.addEventListener('focus', () => {
  if (!els.perms.hidden) void readPermissions()
})

els.permBtn.addEventListener('click', openPermissions)
els.permsClose.addEventListener('click', closePermissions)
els.permsRecheck.addEventListener('click', () => void readPermissions())
els.perms.addEventListener('click', (event) => {
  if (event.target === els.perms) closePermissions()
})
els.permsList.addEventListener('click', async (event) => {
  const button = event.target.closest('.perm-open')
  const row = button?.closest('.perm')
  if (!row) return
  const result = await window.api.openPermissionSettings(row.dataset.perm).catch(() => null)
  // The pane was opened after registering this app with macOS: say so, otherwise the extra row
  // that just appeared in System Settings looks like it came from nowhere.
  if (result?.registered) {
    permHintOverride = t('perm.registered')
    renderPermissionPanel()
  }
})

els.settingsBtn.addEventListener('click', openSettings)
els.settingsClose.addEventListener('click', closeSettings)
els.settings.addEventListener('click', (event) => {
  if (event.target === els.settings) closeSettings()
})
els.devEmail.addEventListener('click', () => openExternal(`mailto:${appInfo?.developer?.email || ''}`))
els.devName.addEventListener('click', () => openExternal(appInfo?.developer?.github))
els.devGithub.addEventListener('click', () => openExternal(appInfo?.github))
els.devSite.addEventListener('click', () => openExternal(appInfo?.site))
els.sponsorBtn.addEventListener('click', () => openExternal(appInfo?.developer?.github))
els.updateBtn.addEventListener('click', () => checkUpdates())

els.themeSeg.addEventListener('click', (event) => {
  const item = event.target.closest('.seg-item')
  if (item) void applyTheme(item.dataset.value)
})

els.langSeg.addEventListener('click', (event) => {
  const item = event.target.closest('.seg-item')
  if (item) void switchLanguage(item.dataset.value)
})

/** Boolean settings: the switch flips optimistically, and reverts if the main process refuses. */
function bindSwitch(button, key) {
  button.addEventListener('click', async () => {
    const next = button.dataset.on !== 'true'
    setSwitch(button, next)
    const result = await window.api.setSettings({ [key]: next }).catch(() => null)
    if (result?.ok) {
      settings = { ...(settings ?? {}), ...result.settings }
      renderSettingsSheet()
      return
    }
    // A refused write answers with the stored settings: repaint from those, then say why.
    if (result?.settings) settings = { ...(settings ?? {}), ...result.settings }
    renderSettingsSheet()
    if (result?.message) notice(result.message, true)
  })
}

bindSwitch(els.showTray, 'showTray')
bindSwitch(els.showDock, 'showDock')
bindSwitch(els.telemetry, 'telemetry')
bindSwitch(els.autoUpdateCheck, 'autoUpdateCheck')

/**
 * "Prevent idle sleep" only exists at launch time (the spawn is wrapped in `caffeinate -i`),
 * so a running instance has to be restarted for a toggle to take effect. The main process
 * reports `restartRequired` only while an app-managed DSH is running — with nothing running
 * the switch is saved silently and applies on the next start.
 *
 * Confirming restarts DSH; declining is not "apply later" but a rollback, so the row always
 * shows a setting that is actually in force.
 */
els.preventSleep.addEventListener('click', async () => {
  if (els.preventSleep.disabled) return
  const next = els.preventSleep.dataset.on !== 'true'
  setSwitch(els.preventSleep, next)
  const result = await window.api.setSettings({ preventSleep: next }).catch(() => null)
  if (!result?.ok) {
    setSwitch(els.preventSleep, !next)
    return
  }
  settings = { ...(settings ?? {}), ...result.settings }
  renderSettingsSheet()
  if (!result.restartRequired) return

  const confirmed = await showModal({
    title: t('sleep.restartTitle'),
    lines: [t('sleep.restartDetail')],
    confirmText: t('sleep.restartNow'),
  })
  if (confirmed) {
    closeSettings()
    runAction(() => window.api.restart(), t('notice.restarting'), t('notice.restarted'))
    return
  }

  const reverted = await window.api.setSettings({ preventSleep: !next }).catch(() => null)
  if (reverted?.settings) settings = { ...(settings ?? {}), ...reverted.settings }
  renderSettingsSheet()
  els.preventSleep.focus()
  notice(t('sleep.reverted'))
})

els.registrySeg.addEventListener('click', (event) => {
  const item = event.target.closest('.seg-item')
  if (item) void patchSettings({ npmRegistry: item.dataset.value })
})

els.openTargetSeg.addEventListener('click', (event) => {
  const item = event.target.closest('.seg-item')
  if (item) void patchSettings({ openTarget: item.dataset.value })
})

/**
 * Proxy: saved on Enter or on blur. An unparsable value is refused without touching the
 * stored proxy, and the field keeps what the user typed so it can be corrected in place.
 */
async function commitProxy() {
  if (!settings) return
  const raw = els.proxyField.value
  const result = await patchSettings({ proxy: raw })
  if (!result) return
  const invalid = result.ok === false && result.invalid === 'proxy'
  els.proxyField.classList.toggle('is-invalid', invalid)
  els.proxyNote.classList.toggle('is-error', invalid)
  if (invalid) {
    els.proxyNote.textContent = t('sheet.proxyInvalid')
    return
  }
  const running = state?.status === 'running' || state?.status === 'external'
  els.proxyNote.textContent = running && settings.proxy ? t('sheet.proxyRestart') : t('sheet.proxyHint')
}

/** Extra DSH arguments: the main process reports which tokens it refused. */
async function commitArgs() {
  if (!settings) return
  const result = await patchSettings({ dshArgs: els.argsField.value })
  if (!result) return
  const dropped = result.dropped ?? []
  els.argsNote.textContent = dropped.length
    ? t('sheet.argsDropped', { args: [...new Set(dropped)].join(' ') })
    : t('sheet.argsHint')
  els.argsNote.classList.toggle('is-error', dropped.length > 0)
}

/** Port: only editable while DSH is stopped, and it takes effect on the next start. */
async function commitPort() {
  if (!settings || els.portField.disabled) return
  const port = Number(String(els.portField.value).trim())
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    els.portField.classList.add('is-invalid')
    els.portNote.classList.add('is-error')
    els.portNote.textContent = t('sheet.portInvalid')
    els.portField.value = String(settings.port ?? 3080)
    return
  }
  if (port === settings.port) {
    els.portField.classList.remove('is-invalid')
    return
  }
  const result = await window.api.setPort(port).catch(() => null)
  if (!result?.ok) {
    els.portField.classList.add('is-invalid')
    els.portNote.classList.add('is-error')
    els.portNote.textContent = result?.message || t('sheet.saveFailed')
    els.portField.value = String(settings.port ?? 3080)
    return
  }
  settings = { ...settings, port: result.port ?? port }
  els.portField.value = String(settings.port)
  els.portField.classList.remove('is-invalid')
  els.portNote.classList.remove('is-error')
  els.portNote.textContent = t('sheet.portSaved', { port: settings.port })
  try {
    render(await window.api.getState())
  } catch {
    // Completed by the status event.
  }
}

/** Enter saves, Escape restores the stored value, blur saves too — one shared behaviour. */
function bindField(input, commit) {
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      void commit()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      renderSettingsSheet()
      input.blur()
    }
  })
  input.addEventListener('blur', () => {
    void commit()
  })
}

bindField(els.portField, commitPort)
bindField(els.proxyField, commitProxy)
bindField(els.argsField, commitArgs)

/** Turning the switch: the main process owns the OS login item, the button only reflects the result. */
els.autoLaunch.addEventListener('click', async () => {
  if (els.autoLaunch.disabled) return
  const next = els.autoLaunch.dataset.on !== 'true'
  els.autoLaunch.disabled = true
  try {
    const result = await window.api.setAutoLaunch(next)
    if (result?.ok) {
      appInfo = { ...(appInfo ?? {}), autoLaunch: { supported: result.supported, enabled: result.enabled } }
      renderAutoLaunch(appInfo.autoLaunch)
    } else {
      els.autoLaunchNote.textContent = t('sheet.autoLaunchFailed')
    }
  } catch {
    els.autoLaunchNote.textContent = t('sheet.autoLaunchFailed')
  } finally {
    const supported = Boolean(appInfo?.autoLaunch?.supported)
    els.autoLaunch.disabled = !supported
  }
})

window.api.onEvent((payload) => {
  if (payload.type === 'log') appendLine(payload.line)
  else if (payload.type === 'state') render(payload.state)
  else if (payload.type === 'update-available') {
    closeUpdateDialog()
    downloadDismissed = false
    setDownloadStatus(t('update.downloading', { version: payload.latest, percent: 0 }))
    setDownloadProgress({ latest: payload.latest, percent: 0, received: 0, total: payload.size ?? 0 })
  } else if (payload.type === 'update-progress') {
    setDownloadStatus(t('update.downloading', { version: payload.latest, percent: payload.percent ?? 0 }))
    setDownloadProgress(payload)
  } else if (payload.type === 'update-progress-show') {
    downloadDismissed = false
    if (lastDownloadProgress?.latest === payload.latest) setDownloadProgress(lastDownloadProgress)
    else setDownloadProgress({ latest: payload.latest, percent: 0, received: 0, total: 0 })
  } else if (payload.type === 'update-downloaded') {
    hideDownloadPanel({ dismissed: true })
    downloadStatus = ''
    lastDownloadProgress = null
    showHint()
    openUpdateDialog(payload)
  } else if (payload.type === 'update-download-failed') {
    hideDownloadPanel({ dismissed: true })
    downloadStatus = ''
    lastDownloadProgress = null
    showHint()
    notice(t('update.downloadFailed'), true)
  } else if (payload.type === 'update-cancelled') {
    hideDownloadPanel({ dismissed: true })
    downloadStatus = ''
    lastDownloadProgress = null
    showHint()
  } else if (payload.type === 'update-unsupported') {
    notice(t('update.unsupported'), true)
  }
})

/** Quit immediately: no confirmation. The main process stops a managed DSH on the way out. */
async function requestQuit() {
  await window.api.quit()
}

/* ---------- Boot overlay ---------- */

const BOOT_MIN_MS = 360
let bootHidden = false
const bootStartedAt = Date.now()

/** Remove the overlay once the first state is ready; always remove it, success or failure, so the spinner never gets stuck. */
function finishBoot() {
  if (bootHidden) return
  bootHidden = true
  const wait = Math.max(0, BOOT_MIN_MS - (Date.now() - bootStartedAt))
  setTimeout(() => {
    els.boot.classList.add('is-hidden')
    setTimeout(() => {
      els.boot.hidden = true
    }, 260)
  }, wait)
}

/** Language switch: swap the dictionary, re-render static and dynamic copy, then re-render from the current state. */
async function applyLanguage(lang) {
  closeModal(false)
  window.i18n.lang = LANGS.includes(lang) ? lang : 'zh'
  document.documentElement.lang = window.i18n.lang === 'en' ? 'en' : 'zh-CN'
  applyStaticTexts()
  if (state) render(state)
  syncHeaderButtons(document.documentElement.dataset.theme, window.i18n.lang)
  syncSettingsControls(document.documentElement.dataset.theme, window.i18n.lang)
  renderSettingsSheet()
  renderUpdateNote()
  renderPermissionNote()
  renderPermissionPanel()
  renderVersionValue()
  renderVersionOptions()
  if (flowMode) {
    els.flowTitle.textContent = t(flowMode === 'install' ? 'flow.installTitle' : 'flow.upgradeTitle')
    els.targetLabel.textContent = t(flowMode === 'install' ? 'flow.installVersion' : 'flow.targetVersion')
    els.flowPrimary.textContent = t(flowMode === 'install' ? 'flow.startInstall' : 'flow.startUpgrade')
    if (flowPlan) renderPlan(flowPlan)
  }
  renderLogs(logLines)
}

async function boot() {
  // Fallback: never keep spinning even if the main process misbehaves.
  const guard = setTimeout(() => {
    if (bootHidden) return
    finishBoot()
    notice(t('notice.readStateTimeout'), true)
  }, 8000)

  try {
    const [logs, current] = await Promise.all([
      window.api.getLogs().catch(() => ({ lines: [] })),
      window.api.getState(),
    ])
    await applyLanguage(current.lang)
    renderLogs(logs?.lines ?? [])
    renderVersionValue()
    render(current)
  } catch (error) {
    notice(error.message || t('notice.readStateFailed'), true)
  } finally {
    clearTimeout(guard)
    finishBoot()
    loadVersions()
  }
}

boot()
