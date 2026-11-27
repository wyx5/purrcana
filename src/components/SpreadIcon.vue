<script setup lang="ts">
interface Props {
  kind: 'rose' | 'sun' | 'moon' | 'lily';
}

defineProps<Props>();
</script>

<template>
  <svg viewBox="0 0 120 130" fill="none" aria-hidden="true">
    <!-- 玫瑰：爱情与关系 -->
    <g v-if="kind === 'rose'">
      <path d="M60 126V62" stroke="#88976C" stroke-width="1.2" stroke-linecap="round" stroke-opacity="0.7" />
      <path
        d="M60 108c-12 0-19-8-21-17 12 0 19 8 21 17Z"
        fill="#A9B78E" fill-opacity="0.5" stroke="#88976C" stroke-width="0.6" stroke-opacity="0.5"
      />
      <path
        d="M60 96c12 0 19-8 21-17-12 0-19 8-21 17Z"
        fill="#A9B78E" fill-opacity="0.42" stroke="#88976C" stroke-width="0.6" stroke-opacity="0.45"
      />
      <g stroke="#B87F72" stroke-opacity="0.85">
        <circle cx="39" cy="50" r="12" fill="#E8BEB4" />
        <path d="M39 50a4.6 4.6 0 1 1 4.2 4.6" stroke-width="0.9" />
        <circle cx="78" cy="55" r="10" fill="#EFCEC4" />
        <path d="M78 55a4 4 0 1 1 3.6 3.8" stroke-width="0.8" />
        <circle cx="58" cy="36" r="15" fill="#F1D5CB" />
        <path d="M58 36a6 6 0 1 1 5.2 6" stroke-width="1" />
        <path d="M58 21a15 15 0 0 1 13 7" stroke-width="0.6" stroke-opacity="0.6" />
      </g>
      <circle cx="31" cy="36" r="2.6" fill="#DDB3A9" fill-opacity="0.7" />
      <circle cx="88" cy="42" r="2.1" fill="#DDB3A9" fill-opacity="0.6" />
    </g>

    <!-- 向日葵：事业与财富 -->
    <g v-else-if="kind === 'sun'">
      <path d="M60 126V72" stroke="#88976C" stroke-width="1.2" stroke-linecap="round" stroke-opacity="0.7" />
      <path
        d="M60 106c-12 0-19-8-21-17 12 0 19 8 21 17ZM60 96c12 0 19-8 21-17-12 0-19 8-21 17Z"
        fill="#A9B78E" fill-opacity="0.45" stroke="#88976C" stroke-width="0.6" stroke-opacity="0.45"
      />
      <g stroke="#BE9439" stroke-width="1.1" stroke-linecap="round" stroke-opacity="0.8">
        <path d="M79 54h8M76.5 63.5l6.9 4M69.5 70.5l4 6.9M60 73v8M50.5 70.5l-4 6.9M43.5 63.5l-6.9 4M41 54h-8M43.5 44.5l-6.9-4M50.5 37.5l-4-6.9M60 35v-8M69.5 37.5l4-6.9M76.5 44.5l6.9-4" />
      </g>
      <circle cx="60" cy="54" r="15" fill="#DFB85F" stroke="#BE9439" stroke-opacity="0.75" />
      <circle cx="60" cy="54" r="9" fill="#BE9439" fill-opacity="0.32" stroke="none" />
      <circle cx="56" cy="50" r="1.1" fill="#B08F3E" fill-opacity="0.5" />
      <circle cx="64" cy="57" r="1.1" fill="#B08F3E" fill-opacity="0.45" />
      <circle cx="63" cy="48" r="0.9" fill="#B08F3E" fill-opacity="0.4" />
    </g>

    <!-- 月亮与松林：未来与命运 -->
    <g v-else-if="kind === 'moon'">
      <path
        d="M34 124V58a26 26 0 0 1 52 0v66"
        stroke="#88976C" stroke-width="1" stroke-opacity="0.55"
      />
      <path
        d="M71 28a17 17 0 1 0 0 34 21 21 0 1 1 0-34Z"
        fill="#BBCED9" stroke="#8CA2AF" stroke-width="0.7" stroke-opacity="0.7"
      />
      <g fill="#C0A05E" fill-opacity="0.65">
        <path d="M43 44l1.5 3.9 3.9 1.5-3.9 1.5L43 54.8l-1.5-3.9L37.6 49.4l3.9-1.5z" />
        <path d="M86 66l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1z" />
        <circle cx="50" cy="30" r="1.3" />
        <circle cx="80" cy="80" r="1.1" />
      </g>
      <g fill="#A9B78E" fill-opacity="0.38" stroke="#88976C" stroke-width="0.6" stroke-opacity="0.55">
        <path d="M46 120 H36 L46 96 l10 24Z" />
        <path d="M62 121 H52 L62 92 l10 29Z" />
        <path d="M78 120 H68 L78 99 l10 21Z" />
      </g>
      <path d="M34 124h52" stroke="#88976C" stroke-width="0.8" stroke-opacity="0.45" />
    </g>

    <!-- 百合：自我探索 -->
    <g v-else>
      <path d="M60 126V62" stroke="#88976C" stroke-width="1.2" stroke-linecap="round" stroke-opacity="0.7" />
      <path
        d="M60 112c-13 0-21-9-23-19 13 0 21 9 23 19ZM60 100c13 0 21-9 23-19-13 0-21 9-23 19Z"
        fill="#A9B78E" fill-opacity="0.45" stroke="#88976C" stroke-width="0.6" stroke-opacity="0.45"
      />
      <g fill="#F7EAC6" stroke="#BC9A52" stroke-width="0.95" stroke-opacity="0.9">
        <path d="M60 78c-9 0-16-7-16-16 0-6 3-11 8-13 2 5 4 7 8 7s6-2 8-7c5 2 8 7 8 13 0 9-7 16-16 16Z" />
        <path d="M38 60c-6 1-11-3-12-9 5-1 10 2 12 9Z" />
        <path d="M82 62c6 1 11-3 12-9-5-1-10 2-12 9Z" />
      </g>
      <g stroke="#B08F45" stroke-width="0.7" stroke-opacity="0.8">
        <path d="M60 56v18M54 60l6 8M66 60l-6 8" />
      </g>
      <circle cx="60" cy="40" r="1.4" fill="#C0A05E" fill-opacity="0.6" />
    </g>
  </svg>
</template>
