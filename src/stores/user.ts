import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { ApiUser } from '../types';
import {
  getAuthState,
  getMe,
  login as apiLogin,
  logout as apiLogout,
  register as apiRegister,
  updateMe,
} from '../api/client';

/**
 * 账号状态。
 *
 * 和上一版最大的区别：这里不再有「本地档案列表」。
 * 以前可以在同一个浏览器里切换多个 profile，但那只是换个 id 发给服务端，
 * 谁都能填别人的 id。现在身份来自会话 cookie，一个浏览器同时只有一个登录态，
 * 换账号就是登出再登录——这才叫隔离。
 */
export const useUserStore = defineStore('user', () => {
  const profile = ref<ApiUser | null>(null);
  const ready = ref(false);
  const hasUsers = ref(true);
  const loading = ref(false);
  const error = ref('');

  const isLoggedIn = computed(() => profile.value !== null);
  const isAdmin = computed(() => profile.value?.isAdmin === true);
  const displayName = computed(
    () => profile.value?.preferredName || profile.value?.username || '我',
  );
  const username = computed(() => profile.value?.username ?? '');

  let pending: Promise<void> | null = null;

  /**
   * 确认登录状态。路由守卫和页面都会调，但真正只发一次请求。
   * 失败（比如后端没起）当作未登录处理，让用户去登录页，而不是白屏。
   */
  function ensureSession(): Promise<void> {
    if (ready.value) return Promise.resolve();
    if (pending) return pending;

    pending = (async () => {
      try {
        const state = await getAuthState();
        profile.value = state.user;
        hasUsers.value = state.hasUsers;
      } catch {
        profile.value = null;
      } finally {
        ready.value = true;
        pending = null;
      }
    })();

    return pending;
  }

  async function login(name: string, password: string) {
    loading.value = true;
    error.value = '';
    try {
      const { user } = await apiLogin({ username: name.trim(), password });
      profile.value = user;
      ready.value = true;
      hasUsers.value = true;
      return true;
    } catch (e) {
      error.value = e instanceof Error ? e.message : '登录失败';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function register(name: string, password: string) {
    loading.value = true;
    error.value = '';
    try {
      const res = await apiRegister({ username: name.trim(), password });
      profile.value = res.user;
      ready.value = true;
      hasUsers.value = true;
      return res;
    } catch (e) {
      error.value = e instanceof Error ? e.message : '注册失败';
      return null;
    } finally {
      loading.value = false;
    }
  }

  async function logout() {
    try {
      await apiLogout();
    } catch {
      /* 服务端没响应也要清掉本地状态，否则界面停在「已登录」但什么都做不了 */
    }
    profile.value = null;
    ready.value = true;
  }

  /** 重新拉一次画像（改完称呼、生日之后用） */
  async function load() {
    try {
      const { user } = await getMe();
      profile.value = user;
    } catch {
      /* 401 时保持现状，由守卫去处理跳转 */
    }
  }

  async function updateProfile(patch: Record<string, unknown>): Promise<boolean> {
    try {
      const { user } = await updateMe(patch);
      profile.value = user;
      return true;
    } catch (e) {
      error.value = e instanceof Error ? e.message : '保存失败';
      return false;
    }
  }

  return {
    profile,
    ready,
    hasUsers,
    loading,
    error,
    isLoggedIn,
    isAdmin,
    displayName,
    username,
    ensureSession,
    login,
    register,
    logout,
    load,
    updateProfile,
  };
});
