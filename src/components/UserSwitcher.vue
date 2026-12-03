<script setup lang="ts">
import { computed, ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useUserStore } from '../stores/user';
import { useTarotStore } from '../stores/tarot';

/**
 * 账号浮标。原来是「本机档案切换」——本质是换个 id 发请求，谁都能冒充谁。
 * 现在账号是真的，这里就只做三件事：看我是谁、改称呼、退出登录。
 */
const user = useUserStore();
const tarot = useTarotStore();
const router = useRouter();

const open = ref(false);
const busy = ref(false);
const editing = ref(false);
const nameInput = ref('');

const toneLabel = computed(() => {
  const t = user.profile?.tone;
  return t === 'direct' ? '直接' : t === 'mystical' ? '神秘' : '温柔';
});

onMounted(() => {
  user.ensureSession();
});

function toggle() {
  open.value = !open.value;
  if (open.value) {
    editing.value = false;
    nameInput.value = user.profile?.preferredName ?? '';
  }
}

async function saveName() {
  const next = nameInput.value.trim();
  busy.value = true;
  await user.updateProfile({ preferredName: next || null });
  busy.value = false;
  editing.value = false;
}

async function signOut() {
  if (busy.value) return;
  busy.value = true;
  try {
    await user.logout();
    // 清掉上一个人留在内存里的牌阵与历史，避免退出瞬间还看得见
    tarot.resetDivination();
    tarot.history = [];
    open.value = false;
    await router.replace('/login');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div
    v-if="user.isLoggedIn"
    class="fixed bottom-5 right-4 sm:bottom-6 sm:right-6 z-50 select-none
           pb-[env(safe-area-inset-bottom)]"
  >
    <!-- 折叠态：圆形爪印章 -->
    <button
      @click="toggle"
      class="w-11 h-11 rounded-full flex items-center justify-center
             bg-paper-50/95 backdrop-blur border border-gold-500/55
             text-moss-700 shadow-paper transition-all duration-200
             hover:border-gold-500 hover:text-moss-900 hover:shadow-lift"
      :title="user.displayName"
      aria-label="账号"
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
      <div class="flex items-baseline justify-between mb-1">
        <div class="label-cn">账号</div>
        <span v-if="user.isAdmin" class="text-[9px] tracking-[0.18em] text-gold-600">管理员</span>
      </div>

      <div class="flex items-baseline gap-2 mb-3">
        <span class="font-serif-cn text-[15px] text-ink-900 truncate">
          {{ user.profile?.preferredName || user.username }}
        </span>
        <span v-if="user.profile?.preferredName" class="text-[10.5px] text-ink-400 truncate">
          @{{ user.username }}
        </span>
      </div>

      <!-- 改称呼：解读里会用它来称呼你 -->
      <div v-if="editing" class="mb-3">
        <input
          v-model="nameInput"
          maxlength="20"
          placeholder="希望被怎么称呼"
          class="field w-full px-2.5 py-1.5 text-[11.5px]"
          @keyup.enter="saveName"
        />
        <div class="flex gap-2 mt-2">
          <button
            class="px-3 py-1 rounded-sm text-[11px] border border-gold-500/60 text-ink-700
                   hover:bg-gold-50 transition-colors"
            :disabled="busy"
            @click="saveName"
          >
            保存
          </button>
          <button
            class="px-3 py-1 rounded-sm text-[11px] text-ink-400 hover:text-ink-600"
            @click="editing = false"
          >
            取消
          </button>
        </div>
      </div>
      <button
        v-else
        class="mb-3 text-[10.5px] text-ink-400 hover:text-gold-700 transition-colors"
        @click="editing = true"
      >
        改称呼 →
      </button>

      <div class="text-[10.5px] text-ink-400 leading-relaxed mb-3">
        语气 {{ toneLabel }}<span v-if="user.profile?.zodiac"> · {{ user.profile.zodiac }}</span>
        <br />
        <span class="text-ink-300">你的牌阵与历史只有你自己看得见</span>
      </div>

      <div class="pt-3 border-t border-paper-400 flex items-center justify-between">
        <div class="flex items-center gap-3">
          <router-link
            to="/profile"
            class="text-[11px] text-ink-500 hover:text-gold-700 transition-colors"
            @click="open = false"
          >
            画像
          </router-link>
          <router-link
            to="/settings"
            class="text-[11px] text-ink-500 hover:text-gold-700 transition-colors"
            @click="open = false"
          >
            设置
          </router-link>
        </div>
        <button
          class="px-2.5 py-1 rounded-sm text-[11px] border border-paper-400 text-ink-600
                 transition-colors hover:border-[#9b3b2a]/45 hover:text-[#9b3b2a]
                 disabled:opacity-50 disabled:cursor-not-allowed"
          :disabled="busy"
          @click="signOut"
        >
          {{ busy ? '退出中…' : '退出登录' }}
        </button>
      </div>

      <p v-if="user.error" class="mt-2 text-[10.5px] text-rust-600">{{ user.error }}</p>
    </div>
  </div>
</template>
