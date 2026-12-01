<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useUserStore } from '../stores/user';
import { zodiacOf } from '../utils/zodiac';

/**
 * 画像页。
 *
 * 和「设置」分开是有意的：设置里那个 Key 是全站共用的、只有管理员能改；
 * 画像只属于你自己，谁登录谁改。混在一页会让权限边界变模糊。
 *
 * 这些字段不会参与抽牌（牌是随机的），只影响解读时模型怎么称呼你、
 * 用什么语气、从哪个角度切入。
 */
const user = useUserStore();

const preferredName = ref('');
const birthDate = ref('');
const tone = ref('gentle');
const focusAreas = ref<string[]>([]);
const background = ref('');

const saving = ref(false);
const savedAt = ref(0);
const notice = ref<{ kind: 'ok' | 'error'; text: string } | null>(null);

const TONES = [
  { key: 'gentle', label: '温柔但诚实', desc: '可以缓和，但结论不软化' },
  { key: 'direct', label: '直接', desc: '先给判断，再给理由' },
  { key: 'mystical', label: '意象化', desc: '多用比喻和画面' },
];

const FOCUS = [
  { key: 'relationship', label: '感情' },
  { key: 'career', label: '工作' },
  { key: 'finance', label: '钱与现实' },
  { key: 'health', label: '身心' },
  { key: 'growth', label: '成长' },
];

const zodiac = computed(() => zodiacOf(birthDate.value));
const bioLeft = computed(() => 500 - background.value.length);

/** 模型实际会拿到的信息，用标签形式给人看一遍，省得猜 */
const preview = computed(() => {
  const parts: string[] = [];
  if (preferredName.value.trim()) parts.push(`称呼 ${preferredName.value.trim()}`);
  if (zodiac.value) parts.push(zodiac.value);
  if (focusAreas.value.length) {
    parts.push(
      '在意 ' + FOCUS.filter((f) => focusAreas.value.includes(f.key)).map((f) => f.label).join('、'),
    );
  }
  parts.push('语气 ' + (TONES.find((t) => t.key === tone.value)?.label ?? '温柔但诚实'));
  return parts;
});

const dirty = computed(() => {
  const p = user.profile;
  if (!p) return false;
  return (
    (p.preferredName ?? '') !== preferredName.value.trim() ||
    (p.birthDate ?? '') !== birthDate.value ||
    p.tone !== tone.value ||
    [...p.focusAreas].sort().join(',') !== [...focusAreas.value].sort().join(',') ||
    (p.background ?? '') !== background.value.trim()
  );
});

function fill() {
  const p = user.profile;
  if (!p) return;
  preferredName.value = p.preferredName ?? '';
  birthDate.value = p.birthDate ?? '';
  tone.value = p.tone ?? 'gentle';
  focusAreas.value = [...p.focusAreas];
  background.value = p.background ?? '';
}

function toggleFocus(key: string) {
  focusAreas.value = focusAreas.value.includes(key)
    ? focusAreas.value.filter((k) => k !== key)
    : [...focusAreas.value, key];
}

async function save() {
  saving.value = true;
  notice.value = null;
  const ok = await user.updateProfile({
    preferredName: preferredName.value.trim() || null,
    birthDate: birthDate.value || null,
    tone: tone.value,
    focusAreas: focusAreas.value,
    background: background.value.trim() || null,
  });
  saving.value = false;
  if (ok) {
    savedAt.value = Date.now();
    notice.value = { kind: 'ok', text: '已保存，下次解读就会用上' };
    fill();
  } else {
    notice.value = { kind: 'error', text: user.error || '保存失败' };
  }
}

onMounted(async () => {
  await user.ensureSession();
  fill();
});
</script>

