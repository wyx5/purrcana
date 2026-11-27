<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { useUserStore } from '../stores/user';
import { useTarotStore } from '../stores/tarot';

const user = useUserStore();
const tarot = useTarotStore();
const open = ref(false);
const newName = ref('');

const toneLabel = computed(() => {
  const t = user.profile?.tone;
  return t === 'direct' ? '直接' : t === 'mystical' ? '神秘' : '温柔';
});

onMounted(() => {
  user.load();
});

async function pick(id: string) {
  if (id === user.currentId) {
    open.value = false;
    return;
  }
  await user.switchTo(id);
  // 切换后当前这次占卜的上下文不再属于新用户，清掉并重新拉历史
  tarot.resetDivination();
  tarot.history = [];
  await tarot.refreshHistory();
  open.value = false;
}

async function create() {
  const name = newName.value.trim();
  if (!name) return;
  await user.createProfile(name);
  newName.value = '';
  tarot.resetDivination();
  tarot.history = [];
  await tarot.refreshHistory();
  open.value = false;
}
</script>

<template>
  <div class="fixed bottom-5 right-4 sm:bottom-6 sm:right-6 z-50 select-none
              pb-[env(safe-area-inset-bottom)]">
    <!-- 折叠态：圆形爪印章，和参考图右上角的爪印按钮同一意图 -->
    <button
      @click="open = !open"
      class="w-11 h-11 rounded-full flex items-center justify-center
             bg-paper-50/95 backdrop-blur border border-gold-500/55
             text-moss-700 shadow-paper transition-all duration-200
             hover:border-gold-500 hover:text-moss-900 hover:shadow-lift"
      :title="user.displayName"
      aria-label="切换档案"
    >
      <svg viewBox="0 0 24 24" class="w-[19px] h-[19px]" fill="none" aria-hidden="true">
        <path d="M7 9 L5 4 L9 6.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M17 9 L19 4 L15 6.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M6 12 C6 17, 9 20, 12 20 C15 20, 18 17, 18 12 C18 8.5, 15.5 7, 12 7 C8.5 7, 6 8.5, 6 12 Z" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
        <circle cx="9.6" cy="12" r="0.9" fill="currentColor"/>
        <circle cx="14.4" cy="12" r="0.9" fill="currentColor"/>
      </svg>
    </button>

    <!-- 展开态 -->
    <div
      v-if="open"
      class="absolute bottom-[54px] right-0 w-[17rem] rounded-[10px]
             bg-paper-50 border border-moss-500/35 p-4
             shadow-[0_18px_44px_-18px_rgba(46,54,39,0.4)]"
    >
      <div class="label-cn mb-3">切换档案</div>
      <p class="text-[10.5px] text-ink-400 mb-3 leading-relaxed">各档案的数据彼此独立，互不可见。</p>

      <div class="space-y-0.5 mb-3 max-h-52 overflow-y-auto">
        <button
          v-for="p in user.profiles"
          :key="p.id"
          @click="pick(p.id)"
          class="w-full flex items-center justify-between px-2.5 py-2 rounded-sm text-[12.5px]
                 border-l-2 transition-colors duration-150"
          :class="p.id === user.currentId
            ? 'border-gold-500 bg-gold-50 text-ink-800'
            : 'border-transparent text-ink-500 hover:bg-paper-200 hover:text-ink-700'"
        >
          <span class="truncate font-serif-cn">{{ p.name }}</span>
          <span v-if="p.id === user.currentId" class="text-[9px] tracking-[0.2em] text-gold-600">当前</span>
        </button>
      </div>

      <div class="pt-3 border-t border-paper-400">
        <div v-if="user.profile" class="text-[10.5px] text-ink-400 mb-3 leading-relaxed">
          语气 {{ toneLabel }}<span v-if="user.profile.zodiac"> · {{ user.profile.zodiac }}</span>
          <br />
          <span class="text-ink-300 font-display tracking-wider">{{ user.currentId }}</span>
        </div>

        <div class="flex gap-2">
          <input
            v-model="newName"
            @keyup.enter="create"
            placeholder="新档案名字"
            class="field flex-1 min-w-0 px-2.5 py-1.5 text-[11.5px]"
          />
          <button
            @click="create"
            class="px-3 py-1.5 rounded-sm text-[11.5px] tracking-wide shrink-0
                   border border-ink-300 text-ink-600
                   hover:border-gold-500 hover:text-gold-700 transition-colors"
          >
            新建
          </button>
        </div>

        <p v-if="user.error" class="mt-2 text-[10.5px] text-rust-600">{{ user.error }}</p>
      </div>
    </div>
  </div>
</template>
