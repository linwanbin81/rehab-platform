<script setup lang="ts">
const emit = defineEmits<{ enter: [] }>()
</script>

<template>
  <main class="landscape-intro" aria-labelledby="intro-heading">
    <img class="intro-photo" src="/rehab-snow-lake.webp" alt="" width="1672" height="941" fetchpriority="high">
    <header class="intro-title">
      <h1 id="intro-heading">舒展</h1>
      <p lang="en">
        The past is all an illusion. Memory is a road with no return.
        <span>Only solitude lasts forever.</span>
      </p>
    </header>
    <button id="intro-start" class="intro-start" type="button" @click="emit('enter')">
      <span class="intro-orbit" aria-hidden="true"><span></span></span>
      <span class="intro-start-label">Start <small>进入登录</small></span>
    </button>
  </main>
</template>

<style scoped>
@font-face {
  font-family: 'Long Cang Intro';
  src: url('/fonts/long-cang-intro.woff2') format('woff2');
  font-weight: 400;
  font-display: swap;
}
@font-face {
  font-family: 'Pinyon Script Intro';
  src: url('/fonts/pinyon-script-intro.woff2') format('woff2');
  font-weight: 400;
  font-display: swap;
}
.landscape-intro {
  position: relative;
  display: grid;
  isolation: isolate;
  justify-items: center;
  align-content: space-between;
  min-height: 100vh;
  min-height: 100dvh;
  overflow: hidden;
  padding: clamp(28px, 6vh, 72px) 20px calc(clamp(24px, 7vh, 76px) + env(safe-area-inset-bottom));
  color: #fffdf6;
  background: #263d46;
}
.intro-photo, .landscape-intro::after {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.intro-photo {
  z-index: -2;
  object-fit: cover;
  object-position: 50% 50%;
  animation: landscape-reveal 1.15s ease-out both;
}
.landscape-intro::after {
  content: '';
  z-index: -1;
  background: linear-gradient(180deg, #132c38a6, #132c382a 27%, transparent 44% 74%, #182d3680);
}
.intro-title {
  min-width: 0;
  text-align: center;
  text-shadow: 0 2px 12px #102731b3;
}
.intro-title h1 {
  font: 400 clamp(5.25rem, 10vw, 9rem)/1 'Long Cang Intro', 'STXingkai', var(--serif);
  letter-spacing: .055em;
  padding-inline-start: .055em;
}
.intro-title p {
  margin: 7px 0 0;
  max-inline-size: 54rem;
  color: #f8efe0;
  font: 400 clamp(1.375rem, 2.6vw, 2.375rem)/1.28 'Pinyon Script Intro', 'Palatino Linotype', cursive;
  text-shadow: 0 1px 3px #102731e0, 0 2px 12px #102731b3;
  text-wrap: balance;
}
.intro-title p span { display: block; }
.intro-start {
  position: relative;
  isolation: isolate;
  display: inline-flex;
  align-items: center;
  gap: 11px;
  overflow: hidden;
  color: var(--green);
  background: rgba(246, 249, 245, .87);
  border: 1px solid rgba(255, 255, 255, .78);
  border-radius: 999px;
  backdrop-filter: blur(12px);
  box-shadow: inset 0 1px 0 #fff9, 0 9px 28px #102b3d42;
  padding: 7px 23px 7px 8px;
  min-height: 52px;
  transition: background-color .18s ease, box-shadow .18s ease;
}
.intro-start::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(115deg, transparent 34%, #fff9 48%, transparent 62%);
  transform: translateX(-100%);
}
.intro-start:hover, .intro-start:focus-visible { background: rgba(252, 253, 249, .94); }
.intro-start:hover::before, .intro-start:focus-visible::before { transform: translateX(100%); transition: transform .58s cubic-bezier(.2, .65, .3, 1); }
.intro-start:active { box-shadow: inset 0 2px 5px #173d3433; }
.intro-start:focus-visible { outline-color: #fffdf6; outline-offset: 5px; }
.intro-start-label { display: flex; align-items: center; gap: 9px; font-weight: 650; }
.intro-start small { border-left: 1px solid var(--control-line); padding-left: 9px; font-size: .8125rem; }
.intro-orbit {
  position: relative;
  display: grid;
  place-items: center;
  flex: 0 0 34px;
  height: 34px;
  border: 1px solid #173d3470;
  border-radius: 50%;
}
.intro-orbit span {
  width: 17px;
  height: 17px;
  background: var(--green);
  clip-path: polygon(50% 0, 61% 38%, 100% 50%, 61% 61%, 50% 100%, 39% 61%, 0 50%, 39% 38%);
}
.intro-orbit::after {
  content: '';
  position: absolute;
  inset: -1px;
  border-radius: inherit;
  background: radial-gradient(circle at 50% 2px, var(--green) 2px, transparent 2.5px);
  animation: orbit-settle 1.1s ease-out both;
}
@keyframes landscape-reveal {
  from { opacity: .12; transform: scale(1.025); }
  to { opacity: 1; transform: scale(1); }
}
@keyframes orbit-settle { from { transform: rotate(-360deg); } to { transform: rotate(0); } }
@media (max-width: 540px) {
  .landscape-intro { padding-top: clamp(48px, 10vh, 94px); }
  .intro-photo { object-position: 51% 50%; }
}
@media (prefers-reduced-motion: reduce) {
  .intro-photo, .intro-orbit::after { animation: none; }
  .intro-start::before { display: none; }
}
</style>
