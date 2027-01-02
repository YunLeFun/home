<script setup lang="ts">
import { computed, onMounted, shallowRef, useTemplateRef } from 'vue'
import { appName } from '~/constants'
import { getHomeTemplate, listHomeTemplates } from '~/utils/floorplan-registry'
import { isLocalModelId } from '~/utils/local-models'
import HomeLayoutMenu from './HomeLayoutMenu.vue'
import type { HomeThemeId } from '~/composables/home-theme'
import type { CompiledCustomFloorplan, HomeSyncStatus, HomeTemplateId, LocalModelMeta, SavedHomeLayout } from '~/types'

const props = defineProps<{
  templateId: HomeTemplateId
  theme?: HomeThemeId
  activeModelId?: string | null
  customPlans?: readonly CompiledCustomFloorplan[]
  localModels?: readonly LocalModelMeta[]
  syncStatus: HomeSyncStatus
  syncEnabled: boolean
  editMode: boolean
  canUndo: boolean
  canRedo: boolean
  layouts: readonly SavedHomeLayout[]
  activeLayoutId: string | null
}>()

const emit = defineEmits<{
  overlayChange: [open: boolean]
  changeTemplate: [templateId: HomeTemplateId]
  selectModel: [modelId: string]
  openFloorplan: []
  toggleTheme: []
  toggleImmersive: []
  toggleEdit: []
  undo: []
  redo: []
  saveLayout: [name: string]
  applyLayout: [id: string]
  overwriteLayout: [id: string]
  renameLayout: [id: string, name: string]
  removeLayout: [id: string]
}>()

const { session, pending, login, logout, refresh, ownerAccess } = useYunleSession()
const layoutMenu = useTemplateRef('layoutMenu')
const accountMenu = useTemplateRef<HTMLElement>('accountMenu')
defineExpose({
  signedIn: computed(() => Boolean(session.value?.authenticated)),
  pending,
  showLayouts: () => layoutMenu.value?.show(),
  showAccount() {
    if (session.value?.authenticated)
      accountMenu.value?.showPopover()
    else if (!pending.value)
      void login()
  },
})
const { haptic, isImmersiveApp, titleBarVisible, canToggleTitleBar } = useYunleHost()
const moreMenuRef = useTemplateRef<HTMLElement>('moreMenu')
const moreOpen = shallowRef(false)
onClickOutside(moreMenuRef, () => {
  moreOpen.value = false
})
const curatedHomes = computed(() => listHomeTemplates())
const customHomes = computed(() => props.customPlans ?? [])
const modelHomes = computed(() => props.localModels ?? [])
const myHomesCount = computed(() => customHomes.value.length + modelHomes.value.length)
const selectedOption = computed(() => props.activeModelId || props.templateId)
const showFallbackTemplate = computed(() => (
  !props.activeModelId
  && !curatedHomes.value.some(home => home.id === props.templateId)
  && !customHomes.value.some(entry => entry.plan.id === props.templateId)
))
const fallbackTemplate = computed(() => getHomeTemplate(props.templateId))
const selectedName = computed(() => modelHomes.value.find(model => model.id === props.activeModelId)?.name
  ?? customHomes.value.find(entry => entry.plan.id === props.templateId)?.plan.name
  ?? fallbackTemplate.value.name)
const caption = computed(() => {
  const name = selectedName.value
  const start = name.lastIndexOf(' · ')
  return start < 0 ? { prefix: '', title: name } : { prefix: name.slice(0, start + 3), title: name.slice(start + 3) }
})

function onSelectHome(value: string) {
  if (isLocalModelId(value))
    emit('selectModel', value)
  else
    emit('changeTemplate', value as HomeTemplateId)
}
const syncLabel = computed(() => {
  if (props.activeModelId || customHomes.value.some(entry => entry.plan.id === props.templateId))
    return '仅存本机'
  if (!props.syncEnabled)
    return '本地家园'
  if (props.syncStatus === 'syncing')
    return '同步中'
  if (props.syncStatus === 'synced')
    return '云端已同步'
  if (props.syncStatus === 'unauthorized')
    return '游客模式'
  if (props.syncStatus === 'error')
    return '等待重连'
  return '本地已保存'
})