<template>
  <div class="profile-view page-shell relative z-10">
    <section class="w-full max-w-[40rem] mx-auto px-6 pt-4 pb-24">
      <p class="eyebrow text-center">Profile</p>

      <h1 class="mt-5 text-center font-serif-cn text-[25px] sm:text-[28px] tracking-[0.2em] text-ink-900">
        关于你
      </h1>

      <div class="mt-3 flex items-center justify-center gap-3">
        <span class="orn-line right"></span>
        <span class="font-display italic text-[12.5px] tracking-[0.16em] text-ink-600">
          Who you are
        </span>
        <span class="orn-line"></span>
      </div>

      <!-- 为什么值得填 -->
      <div class="panel mt-8 px-5 py-4 sm:px-6">
        <p class="text-[11.5px] leading-[1.95] text-ink-600">
          牌是随机抽的，这些信息不参与抽牌。它们会被写成一小段话，
          放在每次解读的最前面——决定模型怎么称呼你、用什么语气、
          从哪个角度切入。没填的字段一个字都不会写进去。
        </p>
        <div class="mt-3 pt-3 border-t border-gold-500/20 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span class="label-cn !mb-0 !pb-0">模型会看到</span>
          <span
            v-for="(p, i) in preview"
            :key="p"
            class="text-[10.5px] text-ink-500"
          >
            <span v-if="i > 0" class="text-ink-300 mr-1.5">·</span>{{ p }}
          </span>
        </div>
      </div>

      <!-- 表单 -->
      <div class="panel mt-5 px-5 py-6 sm:px-8 sm:py-8">
        <div class="space-y-7">
          <!-- 称呼 -->
          <div>
            <label for="p-name" class="label-cn">称呼</label>
            <input
              id="p-name"
              v-model="preferredName"
              maxlength="20"
              placeholder="希望被怎么称呼，比如「小满」"
              autocomplete="nickname"
              class="field px-4 py-3 text-[13px]"
            />
            <p class="mt-2 text-[10.5px] leading-relaxed text-ink-400">
              解读里会直接用这个名字，不用「您」。
            </p>
          </div>

          <!-- 生日 -->
          <div>
            <div class="flex items-baseline justify-between">
              <label for="p-birth" class="label-cn">生日</label>
              <span v-if="zodiac" class="text-[10.5px] tracking-[0.08em] text-gold-700">
                {{ zodiac }}
              </span>
              <span v-else class="text-[10.5px] text-ink-300">可不填</span>
            </div>
            <input
              id="p-birth"
              v-model="birthDate"
              type="date"
              max="2099-12-31"
              class="field px-4 py-3 text-[13px]"
              style="font-family: inherit"
            />
            <p class="mt-2 text-[10.5px] leading-relaxed text-ink-400">
              只用来推星座，不会拿去做别的。不填也不影响任何功能。
            </p>
          </div>

          <!-- 语气 -->
          <div>
            <label class="label-cn">表达偏好</label>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                v-for="t in TONES"
                :key="t.key"
                type="button"
                class="text-left px-3.5 py-3 rounded-[4px] border transition-colors"
                :class="
                  tone === t.key
                    ? 'border-gold-500 bg-gold-500/10'
                    : 'border-paper-400 hover:border-gold-500/50'
                "
                @click="tone = t.key"
              >
                <span class="block font-serif-cn text-[12.5px] text-ink-900">{{ t.label }}</span>
                <span class="mt-1 block text-[10.5px] leading-snug text-ink-400">{{ t.desc }}</span>
              </button>
            </div>
          </div>

          <!-- 关注方向 -->
          <div>
            <div class="flex items-baseline justify-between">
              <label class="label-cn">平时更在意</label>
              <span class="text-[10.5px] text-ink-300">可多选</span>
            </div>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="f in FOCUS"
                :key="f.key"
                type="button"
                class="px-3.5 py-1.5 rounded-full border text-[11.5px] transition-colors"
                :class="
                  focusAreas.includes(f.key)
                    ? 'border-moss-500 bg-moss-500/12 text-moss-800'
                    : 'border-paper-400 text-ink-500 hover:border-moss-500/45'
                "
                @click="toggleFocus(f.key)"
              >
                {{ f.label }}
              </button>
            </div>
            <p class="mt-2.5 text-[10.5px] leading-relaxed text-ink-400">
              选了的会被写进「平时更在意」，用来判断哪件事对你更要紧。
            </p>
          </div>

          <!-- 长期背景 -->
          <div>
            <div class="flex items-baseline justify-between">
              <label for="p-bio" class="label-cn">长期背景</label>
              <span class="text-[10.5px] text-ink-300">{{ bioLeft }} 字</span>
            </div>
            <textarea
              id="p-bio"
              v-model="background"
              rows="3"
              maxlength="500"
              placeholder="做什么工作、在哪个城市、家庭或感情处在什么状态。写稳定的事实，不是这次的困扰。"
              class="field px-4 py-3 text-[12.5px] leading-[1.9] resize-none"
            />
            <p class="mt-2 text-[10.5px] leading-relaxed text-ink-400">
              这段会被标注成「参照」，模型不会主动提起它，也不会把它当成你这次问题的前提。
            </p>
          </div>
        </div>

        <!-- 操作 -->
        <div class="mt-7 pt-5 border-t border-gold-500/25 flex flex-wrap items-center gap-3">
          <button class="btn-ink" :disabled="saving || !dirty" @click="save">
            {{ saving ? '保存中…' : '保存' }}
          </button>
          <span
            v-if="notice"
            class="text-[11px]"
            :class="notice.kind === 'ok' ? 'text-moss-700' : 'text-rust-600'"
          >
            {{ notice.text }}
          </span>
          <span v-else-if="dirty" class="text-[11px] text-ink-400">有未保存的修改</span>
          <span v-else-if="savedAt" class="text-[11px] text-ink-300">与已保存的一致</span>
        </div>
      </div>

      <p class="mt-6 px-1 text-[10.5px] leading-[1.95] text-ink-400">
        画像只属于这个账号。同一条记录、同一份画像，别的登录用户看不到。
        想清空就删掉内容再保存——空字段不会占用 prompt。
      </p>
    </section>
  </div>
</template>
