<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useUserStore } from '../stores/user';
import {
  ApiError,
  getLlmSettings,
  saveLlmSettings,
  testLlm,
  type LlmSettings,
} from '../api/client';

const user = useUserStore();

const current = ref<LlmSettings | null>(null);
const loading = ref(true);
const saving = ref(false);
const testing = ref(false);

// Key 是全站共用的，改它会影响所有人，所以只有管理员能写。
// 其他人照样能看到状态（知道现在能不能正常解牌），但表单是禁用的。
const canEdit = computed(() => user.isAdmin);

// 表单里只有 key 是「不回填」的：服务端只给掩码，写回输入框等于让明文重新出现在页面上
const keyInput = ref('');
const baseUrl = ref('');
const model = ref('');
const showKey = ref(false);

const notice = ref<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);

// 「有没有 key」和「key 能不能用」是两回事。状态条只看前者会跟测试结果打架：
// 明明刚提示 Key 无效，上面还挂着绿色的「已连接」。
const probeFailed = ref(false);

const keyPlaceholder = computed(() => {
  const masked = current.value?.apiKeyMasked;
  return masked ? `已保存 ${masked}，留空则不修改` : 'sk-…';
});

const sourceLabel = computed(() => {
  switch (current.value?.keySource) {
    case 'settings':
      return '来自本页保存';
    case 'env':
      return '来自环境变量 LLM_API_KEY';
    default:
      return '未配置';
  }
});

const status = computed(() => {
  const c = current.value;
  if (!c) return { tone: 'idle' as const, title: '正在读取…', detail: '' };
  if (!c.configured) {
    return {
      tone: 'warn' as const,
      title: '尚未配置 API Key',
      detail: '抽牌、洗牌、历史记录都能用，但解读会返回模拟的占位文本。',
    };
  }
  if (probeFailed.value) {
    return {
      tone: 'warn' as const,
      title: 'Key 已保存，但测试没通过',
      detail: '服务端拒绝了这次请求，先按下面的提示改，再点一次测试。',
    };
  }
  if (c.mock) {
    return {
      tone: 'warn' as const,
      title: 'Key 已配置，但仍走模拟',
      detail: '环境变量 MOCK_LLM=1 开着，关掉并重启服务才会真实调用模型。',
    };
  }
  return {
    tone: 'ok' as const,
    title: `已连接 · ${c.model}`,
    detail: `${c.apiKeyMasked} · ${sourceLabel.value}`,
  };
});

const dotClass = computed(
  () =>
    ({
      ok: 'bg-moss-500',
      warn: 'bg-gold-500',
      idle: 'bg-paper-400',
    })[status.value.tone],
);

function apply(c: LlmSettings) {
  current.value = c;
  baseUrl.value = c.baseUrl;
  model.value = c.model;
}

function fail(err: unknown) {
  notice.value = {
    kind: 'error',
    text: err instanceof ApiError ? err.message : '出了点问题，请稍后再试',
  };
}

async function load() {
  loading.value = true;
  try {
    apply(await getLlmSettings());
    probeFailed.value = false;
  } catch (err) {
    fail(err);
  } finally {
    loading.value = false;
  }
}

onMounted(load);

/** 只提交改动过的字段——缺省代表「不改」，这样留空的输入框不会误删已保存的值 */
async function save(options: { silent?: boolean } = {}): Promise<boolean> {
  const c = current.value;
  if (!c || !canEdit.value) return false;

  const patch: { apiKey?: string; baseUrl?: string; model?: string } = {};
  if (keyInput.value.trim()) patch.apiKey = keyInput.value.trim();
  if (baseUrl.value.trim() !== c.baseUrl) patch.baseUrl = baseUrl.value.trim();
  if (model.value.trim() !== c.model) patch.model = model.value.trim();

  if (!Object.keys(patch).length) {
    if (!options.silent) notice.value = { kind: 'info', text: '没有需要保存的改动' };
    return true;
  }

  saving.value = true;
  try {
    apply(await saveLlmSettings(patch));
    keyInput.value = '';
    showKey.value = false;
    probeFailed.value = false;
    if (!options.silent) notice.value = { kind: 'ok', text: '已保存，下一次解读就会用新配置' };
    return true;
  } catch (err) {
    fail(err);
    return false;
  } finally {
    saving.value = false;
  }
}

/** 测试前先落盘：否则测的是旧配置，结果对不上刚才填的内容 */
async function test() {
  notice.value = null;
  if (!(await save({ silent: true }))) return;

  if (!current.value?.configured) {
    notice.value = { kind: 'error', text: '还没有 Key 可测，先在下面填一个' };
    return;
  }

  testing.value = true;
  try {
    const res = await testLlm();
    probeFailed.value = !res.ok;
    notice.value = res.ok
      ? {
          kind: 'ok',
          text: `连接正常 · ${res.model ?? ''} · 往返 ${res.latencyMs ?? 0} ms`,
        }
      : { kind: 'error', text: res.error ?? '连接失败' };
  } catch (err) {
    probeFailed.value = true;
    fail(err);
  } finally {
    testing.value = false;
  }
}