const userInitial = computed(() => {
  const name = session.value?.user?.name || '游客'
  return name.slice(0, 1).toUpperCase()
})

onMounted(refresh)
</script>

<template>
  <header
    class="home-topbar"
    :class="{
      'is-editing': editMode,
      'is-app-immersive': isImmersiveApp,
      'is-app-titlebar': titleBarVisible,
    }"
  >
    <NuxtLink class="home-brand" to="/" :aria-label="`${appName}首页`">
      <img class="home-brand__mark" src="/brand-mark.svg" alt="">
      <span><strong>{{ appName }}</strong><small>我的家园</small></span>
    </NuxtLink>

    <div class="home-topbar__templates">
      <label class="home-template-select">
        <span class="i-carbon-home-services" />
        <span class="sr-only">选择家园模板</span>
        <span class="home-template-select__caption" aria-hidden="true">
          <strong>{{ appName }}</strong>
          <span>
            <span><span class="home-template-select__prefix">{{ caption.prefix }}</span>{{ caption.title }}</span>
            <i class="i-ri-arrow-down-s-line" />
          </span>
        </span>
        <select aria-label="选择家园模板" :value="selectedOption" @change="onSelectHome(($event.target as HTMLSelectElement).value)">
          <optgroup v-if="myHomesCount > 0" label="我的小家（仅本机）">
            <option v-for="entry in customHomes" :key="entry.plan.id" :value="entry.plan.id">
              户型 · {{ entry.plan.name }}
            </option>
            <option v-for="model in modelHomes" :key="model.id" :value="model.id">
              3D · {{ model.name }}
            </option>
          </optgroup>
          <optgroup label="示例与家的足迹">
            <option v-for="template in curatedHomes" :key="template.id" :value="template.id">
              {{ template.name }}
            </option>
            <option v-if="showFallbackTemplate" :value="fallbackTemplate.id">
              {{ fallbackTemplate.name }}
            </option>
          </optgroup>
        </select>
        <span class="i-carbon-chevron-down" />
      </label>
      <button class="ui-btn home-floorplan-btn" type="button" title="上传 3D 模型、AI 制作或手绘户型（仅存本机）" @click="emit('openFloorplan')">
        <span class="i-carbon-floorplan" /><span class="home-floorplan-btn__label">制作小家</span><small v-if="myHomesCount" class="home-floorplan-btn__count">{{ myHomesCount }}</small>
      </button>
      <div v-if="editMode && !activeModelId" class="home-history">
        <button type="button" title="撤销" aria-label="撤销" :disabled="!canUndo" @click="emit('undo')">
          <span class="i-carbon-undo" />
        </button>
        <button type="button" title="重做" aria-label="重做" :disabled="!canRedo" @click="emit('redo')">
          <span class="i-carbon-redo" />
        </button>
      </div>
      <span class="home-sync" :data-status="syncStatus" role="status" aria-live="polite" aria-atomic="true">
        <span class="home-sync__dot" />{{ syncLabel }}
      </span>
    </div>

    <div class="home-topbar__actions">
      <button
        class="ui-btn home-theme-toggle"
        :class="{ 'is-christmas': theme === 'christmas' }"
        type="button"
        :aria-pressed="theme === 'christmas'"
        :title="theme === 'christmas' ? '切换回默认家园主题' : '切换到圣诞装扮主题'"
        @click="emit('toggleTheme')"
      >
        <span class="i-carbon-snowflake" /><span class="home-market-link__text">{{ theme === 'christmas' ? '圣诞主题' : '节日主题' }}</span>
      </button>
      <NuxtLink class="ui-btn home-market-link" to="/market" title="家电市场">
        <span class="i-carbon-store" /><span class="home-market-link__text">市场</span>
      </NuxtLink>
      <HomeLayoutMenu
        v-if="!activeModelId"
        ref="layoutMenu"
        :layouts="layouts"
        :active-layout-id="activeLayoutId"
        @visibility="emit('overlayChange', $event)"
        @save="emit('saveLayout', $event)"
        @apply="emit('applyLayout', $event)"
        @overwrite="emit('overwriteLayout', $event)"
        @rename="(id, name) => emit('renameLayout', id, name)"
        @remove="emit('removeLayout', $event)"
      />
      <button v-if="!activeModelId" class="ui-btn ui-btn--primary home-edit-button" :class="{ 'is-active': editMode }" type="button" :aria-label="editMode ? '完成摆放' : '编辑家园'" :aria-pressed="editMode" @click="emit('toggleEdit')">
        <span v-if="editMode" class="i-carbon-checkmark" />
        <span v-else class="i-carbon-edit" />
        <span class="home-edit-button__full">{{ editMode ? '完成摆放' : '编辑家园' }}</span>
        <span class="home-edit-button__short">{{ editMode ? '完成' : '编辑' }}</span>
      </button>
      <div ref="moreMenu" class="home-more" @keydown.esc.stop="moreOpen = false">
        <button
          class="ui-btn home-more__trigger"
          :class="{ 'is-open': moreOpen }"
          type="button"
          :aria-expanded="moreOpen"
          aria-haspopup="menu"
          aria-label="更多操作"
          title="更多操作"
          @click="haptic('light'); moreOpen = !moreOpen"
        >
          <span class="i-carbon-overflow-menu-horizontal" />
        </button>
        <Transition name="more-menu">
          <div v-if="moreOpen" class="home-more__panel" role="menu" aria-label="更多操作">
            <NuxtLink class="home-more__item" role="menuitem" to="/ha" @click="moreOpen = false">
              <span class="i-carbon-link" />
              <span>连接 Home Assistant</span>
            </NuxtLink>
            <button
              type="button"
              role="menuitem"
              class="home-more__item"
              :class="{ 'is-christmas': theme === 'christmas' }"
              @click="haptic('light'); emit('toggleTheme'); moreOpen = false"
            >
              <span class="i-carbon-snowflake" />
              <span>{{ theme === 'christmas' ? '圣诞主题 · 已开启' : '开启节日主题' }}</span>
            </button>
            <NuxtLink class="home-more__item" role="menuitem" to="/market" @click="moreOpen = false">
              <span class="i-carbon-store" />
              <span>家电市场</span>
            </NuxtLink>
            <button
              type="button"
              role="menuitem"
              class="home-more__item"
              @click="haptic('light'); emit('openFloorplan'); moreOpen = false"
            >
              <span class="i-carbon-floorplan" />
              <span>制作与管理小家</span>
              <small v-if="myHomesCount">{{ myHomesCount }}</small>
            </button>
            <button
              v-if="canToggleTitleBar"
              type="button"
              role="menuitem"
              class="home-more__item"
              @click="haptic('light'); emit('toggleImmersive'); moreOpen = false"
            >
              <span :class="titleBarVisible ? 'i-carbon-fit-to-screen' : 'i-carbon-minimize'" />
              <span>{{ titleBarVisible ? '沉浸全屏显示' : '恢复顶部导航栏' }}</span>
            </button>
            <NuxtLink class="home-more__item" role="menuitem" to="/privacy" @click="moreOpen = false">
              <span class="i-carbon-security" />
              <span>隐私说明</span>
            </NuxtLink>
          </div>
        </Transition>
      </div>
      <button
        v-if="!session?.authenticated"
        class="home-avatar account-login"
        :class="{ 'is-pending': pending }"
        type="button"
        :disabled="pending"
        title="登录云乐坊"
        aria-label="登录云乐坊"
        @click="login"
      >登录</button>
      <div v-else class="account-menu">
        <button type="button" class="home-avatar" popovertarget="home-account" :aria-label="session.user?.name || '云乐坊账号'">{{ userInitial }}</button>
        <section id="home-account" ref="accountMenu" popover @toggle="emit('overlayChange', ($event.target as HTMLElement).matches(':popover-open'))">
          <strong>{{ session.user?.name || '云乐坊账号' }}</strong>
          <small>{{ ownerAccess ? '屋主 · 本机控制' : '云乐坊账号' }}</small>
          <NuxtLink v-if="!ownerAccess" to="/ha">连接 Home Assistant</NuxtLink>
          <a v-if="!ownerAccess" href="http://127.0.0.1:41977/" target="_blank" rel="noopener noreferrer">打开本机面板</a>
          <button type="button" @click="logout">退出登录</button>
        </section>
      </div>
    </div>
  </header>
