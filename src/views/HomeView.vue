<template>
  <div class="home-view relative z-10">
    <!-- ============ 首屏：整幅原图，一屏到底 ============ -->
    <section class="hero-screen">
      <div class="hero-cover">
        <img
          src="/art/cover.jpg"
          alt="普尔卡纳：月牙与藤蔓环绕的水彩画面，一只披着苔绿斗篷的暹罗猫坐在苔痕斑驳的石台上，身后是藤蔓缠绕的残拱、石阶与雾中的城堡，右上角挂着铜灯，台面上立着金星魔法书与水晶球，四周是粉白玫瑰与雏菊"
          class="hero-cover-img"
          draggable="false"
        />

        <!-- 图里的字是画上去的，点不到：按位置叠一层透明热点，让它们真的能点 -->
        <div class="hero-hotspots">
          <router-link
            to="/"
            class="hotspot"
            style="--l: 2.2%; --t: 3.6%; --w: 15.4%; --h: 7%"
            aria-label="普尔卡纳 · 回到首页"
          />
          <router-link
            to="/"
            class="hotspot"
            style="--l: 20.8%; --t: 5.2%; --w: 5.4%; --h: 5.2%"
            aria-label="Home 首页"
          />
          <router-link
            to="/tarot"
            class="hotspot"
            style="--l: 27.1%; --t: 5.2%; --w: 4.4%; --h: 5.2%"
            aria-label="Tarot 塔罗"
          />
          <router-link
            to="/history"
            class="hotspot"
            style="--l: 32.4%; --t: 5.2%; --w: 8.6%; --h: 5.2%"
            aria-label="Collection 过往解读"
          />
          <router-link
            to="/about"
            class="hotspot"
            style="--l: 42.2%; --t: 5.2%; --w: 4.4%; --h: 5.2%"
            aria-label="About 关于本站"
          />
          <router-link
            to="/tarot"
            class="hotspot"
            style="--l: 16.3%; --t: 67.2%; --w: 22.7%; --h: 8.4%"
            aria-label="Begin Your Journey · 开始你的旅程"
          />
        </div>
      </div>
    </section>

    <!-- 手机：图按宽度放，图里的入口点不中，图下面补一行真入口 -->
    <div class="hero-mobile-bar">
      <router-link to="/tarot" class="btn-ink text-[12px] px-6 py-2.5">
        Begin Your Journey
        <span class="text-[9px] opacity-80">✦</span>
      </router-link>
      <nav class="flex items-center gap-2.5 text-[11.5px] tracking-[0.14em] text-ink-600">
        <router-link to="/" class="nav-link">首页</router-link>
        <span class="orn-star opacity-60">✦</span>
        <router-link to="/tarot" class="nav-link">塔罗</router-link>
        <span class="orn-star opacity-60">✦</span>
        <router-link to="/history" class="nav-link">过往</router-link>
        <span class="orn-star opacity-60">✦</span>
        <router-link to="/about" class="nav-link">关于</router-link>
      </nav>

      <!-- 竖屏上封面只有两百来高，下面空出一大片。
           补一行题记，让这块空白是"留白"而不是"没画完" -->
      <p class="mt-4 font-serif-cn text-[11px] tracking-[0.28em] text-ink-400">
        七 十 八 张 牌 · 每 张 都 住 着 一 只 猫
      </p>
    </div>
  </div>
</template>