async function clearKey() {
  if (!canEdit.value) return;
  saving.value = true;
  notice.value = null;
  try {
    const res = await saveLlmSettings({ apiKey: null });
    apply(res);
    keyInput.value = '';
    probeFailed.value = false;
    notice.value = {
      kind: 'info',
      text:
        res.keySource === 'env'
          ? '已删除本页保存的 Key，现在回退到环境变量里的那个'
          : '已删除本页保存的 Key，解读将回到模拟模式',
    };
  } catch (err) {
    fail(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="settings-view page-shell relative z-10">
    <section class="w-full max-w-[40rem] mx-auto px-6 pt-4 pb-24">
      <p class="eyebrow text-center">Settings</p>

      <h1 class="mt-5 text-center font-serif-cn text-[25px] sm:text-[28px] tracking-[0.2em] text-ink-900">
        模型设置
      </h1>

      <div class="mt-3 flex items-center justify-center gap-3">
        <span class="orn-line right"></span>
        <span class="font-display italic text-[12.5px] tracking-[0.16em] text-ink-600">
          Model &amp; Key
        </span>
        <span class="orn-line"></span>
      </div>

      <!-- 状态 -->
      <div class="panel mt-8 px-5 py-4 sm:px-6">
        <div class="flex items-start gap-3">
          <span class="mt-[7px] w-[7px] h-[7px] rounded-full shrink-0" :class="dotClass" />
          <div class="min-w-0">
            <p class="font-serif-cn text-[13px] tracking-[0.08em] text-ink-900">
              {{ loading ? '正在读取配置…' : status.title }}
            </p>
            <p v-if="status.detail" class="mt-1 text-[11px] leading-relaxed text-ink-500">
              {{ status.detail }}
            </p>
          </div>
        </div>
      </div>

      <!-- 表单 -->
      <div class="panel mt-5 px-5 py-6 sm:px-8 sm:py-8">
        <p
          v-if="!canEdit"
          class="mb-6 px-3.5 py-3 text-[11.5px] leading-relaxed border-l-2"
          style="background: rgba(192, 160, 94, 0.09); border-color: #c0a05e; color: var(--ink-600)"
        >
          模型 Key 是全站共用的，只有管理员能修改。你看到的是当前状态，改动请联系管理员。
        </p>

        <div class="space-y-6">
          <!-- Key -->
          <div>
            <div class="flex items-baseline justify-between gap-3 mb-2.5">
              <label for="llm-key" class="label-cn">API KEY</label>
              <button
                v-if="canEdit"
                type="button"
                class="btn-text !text-[11px] !pb-0"
                @click="showKey = !showKey"
              >
                {{ showKey ? '隐藏' : '显示' }}
              </button>
            </div>
            <input
              id="llm-key"
              v-model="keyInput"
              :type="showKey ? 'text' : 'password'"
              :placeholder="keyPlaceholder"
              :disabled="!canEdit"
              autocomplete="off"
              spellcheck="false"
              class="field px-4 py-3 text-[13px] leading-none tracking-[0.02em] disabled:opacity-60 disabled:cursor-not-allowed"
              style="font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
            />
            <p class="mt-2 text-[11px] leading-relaxed text-ink-500">
              留空表示保持原样。保存后只显示尾号，不会回显完整内容。
            </p>
          </div>

          <!-- Base URL -->
          <div>
            <label for="llm-base" class="label-cn block mb-2.5">接口地址</label>
            <input
              id="llm-base"
              v-model="baseUrl"
              type="url"
              placeholder="https://api.deepseek.com"
              :disabled="!canEdit"
              autocomplete="off"
              spellcheck="false"
              class="field px-4 py-3 text-[13px] disabled:opacity-60 disabled:cursor-not-allowed"
              style="font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
            />
            <p class="mt-2 text-[11px] leading-relaxed text-ink-500">
              兼容 OpenAI 协议的服务都能填，换服务商时只改这一行和下面的模型名。
            </p>
          </div>

          <!-- Model -->
          <div>
            <label for="llm-model" class="label-cn block mb-2.5">模型</label>
            <input
              id="llm-model"
              v-model="model"
              type="text"
              placeholder="deepseek-chat"
              :disabled="!canEdit"
              autocomplete="off"
              spellcheck="false"
              class="field px-4 py-3 text-[13px] disabled:opacity-60 disabled:cursor-not-allowed"
              style="font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
            />
          </div>
        </div>

        <!-- 反馈 -->
        <p
          v-if="notice"
          class="mt-6 text-[11.5px] leading-relaxed"
          :style="{
            color:
              notice.kind === 'error'
                ? '#9C4231'
                : notice.kind === 'ok'
                  ? 'var(--moss-700)'
                  : 'var(--ink-500)',
          }"
        >
          {{ notice.text }}
        </p>

        <div class="mt-6 pt-5 border-t border-gold-500/25 flex flex-wrap items-center gap-3">
          <button class="btn-ink" :disabled="!canEdit || saving || testing" @click="save()">
            {{ saving ? '保存中…' : '保存' }}
          </button>
          <button class="btn-line" :disabled="!canEdit || saving || testing" @click="test">
            {{ testing ? '测试中…' : '测试连接' }}
          </button>
          <button
            v-if="canEdit && current?.keySource === 'settings'"
            class="btn-text ml-auto"
            :disabled="saving || testing"
            @click="clearKey"
          >
            删除已保存的 Key
          </button>
        </div>
      </div>

      <!-- 说明 -->
      <div class="mt-6 px-1 space-y-3 text-[11px] leading-[1.95] text-ink-600">
        <p>
          Key 存在服务端的
          <span class="text-ink-700" style="font-family: ui-monospace, Menlo, Consolas, monospace">data/tarot.db</span>
          里，只有这台机器上的服务会读它，不会上传到别处。
        </p>
        <p>
          还没有 Key 的话，去
          <a
            href="https://platform.deepseek.com/api_keys"
            target="_blank"
            rel="noreferrer"
            class="text-moss-700 border-b border-gold-500/50 hover:text-gold-800"
          >
            platform.deepseek.com
          </a>
          申请一个，创建后只显示一次。
        </p>
        <p>
          这项配置属于整台服务，不属于某个账号——同一个局域网里的人解牌时共用它，
          所以只交给管理员改。解读额度按账号分别计算。
        </p>
      </div>
    </section>
  </div>
</template>
