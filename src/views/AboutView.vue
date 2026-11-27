<script setup lang="ts"></script>

<template>
  <div class="about-view page-shell relative z-10">
    <section class="w-full max-w-[42rem] mx-auto px-6 py-4 text-center">
      <p class="eyebrow">About</p>

      <h1 class="mt-6 font-display italic text-[34px] sm:text-[42px] leading-[1.1] text-ink-900">
        Purrcana
      </h1>

      <div class="mt-3 flex items-center justify-center gap-3">
        <span class="orn-line right"></span>
        <span class="font-serif-cn text-[13px] tracking-[0.32em] text-ink-700">普尔卡纳</span>
        <span class="orn-line"></span>
      </div>

      <p class="mt-6 font-display italic text-[15px] leading-[1.9] text-ink-700">
        Every soul has a story.<br />
        Let the little cat guide you through yours.
      </p>

      <p class="mt-5 font-serif-cn text-[12.5px] leading-[2.1] text-ink-600">
        七十八张牌。二十二张大阿卡纳，五十六张小阿卡纳。<br />
        每张牌都住着一只性子和牌义相投的猫。<br />
        它不预测未来，只是把你已经知道、却还没说出口的部分，<br />
        一张一张摊在桌上。
      </p>

      <div class="panel mt-8 px-7 py-7 relative max-w-[30rem] mx-auto">
        <p class="font-display italic text-[13.5px] tracking-[0.06em] text-ink-800">
          Follow the cat, and discover what the cards have to say.
        </p>
        <p class="mt-2 font-serif-cn text-[11.5px] tracking-[0.18em] text-ink-500">
          跟着猫走，听听牌想说什么
        </p>

      </div>

      <p class="mt-7 text-[10.5px] leading-relaxed tracking-[0.14em] text-ink-500">
        仅供娱乐与文化体验参考，不构成任何专业建议
      </p>

      <router-link to="/tarot" class="btn-ink mt-7 inline-flex">
        开始你的旅程
        <span class="text-[9px] opacity-80">✦</span>
      </router-link>
    </section>
  </div>
</template>
