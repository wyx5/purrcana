import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { ApiUser } from '../types';
import {
  getMe,
  getUserId,
  listProfiles,
  saveProfiles,
  setUserId,
  updateMe,
  type LocalProfile,
} from '../api/client';

export const useUserStore = defineStore('user', () => {
  const currentId = ref(getUserId());
  const profile = ref<ApiUser | null>(null);
  const profiles = ref<LocalProfile[]>(listProfiles());
  const loading = ref(false);
  const error = ref('');

  const displayName = computed(() => {
    return profile.value?.preferredName || profiles.value.find((p) => p.id === currentId.value)?.name || '我';
  });

  async function load() {
    loading.value = true;
    error.value = '';
    try {
      const { user } = await getMe();
      profile.value = user;
    } catch (e) {
      error.value = e instanceof Error ? e.message : '读取用户失败';
      profile.value = null;
    } finally {
      loading.value = false;
    }
  }

  /** 切换档案：只换本地记录的 id，服务端数据本来就按 user_id 隔离 */
  async function switchTo(id: string) {
    if (!id || id === currentId.value) return;
    setUserId(id);
    currentId.value = id;
    if (!profiles.value.some((p) => p.id === id)) {
      profiles.value = [...profiles.value, { id, name: id }];
      saveProfiles(profiles.value);
    }
    await load();
  }

  /** 新建档案：id 由前端生成，服务端首次访问会自动建用户 */
  async function createProfile(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const id = `u_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    profiles.value = [...profiles.value, { id, name: trimmed }];
    saveProfiles(profiles.value);
    setUserId(id);
    currentId.value = id;
    await load();
    // 新档案的画像里存下称呼，之后解读可以用
    try {
      await updateMe({ preferredName: trimmed.slice(0, 20) });
      await load();
    } catch {
      /* 称呼写失败不影响使用 */
    }
  }

  async function updateProfile(patch: Record<string, unknown>) {
    try {
      const { user } = await updateMe(patch);
      profile.value = user;
    } catch (e) {
      error.value = e instanceof Error ? e.message : '保存失败';
    }
  }

  return {
    currentId,
    profile,
    profiles,
    loading,
    error,
    displayName,
    load,
    switchTo,
    createProfile,
    updateProfile,
  };
});
