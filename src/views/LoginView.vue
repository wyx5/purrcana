<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useUserStore } from '../stores/user';
import { useTarotStore } from '../stores/tarot';

const router = useRouter();
const route = useRoute();
const user = useUserStore();
const tarot = useTarotStore();

const tab = ref<'login' | 'register'>('login');
const name = ref('');
const password = ref('');
const confirm = ref('');

const submitting = ref(false);
const localError = ref('');
const adopted = ref(0);

const errorText = computed(() => localError.value || user.error);

const submitLabel = computed(() => {
  if (submitting.value) return tab.value === 'login' ? '登录中…' : '创建中…';
  return tab.value === 'login' ? '进入' : '创建账号';
});

onMounted(async () => {
  await user.ensureSession();
  // 一个账号都还没有时，默认停在注册页——第一次来的人不该先看到登录框
  if (!user.hasUsers) tab.value = 'register';
  if (user.isLoggedIn) router.replace('/tarot');
});

function switchTab(next: 'login' | 'register') {
  tab.value = next;
  localError.value = '';
  user.error = '';
  confirm.value = '';
}

async function submit() {
  localError.value = '';
  user.error = '';

  const account = name.value.trim();
  if (!account) {
    localError.value = '先填个用户名';
    return;
  }
  if (password.value.length < 8) {
    localError.value = '密码至少 8 位';
    return;
  }
  if (tab.value === 'register' && password.value !== confirm.value) {
    localError.value = '两次输入的密码不一样';
    return;
  }

  submitting.value = true;
  try {
    if (tab.value === 'login') {
      const ok = await user.login(account, password.value);
      if (!ok) return;
      // 登录后重新拉历史：上一个账号的记录不能留在内存里
      tarot.resetDivination();
      tarot.history = [];
      await router.replace((route.query.next as string) || '/tarot');
    } else {
      const res = await user.register(account, password.value);
      if (!res) return;
      adopted.value = res.adoptedReadings;
      tarot.resetDivination();
      tarot.history = [];
      // 继承了历史就多停一秒，让人看见这句话再去首页
      await new Promise((r) => setTimeout(r, adopted.value > 0 ? 900 : 200));
      await router.replace('/tarot');
    }
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="min-h-[100svh] flex items-center justify-center px-5 py-14">
    <section class="w-full max-w-[25rem]">
      <!-- 字标：和页眉同一套月牙 + 衬线斜体 -->
      <header class="text-center mb-9">
        <svg viewBox="0 0 32 32" class="w-9 h-9 mx-auto mb-3" fill="none" aria-hidden="true">
          <path
            d="M26.2 21.6A11 11 0 0 1 11.4 6.1a10.4 10.4 0 1 0 14.8 15.5Z"
            fill="#C0A05E"
            fill-opacity="0.18"
            stroke="#A98A48"
            stroke-width="1.1"
            stroke-linejoin="round"
          />
        </svg>
        <h1 class="font-display italic text-[27px] leading-none text-ink-900">Purrcana</h1>
        <p class="mt-2.5 font-serif-cn text-[10.5px] tracking-[0.3em] text-ink-500">普尔卡纳</p>
      </header>

      <div class="panel px-6 pt-6 pb-7 sm:px-7">
        <!-- 两个页签：不用圆角胶囊，用旧书里那种下划线切换 -->
        <div class="flex items-center gap-7 mb-6 border-b border-gold-500/25">
          <button
            v-for="t in (['login', 'register'] as const)"
            :key="t"
            type="button"
            class="pb-2.5 -mb-px text-[12.5px] tracking-[0.16em] transition-colors border-b"
            :class="tab === t
              ? 'text-ink-900 border-gold-600'
              : 'text-ink-400 border-transparent hover:text-ink-600'"
            @click="switchTab(t)"
          >
            {{ t === 'login' ? '登录' : '注册' }}
          </button>
        </div>

        <form @submit.prevent="submit" novalidate>
          <label for="account" class="block mb-1.5 text-[10.5px] tracking-[0.2em] text-ink-500">
            用户名
          </label>
          <input
            id="account"
            v-model="name"
            type="text"
            autocomplete="username"
            autocapitalize="off"
            spellcheck="false"
            placeholder="字母、数字或汉字，3–20 位"
            class="field w-full px-4 py-3 text-[13px]"
          />

          <label for="password" class="block mt-4 mb-1.5 text-[10.5px] tracking-[0.2em] text-ink-500">
            密码
          </label>
          <input
            id="password"
            v-model="password"
            type="password"
            :autocomplete="tab === 'login' ? 'current-password' : 'new-password'"
            placeholder="至少 8 位"
            class="field w-full px-4 py-3 text-[13px]"
          />

          <template v-if="tab === 'register'">
            <label for="confirm" class="block mt-4 mb-1.5 text-[10.5px] tracking-[0.2em] text-ink-500">
              再输一次
            </label>
            <input
              id="confirm"
              v-model="confirm"
              type="password"
              autocomplete="new-password"
              placeholder="确认密码"
              class="field w-full px-4 py-3 text-[13px]"
            />
          </template>

          <p
            v-if="errorText"
            class="mt-3.5 text-[11.5px] leading-relaxed"
            style="color: #9b3b2a"
            role="alert"
          >
            {{ errorText }}
          </p>

          <button type="submit" class="btn-ink w-full mt-6" :disabled="submitting">
            {{ submitLabel }}
          </button>
        </form>
      </div>

      <p class="mt-5 px-2 text-center text-[10.5px] leading-[1.9] text-ink-400">
        <template v-if="tab === 'register'">
          每个人一个账号，各自的牌阵与历史互不可见。<br />
          <span v-if="!user.hasUsers">这是第一个账号，会成为管理员，并可继承本机已有的记录。</span>
          <span v-else>账号只存在这台机器上，密码经过加盐哈希，不存明文。</span>
        </template>
        <template v-else>
          登录状态保持 30 天。换了设备，重新登录同一个账号即可。
        </template>
      </p>
    </section>
  </div>
</template>