</template>

<style scoped>
.home-template-select__caption { display: none; }
.home-topbar { display: grid; position: relative; z-index: 20; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 24px; min-height: 76px; padding: 12px 22px; }
.home-brand { display: inline-flex; align-items: center; justify-self: start; gap: 11px; color: var(--brand-ink); text-decoration: none; }
.home-brand__mark { display: block; width: 42px; height: 42px; transition: transform var(--dur-3) var(--ease-spring); }
.home-brand:hover .home-brand__mark { transform: translateY(-2px) rotate(-6deg); }
.home-brand > span:last-child { display: grid; gap: 1px; }
.home-brand strong { font-size: 17px; letter-spacing: -0.02em; }
.home-brand small { color: var(--brand-muted); font-size: 10px; }
.home-topbar__templates { display: flex; align-items: center; gap: 8px; min-width: 0; padding-left: 22px; border-left: 1px solid var(--brand-line-strong); }
.home-template-select { position: relative; display: flex; align-items: center; gap: 8px; min-width: 0; width: 210px; max-width: 100%; min-height: 38px; padding: 0 12px; border: 1px solid var(--brand-outline); border-radius: 14px; background: var(--brand-glass); box-shadow: var(--shadow-sm), inset 0 1px 0 var(--brand-highlight); color: var(--brand-muted); backdrop-filter: blur(14px); transition: box-shadow var(--dur-2) ease, transform var(--dur-3) var(--ease-spring); }
.home-template-select:hover { box-shadow: var(--shadow-md); transform: translateY(-1px); }
.home-template-select select { min-width: 0; width: 100%; border: 0; outline: 0; appearance: none; background: transparent; color: var(--brand-ink); font: inherit; font-size: 13px; font-weight: 650; cursor: pointer; }
.home-template-select > span:last-child { font-size: 12px; pointer-events: none; }
.home-floorplan-btn { color: var(--brand-primary); background: color-mix(in srgb, var(--brand-primary) 9%, var(--brand-glass)); }
.home-floorplan-btn:hover { border-color: var(--brand-primary); }
.home-floorplan-btn__count { padding: 1px 6px; border-radius: 999px; background: color-mix(in srgb, var(--brand-primary) 14%, transparent); font-size: 11px; line-height: 1.3; }
.home-topbar__actions { display: flex; align-items: center; justify-self: end; gap: 10px; }
.home-sync { margin-left: auto; margin-right: 6px; display: inline-flex; align-items: center; gap: 7px; color: var(--brand-muted); font-size: 12px; font-weight: 600; white-space: nowrap; }
.home-sync__dot { width: 7px; height: 7px; border-radius: 50%; background: #9ca49f; box-shadow: 0 0 0 4px rgba(105, 113, 109, 0.12); }
.home-sync[data-status="synced"] .home-sync__dot { background: var(--tone-active); box-shadow: 0 0 0 4px var(--tone-active-soft); }
.home-sync[data-status="syncing"] .home-sync__dot { background: var(--brand-warm); animation: sync-pulse 1s ease-in-out infinite; }
.home-sync[data-status="error"] .home-sync__dot { background: var(--tone-danger); }
.home-history { display: flex; overflow: hidden; border: 1px solid var(--brand-outline); border-radius: 11px; background: var(--brand-glass); animation: rise-in var(--dur-2) var(--ease-out); }
.home-history button { display: grid; place-items: center; width: 34px; height: 34px; border: 0; background: transparent; color: var(--brand-muted); cursor: pointer; }
.home-history button + button { border-left: 1px solid var(--brand-outline); }
.home-history button:disabled { cursor: default; opacity: 0.32; }
.home-edit-button { gap: 7px; padding: 0 14px; }
.home-edit-button__short { display: none; }
.home-more { position: relative; display: none; }
.home-more__trigger { width: 38px; padding: 0; }
.home-more__trigger.is-open { border-color: var(--brand-primary); color: var(--brand-primary); }
.home-more__panel {
  position: absolute;
  z-index: 50;
  top: calc(100% + 8px);
  right: 0;
  display: grid;
  gap: 4px;
  min-width: 184px;
  max-width: calc(100vw - 24px);
  max-height: calc(100dvh - 72px - var(--safe-top, 0px));
  padding: 6px;
  overflow-y: auto;
  border: 1px solid var(--brand-line);
  border-radius: 16px;
  background: var(--brand-glass-strong);
  box-shadow: var(--shadow-lg);
  color: var(--brand-ink);
  backdrop-filter: blur(18px);
}
.home-more__item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 42px;
  padding: 0 12px;
  border: 0;
  border-radius: 11px;
  background: transparent;
  color: var(--brand-ink);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  text-align: left;
  cursor: pointer;
}
.home-more__item:hover,
.home-more__item:active { background: var(--brand-glass-sunken); }
.home-more__item.is-christmas { color: var(--brand-primary); background: var(--brand-primary-soft); }
.home-more__item.is-christmas > span:first-child { color: #d99326; }
.home-more__item small {
  margin-left: auto;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--brand-primary-soft);
  color: var(--brand-primary);
  font-size: 11px;
  font-weight: 700;
}
.more-menu-enter-active { transition: opacity var(--dur-2) ease, translate var(--dur-3) var(--ease-spring); }
.more-menu-leave-active { transition: opacity var(--dur-1) ease; }
.more-menu-enter-from, .more-menu-leave-to { opacity: 0; translate: 0 -6px; }
.home-avatar { display: grid; place-items: center; width: 38px; height: 38px; border: 2px solid var(--brand-surface); border-radius: 50%; background: linear-gradient(145deg, var(--ylf-c-brand-hover), var(--brand-primary)); box-shadow: var(--ylf-glow-brand); color: var(--ylf-c-text-on-accent); font-size: 12px; font-weight: 800; text-decoration: none; cursor: pointer; transition: transform var(--dur-3) var(--ease-spring); }
.home-avatar:hover { transform: scale(1.06); }
.home-avatar.is-pending { opacity: 0.65; }
@keyframes sync-pulse { 50% { opacity: 0.35; transform: scale(0.78); } }
.home-template-select:focus-within { outline: 2px solid var(--brand-primary); }
.home-template-select > span { flex: none; }
.home-history, .home-floorplan-btn { flex: none; }
.home-market-link { background: transparent; border-color: transparent; }
.home-market-link:hover { background: var(--brand-glass); }
.home-theme-toggle { background: transparent; border-color: transparent; }
.home-theme-toggle.is-christmas {
  border-color: color-mix(in srgb, var(--brand-primary) 26%, transparent);
  background: var(--brand-primary-soft);
  color: var(--brand-primary);
}
.home-theme-toggle.is-christmas > span:first-child { color: #d99326; }
html.dark .home-theme-toggle.is-christmas > span:first-child { color: #ffd07a; }
@media (max-width: 1040px) {
  .home-topbar { gap: 12px; padding-inline: 14px; }
  .home-topbar__templates { padding-left: 12px; }
  /* Keep the live region available to screen readers. */
  .home-sync {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
  }
}
@media (max-width: 840px) {
  .home-topbar { gap: 10px; min-height: 64px; padding: 10px; }
  .home-topbar__actions { gap: 6px; }
  .home-brand small, .home-market-link__text { display: none; }
  .home-brand__mark { width: 34px; height: 34px; }
  .home-market-link, .home-theme-toggle { width: 38px; padding: 0; background: var(--brand-glass); border-color: var(--brand-outline); }
  .home-edit-button { padding: 0 10px; }
  .home-template-select { gap: 5px; padding-inline: 8px; }
}
@media (max-width: 720px), (max-width: 960px) and (pointer: coarse) {
  .home-topbar {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
    min-height: auto;
    padding: calc(8px + var(--safe-top, 0px)) max(12px, var(--safe-right, 0px)) 6px max(12px, var(--safe-left, 0px));
  }
  .home-topbar__templates {
    grid-area: 2 / 1 / 3 / -1;
    border: 0;
    padding: 0;
    gap: 8px;
  }
  .home-template-select {
    flex: 1;
    width: auto;
    min-height: 40px;
    padding-inline: 10px;
  }
  .home-template-select select { font-size: 16px; }
  .home-brand { gap: 7px; min-width: 0; overflow: hidden; }
  .home-brand > span:last-child { min-width: 0; overflow: hidden; }
  .home-brand strong { font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .home-brand__mark { flex: none; width: 30px; height: 30px; }
  .home-topbar__actions { gap: 6px; }
  .home-theme-toggle,
  .home-market-link { display: none; }
  .home-more { display: block; }
  .home-edit-button { min-height: 38px; padding: 0 12px; }
  .home-edit-button__full { display: none; }
  .home-edit-button__short { display: inline; }
  .home-floorplan-btn { min-height: 40px; padding-inline: 11px; }
  .home-avatar { width: 38px; height: 38px; }
  .home-topbar .account-login { width: auto; min-width: 48px; padding-inline: 10px; height: 38px; border-radius: 12px; }
  .home-history button { width: 40px; height: 40px; }
  .home-topbar.is-editing .home-floorplan-btn { display: none; }
}
@media (max-width: 380px) {
  .home-floorplan-btn__label { display: none; }
  .home-floorplan-btn { min-width: 40px; padding-inline: 9px; }
  .home-template-select > span:first-child { display: none; }
}
@media (max-width: 350px) {
  .home-brand > span:last-child { display: none; }
}
.home-topbar.is-app-immersive .home-topbar__actions {
  padding-right: max(0px, calc(var(--app-capsule-right, 0px) - 12px));
}
.home-topbar.is-app-titlebar .home-brand {
  display: none;
}
@media (max-width: 720px), (max-width: 960px) and (pointer: coarse) {
  .home-topbar.is-app-immersive .home-brand > span:last-child {
    display: none;
  }
  /* In YunLeFun App titlebar mode, the native iOS navigation bar already owns the title:
     collapse the web topbar into one crisp row so the 3D home gets maximum height. */
  .home-topbar.is-app-titlebar {
    grid-template-columns: minmax(0, 1fr) auto;
    padding-top: 6px;
  }
  .home-topbar.is-app-titlebar .home-topbar__templates {
    grid-area: 1 / 1 / 2 / 2;
  }
  .home-topbar.is-app-titlebar .home-topbar__actions {
    grid-area: 1 / 2 / 2 / 3;
  }
  .home-topbar.is-app-titlebar .home-floorplan-btn,
  .home-topbar.is-app-titlebar .layout-menu {
    display: none;
  }
  .home-topbar.is-app-titlebar.is-editing .home-topbar__templates {
    grid-area: 2 / 1 / 3 / -1;
  }
  .home-topbar.is-app-titlebar.is-editing .home-topbar__actions {
    grid-area: 1 / 1 / 2 / -1;
    width: 100%;
    justify-content: flex-end;
  }
}
.home-topbar .account-login {font-size:12px;white-space:nowrap;width:42px;border-radius:13px}
#home-account {
  position: fixed;
  inset: calc(60px + var(--safe-top, 0px)) max(18px, var(--safe-right, 0px)) auto auto;
  margin: 0;
  padding: 16px;
  min-width: 190px;
  max-width: calc(100vw - 24px);
  background: var(--sheet, var(--brand-glass-strong));
  color: var(--text, var(--brand-ink));
  border: 1px solid var(--hair, var(--brand-line));
  border-radius: 16px;
  box-shadow: 0 8px 35px #17294226;
  backdrop-filter: blur(18px);
}
#home-account:popover-open { display: grid; gap: 8px; }
#home-account small { color: var(--muted, var(--brand-muted)); }
#home-account button, #home-account a {
  display: flex;
  align-items: center;
  min-height: 40px;
  cursor: pointer;
  text-align: left;
  text-decoration: none;
  font: inherit;
  border: 0;
  border-radius: 10px;
  padding: 9px 12px;
  color: var(--accent, var(--brand-primary));
  background: var(--tint, var(--brand-primary-soft));
}
@media (max-width: 720px), (max-width: 960px) and (pointer: coarse) {
  #home-account {
    top: calc(54px + var(--safe-top, 0px));
    right: max(12px, var(--safe-right, 0px));
  }
}
.home-topbar.is-app-immersive #home-account {
  right: max(12px, var(--safe-right, 0px), var(--app-capsule-right, 0px));
}
</style>
