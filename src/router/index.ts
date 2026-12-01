import { createRouter, createWebHistory } from 'vue-router';
import { useUserStore } from '../stores/user';

/**
 * 路由守卫。
 *
 * 公开页面只有三个：登录页、封面、关于。其余都要登录——
 * 数据本身已经按 user_id 隔离，但如果页面能进、接口再返回 401，
 * 用户看到的就是一片空白和报错，不如提前挡在门外。
 */
const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('../views/LoginView.vue'),
      meta: { public: true },
    },
    {
      path: '/',
      name: 'home',
      component: () => import('../views/HomeView.vue'),
      meta: { public: true },
    },
    {
      path: '/tarot',
      name: 'tarot',
      component: () => import('../views/SpreadsView.vue'),
    },
    {
      path: '/about',
      name: 'about',
      component: () => import('../views/AboutView.vue'),
      meta: { public: true },
    },
    {
      path: '/divination/:spreadId',
      name: 'divination',
      component: () => import('../views/DivinationView.vue'),
      props: true,
    },
    {
      path: '/interpretation',
      name: 'interpretation',
      component: () => import('../views/InterpretationView.vue'),
    },
    {
      path: '/history',
      name: 'history',
      component: () => import('../views/HistoryView.vue'),
    },
    {
      path: '/profile',
      name: 'profile',
      component: () => import('../views/ProfileView.vue'),
    },
    {
      path: '/settings',
      name: 'settings',
      component: () => import('../views/SettingsView.vue'),
    },
  ],
  scrollBehavior() {
    return { top: 0 };
  },
});

router.beforeEach(async (to) => {
  const user = useUserStore();
  await user.ensureSession();

  if (to.meta.public) {
    // 已登录还去看登录页，直接送进塔罗页
    if (to.name === 'login' && user.isLoggedIn) return { name: 'tarot' };
    return true;
  }

  if (!user.isLoggedIn) {
    return {
      name: 'login',
      query: to.fullPath === '/' ? {} : { next: to.fullPath },
    };
  }

  return true;
});

export default router;
