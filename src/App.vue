<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import UserSwitcher from './components/UserSwitcher.vue';

const route = useRoute();

/**
 * 首页的首屏就是那张整幅的图，导航和按钮都画在图里，
 * 所以首页不显示站内页眉，也不再叠页边植物——否则两套页眉会重叠。
 * 登录页同理：还没登录，页眉上的入口一个都点不了，不如整页只留一张表单。
 */
const isHome = computed(() => route.name === 'home');
const isBare = computed(() => isHome.value || route.name === 'login');
</script>

<template>
  <div class="app min-h-screen flex flex-col">
    <!-- 页边水彩植物：固定图层，滚不动，像装帧的花边 -->
    <div v-if="!isBare" class="page-frame" aria-hidden="true" />

    <!-- ============ 页眉 ============ -->
    <header v-if="!isBare" class="relative z-20">
      <div class="max-w-wide mx-auto px-4 sm:px-6 h-[74px] sm:h-[86px] flex items-center gap-3 sm:gap-8">
        <!-- 月牙 + 字标 -->
        <router-link to="/" class="group flex items-center gap-2.5 shrink-0">
          <svg viewBox="0 0 32 32" class="w-[26px] h-[26px] sm:w-[30px] sm:h-[30px]" fill="none" aria-hidden="true">
            <path
              d="M26.2 21.6A11 11 0 0 1 11.4 6.1a10.4 10.4 0 1 0 14.8 15.5Z"
              fill="#C0A05E"
              fill-opacity="0.18"
              stroke="#A98A48"
              stroke-width="1.1"
              stroke-linejoin="round"
            />
          </svg>
          <span class="font-display italic text-[19px] sm:text-[23px] tracking-[0.01em] text-ink-900">
            Purrcana
          </span>
          <span class="hidden md:inline-block pl-3.5 border-l border-gold-500/40
                       font-serif-cn text-[11px] tracking-[0.24em] text-ink-600">
            普尔卡纳
          </span>
        </router-link>

        <!-- 导航：星芒分隔 -->
        <nav class="flex items-center gap-1 sm:gap-3.5 shrink-0 whitespace-nowrap ml-auto sm:ml-0
                    text-[10.5px] sm:text-[13px] tracking-[0.02em] sm:tracking-[0.14em]">
          <router-link to="/tarot" class="nav-link">塔罗</router-link>
          <span class="orn-star opacity-60">✦</span>
          <router-link to="/history" class="nav-link">过往</router-link>
          <span class="orn-star opacity-60">✦</span>
          <router-link to="/profile" class="nav-link">画像</router-link>
          <span class="orn-star opacity-60">✦</span>
          <router-link to="/about" class="nav-link">关于</router-link>
          <span class="orn-star opacity-60">✦</span>
          <router-link to="/settings" class="nav-link">设置</router-link>
        </nav>

        <!-- 爪印徽章：纯装饰，手机上让位给导航 -->
        <div class="ml-auto shrink-0 hidden sm:block">
          <span
            class="flex items-center justify-center w-[34px] h-[34px] rounded-[9px]
                   border border-gold-500/55 bg-paper-50/60 text-moss-700"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" class="w-[17px] h-[17px]" fill="currentColor">
              <ellipse cx="7.2" cy="9.1" rx="1.9" ry="2.5" />
              <ellipse cx="12" cy="7.4" rx="1.9" ry="2.6" />
              <ellipse cx="16.8" cy="9.1" rx="1.9" ry="2.5" />
              <ellipse cx="19.6" cy="13.6" rx="1.6" ry="2" />
              <path d="M12 12.2c2.9 0 5.2 2.2 5.2 4.6 0 1.9-1.6 3-3.4 2.6-.6-.1-1.2-.2-1.8-.2s-1.2.1-1.8.2c-1.8.4-3.4-.7-3.4-2.6 0-2.4 2.3-4.6 5.2-4.6Z" />
            </svg>
          </span>
        </div>
      </div>
    </header>

    <main class="relative z-10 flex-1">
      <router-view v-slot="{ Component }">
        <transition name="fade" mode="out-in">
          <component :is="Component" />
        </transition>
      </router-view>
    </main>

    <!-- 账号浮标：看我是谁、改称呼、退出登录 -->
    <UserSwitcher />

    <!-- ============ 页脚 ============ -->
    <footer v-if="!isBare" class="relative z-10">
      <div class="max-w-wide mx-auto px-6 pb-24 sm:pb-9 pt-6">
        <div class="flex items-center justify-center gap-3 mb-4">
          <span class="orn-line right"></span>
          <span class="orn-star">✦</span>
          <span class="orn-line"></span>
        </div>
        <p class="text-center font-display text-[10.5px] tracking-[0.28em] text-ink-500">
          PURRCANA · 普尔卡纳 · 仅供娱乐与文化体验
        </p>
      </div>
    </footer>
  </div>
</template>

<style>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.28s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
