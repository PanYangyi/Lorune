<script lang="ts">
  interface Props {
    size?: number;
    class?: string;
  }

  let { size = 32, class: className = '' }: Props = $props();
</script>

<!--
  lorune · 月点 L.  —  the single master mark lives in design/lorune-mark.svg.
  The white paper tile and ink are deliberately fixed in both themes so the
  identity reads as one consistent printed stamp.
-->
<svg
  class={`brand-mark ${className}`.trim()}
  width={size}
  height={size}
  viewBox="0 0 128 128"
  fill="none"
  aria-hidden="true"
  focusable="false"
>
  <rect x="2" y="2" width="124" height="124" rx="24" fill="#ffffff" stroke="#0a0a0a" stroke-width="4" />
  <path
    d="M81.44 76.12 80.16 97H20.17V93.42Q21.77 93.28 23.93 92.98Q26.09 92.69 26.78 92.41Q28.43 91.77 29.07 90.62Q29.71 89.47 29.71 87.68V41.74Q29.71 40.09 29.21 39.01Q28.7 37.93 26.78 37.06Q25.35 36.41 23.36 36.02Q21.36 35.63 20.17 35.45V31.87H55.92V35.45Q54.45 35.59 52.46 35.84Q50.46 36.09 48.99 36.55Q47.2 37.15 46.6 38.41Q46.01 39.67 46.01 41.28V84.1Q46.01 87.13 46.42 88.88Q46.83 90.62 48.03 91.45Q49.22 92.32 51.35 92.57Q53.49 92.82 57.25 92.82Q60.92 92.82 64.39 92.39Q67.86 91.95 69.37 90.48Q71.71 88.14 74.17 83.9Q76.62 79.65 78.09 76.12Z"
    fill="#0a0a0a"
  />
  <circle cx="99.5" cy="86.5" r="9" fill="#0a0a0a" />
</svg>

<style>
  .brand-mark {
    display: block;
    flex: none;
  }
</style>
