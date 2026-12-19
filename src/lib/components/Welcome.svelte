<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from '../state/app.svelte';
  import { chooseAndOpenFolder, pathBaseName } from '../actions';
  import { readLastWorkspace } from '../preferences';
  import Icon from './Icon.svelte';

  let recent = $state<string | null>(null);
  let startingUp = $state(false);

  onMount(() => {
    recent = readLastWorkspace();
  });

  async function openRecent(): Promise<void> {
    if (startingUp || !recent) return;
    startingUp = true;
    try {
      await app.openLastWorkspace();
    } finally {
      startingUp = false;
    }
  }

  const fmt = new Intl.NumberFormat('zh-CN');
</script>

<div class="welcome">
  <div class="paper-grain" aria-hidden="true"></div>

  {#if !app.workspace}
    <div class="welcome-inner hero-layout">
      <section class="hero-copy">
        <div class="hero-kicker">
          <span class="kicker-line"></span>
          <span>LOCAL-FIRST WRITING</span>
        </div>
        <h1>
          文字，留在<br />
          <span class="ink-accent">自己的文件夹</span>里。
        </h1>
        <p class="hero-lead">
          简墨是一间安静、轻巧的本地写作室。直接打开你电脑里的文件夹，读写
          Markdown、JSON 和纯文本——没有账号，没有云端，没有多余的打扰。
        </p>

        <div class="hero-actions">
          <button
            class="btn btn-primary btn-lg"
            type="button"
            disabled={app.loadingWorkspace}
            onclick={() => void chooseAndOpenFolder()}
          >
            {#if app.loadingWorkspace}
              <span class="button-spinner" aria-hidden="true"></span> 正在打开…
            {:else}
              <Icon name="folder-open" size={18} /> 选择本地文件夹
            {/if}
          </button>
          {#if recent}
            <button class="recent-link" type="button" disabled={startingUp} onclick={() => void openRecent()}>
              <Icon name="clock" size={14} />
              <span>
                继续上次
                <small>{pathBaseName(recent)}</small>
              </span>
            </button>
          {/if}
        </div>

        <div class="hero-facts" aria-label="产品特点">
          <span><Icon name="shield" size={14} /> 文件只在本机</span>
          <span><Icon name="file-text" size={14} /> MD · JSON · TXT</span>
          <span><Icon name="sparkles" size={14} /> 可选 AI 助手</span>
        </div>
      </section>

      <section class="hero-art" aria-hidden="true">
        <div class="leaf leaf-one"></div>
        <div class="leaf leaf-two"></div>
        <div class="leaf leaf-three"></div>
        <div class="page-shadow"></div>
        <div class="page-sheet">
          <div class="page-topline">
            <span>今日手记</span>
            <span>07</span>
          </div>
          <div class="page-title-mark">#</div>
          <div class="page-title">把日子过成<br />纸上的风</div>
          <div class="page-rule"></div>
          <div class="page-lines">
            <i></i><i></i><i></i><i class="short"></i>
            <i></i><i></i><i class="medium"></i>
          </div>
          <div class="page-quote">
            <span>“</span>
            <p>写下来，<br />时间就有了形状。</p>
          </div>
          <div class="page-footer"><span>简墨</span><span>—</span></div>
        </div>
        <div class="floating-tag tag-one"><Icon name="file-text" size={14} /> 本地写入</div>
        <div class="floating-tag tag-two"><Icon name="leaf" size={14} /> 轻量 · 专注</div>
      </section>
    </div>
  {:else}
    <div class="welcome-inner workspace-home">
      <header class="home-head">
        <span class="eyebrow">工作区已就绪</span>
        <h1>从「{app.workspace.name}」开始的下一页</h1>
        <p>
          文件夹里有 {fmt.format(app.workspace.fileCount)} 个文件、{fmt.format(app.workspace.dirCount)} 个文件夹。
          从左侧选择一份文档，或在这里新建文件。
        </p>
      </header>

      <div class="create-grid">
        <button class="create-card markdown" type="button" onclick={() => app.openNewFileModal('markdown')}>
          <span class="create-icon"><Icon name="file-text" size={22} /></span>
          <span class="create-copy">
            <strong>新建 Markdown</strong>
            <small>写作、随笔与长篇笔记</small>
          </span>
          <span class="create-ext">.md</span>
          <span class="create-arrow"><Icon name="arrow-up" size={15} /></span>
        </button>
        <button class="create-card json" type="button" onclick={() => app.openNewFileModal('json')}>
          <span class="create-icon"><Icon name="braces" size={22} /></span>
          <span class="create-copy">
            <strong>新建 JSON</strong>
            <small>结构清晰，可一键整理</small>
          </span>
          <span class="create-ext">.json</span>
          <span class="create-arrow"><Icon name="arrow-up" size={15} /></span>
        </button>
        <button class="create-card text" type="button" onclick={() => app.openNewFileModal('text')}>
          <span class="create-icon"><Icon name="file" size={22} /></span>
          <span class="create-copy">
            <strong>新建纯文本</strong>
            <small>随手记下，不带格式</small>
          </span>
          <span class="create-ext">.txt</span>
          <span class="create-arrow"><Icon name="arrow-up" size={15} /></span>
        </button>
      </div>

      <div class="home-lower">
        <div class="home-tip">
          <span class="tip-number">01</span>
          <div>
            <strong>从左侧打开文件</strong>
            <p>单击文件名，就在新的标签页中开始。改动会自动保存回原文件。</p>
          </div>
        </div>
        <div class="home-tip">
          <span class="tip-number">02</span>
          <div>
            <strong>在写作与阅读之间切换</strong>
            <p>Markdown 文档随时可以切到干净的阅读视图，也可以只留下文字。</p>
          </div>
        </div>
        <div class="home-tip">
          <span class="tip-number">03</span>
          <div>
            <strong>让 AI 只做建议</strong>
            <p>选中文字或附上整篇文档提问；改稿建议会在你点“应用修改”前保持待定。</p>
          </div>
        </div>
      </div>

      <footer class="home-footer">
        <span><Icon name="folder-open" size={13} /> {app.workspace.root}</span>
        <button class="text-action" type="button" onclick={() => void chooseAndOpenFolder()}>
          切换文件夹 <Icon name="chevron-right" size={13} />
        </button>
      </footer>
    </div>
  {/if}
</div>

<style>
  .welcome {
    position: relative;
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    background:
      radial-gradient(ellipse at 10% -5%, color-mix(in srgb, var(--accent-soft) 60%, transparent), transparent 38%),
      radial-gradient(ellipse at 96% 90%, color-mix(in srgb, #d4b77e 15%, transparent), transparent 30%),
      var(--bg);
  }

  .paper-grain {
    position: absolute;
    inset: 0;
    opacity: 0.25;
    pointer-events: none;
    background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.18'/%3E%3C/svg%3E");
    mix-blend-mode: multiply;
  }

  :global(:root[data-theme='dark']) .paper-grain {
    opacity: 0.15;
    mix-blend-mode: screen;
  }

  .welcome-inner {
    position: relative;
    z-index: 1;
    width: min(1160px, 100%);
    min-height: 100%;
    margin: 0 auto;
    padding: 58px 56px 44px;
  }

  .hero-layout {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 34px;
  }

  .hero-copy {
    flex: 1 1 480px;
    max-width: 570px;
    animation: rise-in 0.55s var(--ease) both;
  }

  .hero-kicker {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 22px;
    color: var(--accent-strong);
    font-size: 10.5px;
    font-weight: 650;
    letter-spacing: 0.17em;
  }

  .kicker-line {
    width: 28px;
    height: 1px;
    background: var(--accent);
  }

  h1 {
    margin: 0;
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: clamp(35px, 4.4vw, 60px);
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: -0.045em;
  }

  .ink-accent {
    position: relative;
    color: var(--accent-strong);
    white-space: nowrap;
  }

  .ink-accent::after {
    position: absolute;
    left: 1%;
    right: 0;
    bottom: 0.04em;
    height: 0.15em;
    border-radius: 999px;
    background: color-mix(in srgb, var(--accent) 28%, transparent);
    content: '';
    transform: rotate(-1.1deg);
    z-index: -1;
  }

  .hero-lead {
    max-width: 480px;
    margin: 23px 0 0;
    color: var(--text-muted);
    font-family: var(--font-serif);
    font-size: 16px;
    line-height: 1.95;
    letter-spacing: 0.01em;
  }

  .hero-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 17px;
    margin-top: 30px;
  }

  .hero-actions .btn-primary {
    padding: 0 21px;
    box-shadow: 0 11px 25px color-mix(in srgb, var(--accent) 24%, transparent);
  }

  .button-spinner {
    width: 14px;
    height: 14px;
    border: 1.7px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }

  .recent-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 5px 3px;
    color: var(--text-muted);
    font-size: 12px;
    text-align: left;
    transition: color 0.15s ease;
  }

  .recent-link:hover {
    color: var(--accent-strong);
  }

  .recent-link span {
    display: flex;
    flex-direction: column;
    line-height: 1.35;
  }

  .recent-link small {
    max-width: 150px;
    overflow: hidden;
    color: var(--text-faint);
    font-family: var(--font-mono);
    font-size: 9.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hero-facts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 21px;
    margin-top: 37px;
    padding-top: 19px;
    border-top: 1px solid var(--border);
    color: var(--text-faint);
    font-size: 11.5px;
  }

  .hero-facts span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }

  .hero-facts :global(.icon) {
    color: var(--accent);
  }

  .hero-art {
    position: relative;
    flex: 0 1 430px;
    align-self: stretch;
    min-height: 528px;
    display: flex;
    align-items: center;
    justify-content: center;
    animation: rise-in 0.65s 0.08s var(--ease) both;
  }

  .page-shadow {
    position: absolute;
    width: 300px;
    height: 410px;
    margin: 19px 0 0 17px;
    border: 1px solid var(--border);
    border-radius: 3px 10px 10px 3px;
    background: color-mix(in srgb, var(--surface) 70%, transparent);
    transform: rotate(5deg);
    box-shadow: 20px 22px 45px color-mix(in srgb, #6b5b3e 12%, transparent);
  }

  .page-sheet {
    position: relative;
    width: 302px;
    min-height: 414px;
    padding: 27px 30px 22px 36px;
    border: 1px solid color-mix(in srgb, #b7a27e 38%, var(--border));
    border-radius: 3px 10px 10px 3px;
    background:
      linear-gradient(90deg, transparent 0, transparent 25px, color-mix(in srgb, var(--danger) 20%, transparent) 25px, color-mix(in srgb, var(--danger) 20%, transparent) 26px, transparent 26px),
      linear-gradient(180deg, #fdf9ef, #f5eddd);
    color: #3d3529;
    box-shadow:
      15px 19px 35px rgba(73, 56, 31, 0.18),
      inset 0 0 0 1px rgba(255, 255, 255, 0.42);
    transform: rotate(-3.7deg);
  }

  :global(:root[data-theme='dark']) .page-sheet {
    background:
      linear-gradient(90deg, transparent 0, transparent 25px, color-mix(in srgb, #d69080 22%, transparent) 25px, color-mix(in srgb, #d69080 22%, transparent) 26px, transparent 26px),
      linear-gradient(180deg, #2b2d25, #1e241e);
    color: #e4ddcf;
    border-color: #3e493c;
    box-shadow:
      15px 19px 35px rgba(0, 0, 0, 0.38),
      inset 0 0 0 1px rgba(255, 255, 255, 0.04);
  }

  .page-topline {
    display: flex;
    justify-content: space-between;
    color: #94866f;
    font-family: var(--font-ui);
    font-size: 9px;
    letter-spacing: 0.17em;
  }

  .page-title-mark {
    margin-top: 26px;
    color: #a78d5e;
    font-family: var(--font-mono);
    font-size: 12px;
  }

  .page-title {
    margin-top: 9px;
    font-family: var(--font-serif);
    font-size: 30px;
    font-weight: 700;
    line-height: 1.35;
    letter-spacing: 0.01em;
  }

  .page-rule {
    width: 35px;
    height: 2px;
    margin: 20px 0 17px;
    background: #b59a6d;
  }

  .page-lines {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .page-lines i {
    display: block;
    width: 100%;
    height: 3px;
    border-radius: 99px;
    background: color-mix(in srgb, currentColor 15%, transparent);
  }

  .page-lines .short {
    width: 67%;
  }

  .page-lines .medium {
    width: 84%;
  }

  .page-quote {
    position: relative;
    margin-top: 25px;
    padding-left: 20px;
    font-family: var(--font-serif);
    font-size: 14px;
    line-height: 1.72;
  }

  .page-quote::before {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 1px;
    width: 2px;
    background: #b59a6d;
    content: '';
  }

  .page-quote span {
    position: absolute;
    left: -1px;
    top: -17px;
    color: #c4ae86;
    font-size: 24px;
    line-height: 1;
  }

  .page-quote p {
    margin: 0;
  }

  .page-footer {
    display: flex;
    justify-content: space-between;
    margin-top: 26px;
    color: #a79983;
    font-family: var(--font-serif);
    font-size: 10px;
    letter-spacing: 0.16em;
  }

  .leaf {
    position: absolute;
    width: 28px;
    height: 61px;
    border-radius: 100% 0 100% 0;
    background: linear-gradient(135deg, #719580, #3e6855);
    opacity: 0.72;
    filter: blur(0.1px);
  }

  .leaf-one {
    top: 46px;
    right: 26px;
    transform: rotate(26deg);
  }

  .leaf-two {
    top: 76px;
    right: 62px;
    width: 22px;
    height: 45px;
    background: linear-gradient(135deg, #91ad95, #537c67);
    transform: rotate(-13deg);
  }

  .leaf-three {
    bottom: 40px;
    left: 21px;
    width: 19px;
    height: 43px;
    background: linear-gradient(135deg, #adbea3, #798e72);
    transform: rotate(210deg);
  }

  .floating-tag {
    position: absolute;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 11px;
    border: 1px solid color-mix(in srgb, var(--border) 85%, transparent);
    border-radius: 8px;
    background: color-mix(in srgb, var(--surface-raised) 88%, transparent);
    color: var(--text-muted);
    box-shadow: 0 9px 24px rgba(77, 61, 36, 0.12);
    backdrop-filter: blur(8px);
    font-size: 10.5px;
    letter-spacing: 0.01em;
    white-space: nowrap;
  }

  .floating-tag :global(.icon) {
    color: var(--accent);
  }

  .tag-one {
    right: 7px;
    bottom: 92px;
    transform: rotate(4deg);
  }

  .tag-two {
    left: 9px;
    top: 69px;
    transform: rotate(-5deg);
  }

  .workspace-home {
    max-width: 1050px;
    padding: 65px 58px 48px;
  }

  .home-head {
    max-width: 630px;
    animation: rise-in 0.45s var(--ease) both;
  }

  .home-head h1 {
    margin-top: 10px;
    font-size: clamp(28px, 3.9vw, 45px);
    line-height: 1.25;
    letter-spacing: -0.035em;
  }

  .home-head p {
    margin: 15px 0 0;
    color: var(--text-muted);
    font-family: var(--font-serif);
    font-size: 15px;
    line-height: 1.8;
  }

  .create-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    margin-top: 38px;
  }

  .create-card {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 100px;
    padding: 18px 16px;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: color-mix(in srgb, var(--surface-raised) 76%, transparent);
    text-align: left;
    transition:
      transform 0.18s var(--ease),
      border-color 0.18s ease,
      background-color 0.18s ease,
      box-shadow 0.18s ease;
  }

  .create-card:hover {
    border-color: var(--border-strong);
    background: var(--surface-raised);
    box-shadow: var(--shadow-soft);
    transform: translateY(-2px);
  }

  .create-icon {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border: 1px solid color-mix(in srgb, var(--accent) 20%, transparent);
    border-radius: 11px;
    background: var(--accent-soft);
    color: var(--accent-strong);
  }

  .create-card.json .create-icon {
    border-color: color-mix(in srgb, var(--warning) 22%, transparent);
    background: var(--warning-soft);
    color: var(--warning);
  }

  .create-card.text .create-icon {
    border-color: var(--border);
    background: var(--surface);
    color: var(--text-muted);
  }

  .create-copy {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .create-copy strong {
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 15px;
    font-weight: 700;
  }

  .create-copy small {
    color: var(--text-faint);
    font-size: 10.5px;
    line-height: 1.5;
  }

  .create-ext {
    position: absolute;
    right: 12px;
    top: 10px;
    color: var(--text-faint);
    font-family: var(--font-mono);
    font-size: 9px;
    letter-spacing: -0.02em;
  }

  .create-arrow {
    position: absolute;
    right: 12px;
    bottom: 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    color: var(--text-faint);
    transform: rotate(45deg);
    transition:
      color 0.15s ease,
      background-color 0.15s ease;
  }

  .create-card:hover .create-arrow {
    background: var(--accent-soft);
    color: var(--accent-strong);
  }

  .home-lower {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 26px;
    margin-top: 47px;
    padding-top: 25px;
    border-top: 1px solid var(--border);
  }

  .home-tip {
    display: flex;
    gap: 11px;
  }

  .tip-number {
    flex: none;
    padding-top: 2px;
    color: var(--accent);
    font-family: var(--font-mono);
    font-size: 10px;
    letter-spacing: 0.06em;
  }

  .home-tip strong {
    color: var(--text-strong);
    font-size: 12px;
    font-weight: 650;
  }

  .home-tip p {
    margin: 6px 0 0;
    color: var(--text-muted);
    font-size: 11.5px;
    line-height: 1.7;
  }

  .home-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 45px;
    color: var(--text-faint);
    font-family: var(--font-mono);
    font-size: 10px;
  }

  .home-footer > span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .text-action {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    flex: none;
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: 11px;
  }

  .text-action:hover {
    color: var(--accent-strong);
  }

  @media (max-width: 980px) {
    .welcome-inner {
      padding: 42px 34px 35px;
    }

    .hero-art {
      flex-basis: 330px;
      transform: scale(0.82);
      transform-origin: center right;
      margin-left: -38px;
      margin-right: -24px;
    }

    .create-grid,
    .home-lower {
      grid-template-columns: 1fr;
    }

    .create-card {
      min-height: 82px;
    }

    .home-lower {
      gap: 15px;
    }
  }

  @media (max-width: 740px) {
    .welcome-inner {
      padding: 34px 24px 30px;
      min-height: auto;
    }

    .hero-layout {
      flex-direction: column;
      align-items: flex-start;
    }

    .hero-art {
      align-self: center;
      min-height: 470px;
      margin: 8px 0 0;
      transform: scale(0.9);
    }
  }

  @media (max-height: 720px) {
    .welcome-inner {
      padding-top: 34px;
    }

    .hero-facts {
      margin-top: 24px;
    }
  }
</style>
