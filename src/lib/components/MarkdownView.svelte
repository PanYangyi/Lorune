<script lang="ts">
  import type { DocTab } from '../types';
  import { renderMarkdown } from '../markdown';

  interface Props {
    doc: DocTab;
    onOpenLink: (href: string) => void;
    onEdit: () => void;
  }

  let { doc, onOpenLink, onEdit }: Props = $props();
  let body = $state<HTMLElement | null>(null);

  const rendered = $derived(renderMarkdown(doc.content));

  function followLink(event: MouseEvent): void {
    const element = event.target as Element | null;
    const anchor = element?.closest('a');
    if (!anchor) return;
    event.preventDefault();
    const href = anchor.getAttribute('href') ?? '';
    if (href.startsWith('#')) {
      const id = decodeURIComponent(href.slice(1));
      const heading = body?.querySelector(`#${CSS.escape(id)}`) as HTMLElement | null;
      heading?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    onOpenLink(href);
  }
</script>

<div class="reading-view">
  <article class="reading-page">
    <div class="reading-kicker">
      <span>阅读</span>
      <span class="dot"></span>
      <span>{doc.relativePath}</span>
      {#if rendered.wordCount > 0}
        <span class="dot"></span>
        <span>约 {rendered.readingMinutes} 分钟</span>
      {/if}
    </div>

    {#if doc.content.trim() === ''}
      <div class="reading-empty">
        <div class="empty-rule"></div>
        <p>这一页还没有文字。</p>
        <button class="btn btn-secondary" type="button" onclick={onEdit}>切回写作</button>
      </div>
    {:else}
      <!-- The links inside are real anchors; delegation only adds SPA scrolling instead of navigation. -->
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
      <div class="md-body" role="document" bind:this={body} onclick={followLink}>
        {@html rendered.html}
      </div>
    {/if}

    <footer class="reading-end" aria-hidden="true">
      <span></span>
      <i></i>
      <span></span>
    </footer>
  </article>
</div>

<style>
  .reading-view {
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    background:
      radial-gradient(circle at 20% 0%, color-mix(in srgb, var(--accent-soft) 32%, transparent), transparent 34%),
      var(--bg);
    color: var(--text);
    scrollbar-gutter: stable;
  }

  .reading-page {
    width: 100%;
    max-width: calc(var(--measure-width) + 160px);
    margin: 0 auto;
    padding: 30px 64px 120px;
  }

  .reading-kicker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 32px;
    color: var(--text-faint);
    font-family: var(--font-ui);
    font-size: 11px;
    font-weight: 550;
    letter-spacing: 0.06em;
  }

  .reading-kicker > :first-child {
    color: var(--accent-strong);
    letter-spacing: 0.16em;
  }

  .dot {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: var(--text-faint);
    opacity: 0.65;
  }

  .md-body {
    min-height: 120px;
    font-family: var(--font-serif);
    font-size: var(--editor-font-size);
    font-weight: 400;
    line-height: 1.92;
    letter-spacing: 0.012em;
    overflow-wrap: anywhere;
  }

  .md-body :global(> :first-child) {
    margin-top: 0;
  }

  .md-body :global(h1),
  .md-body :global(h2),
  .md-body :global(h3),
  .md-body :global(h4),
  .md-body :global(h5),
  .md-body :global(h6) {
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-weight: 700;
    letter-spacing: -0.018em;
    line-height: 1.36;
    scroll-margin-top: 28px;
  }

  .md-body :global(h1) {
    margin: 0.35em 0 0.7em;
    font-size: 1.94em;
    letter-spacing: -0.03em;
  }

  .md-body :global(h2) {
    margin: 1.8em 0 0.72em;
    padding-bottom: 0.3em;
    border-bottom: 1px solid var(--border);
    font-size: 1.42em;
  }

  .md-body :global(h3) {
    margin: 1.55em 0 0.55em;
    font-size: 1.18em;
  }

  .md-body :global(h4) {
    margin: 1.4em 0 0.4em;
    font-size: 1.04em;
  }

  .md-body :global(h5),
  .md-body :global(h6) {
    margin: 1.2em 0 0.4em;
    color: var(--text-muted);
    font-size: 0.96em;
    letter-spacing: 0.02em;
  }

  .md-body :global(p) {
    margin: 0 0 1.05em;
  }

  .md-body :global(a) {
    color: var(--accent-strong);
    font-weight: 500;
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--accent) 45%, transparent);
    text-decoration-thickness: 1px;
    text-underline-offset: 4px;
    transition: color 0.15s ease;
  }

  .md-body :global(a:hover) {
    color: var(--accent);
    text-decoration-color: var(--accent);
  }

  .md-body :global(strong) {
    color: var(--text-strong);
    font-weight: 700;
  }

  .md-body :global(em) {
    font-style: italic;
  }

  .md-body :global(del) {
    color: var(--text-muted);
  }

  .md-body :global(blockquote) {
    margin: 1.35em 0;
    padding: 0.8em 1.15em;
    border-left: 3px solid var(--accent);
    border-radius: 0 10px 10px 0;
    background: color-mix(in srgb, var(--accent-soft) 65%, transparent);
    color: var(--text);
  }

  .md-body :global(blockquote > :last-child) {
    margin-bottom: 0;
  }

  .md-body :global(blockquote > :first-child) {
    margin-top: 0;
  }

  .md-body :global(ul),
  .md-body :global(ol) {
    margin: 0.55em 0 1.05em;
    padding-left: 1.55em;
  }

  .md-body :global(li) {
    margin: 0.28em 0;
    padding-left: 0.18em;
  }

  .md-body :global(li > p) {
    margin-bottom: 0.5em;
  }

  .md-body :global(li::marker) {
    color: var(--accent);
  }

  .md-body :global(.contains-task-list) {
    list-style: none;
    padding-left: 0.35em;
  }

  .md-body :global(.task-list-item) {
    position: relative;
    list-style: none;
    padding-left: 1.65em;
  }

  .md-body :global(.task-list-item-checkbox) {
    position: absolute;
    left: 0;
    top: 0.53em;
    width: 15px;
    height: 15px;
    margin: 0;
    accent-color: var(--accent);
    opacity: 1;
  }

  .md-body :global(hr) {
    height: 1px;
    margin: 2.2em auto;
    border: 0;
    background: var(--border);
    width: 74%;
  }

  .md-body :global(code) {
    padding: 0.15em 0.36em;
    border: 1px solid color-mix(in srgb, var(--border) 55%, transparent);
    border-radius: 5px;
    background: color-mix(in srgb, var(--surface-hover) 75%, transparent);
    color: var(--syntax-code);
    font-family: var(--font-mono);
    font-size: 0.84em;
    letter-spacing: 0;
  }

  .md-body :global(pre) {
    margin: 1.25em 0;
    padding: 1.05em 1.25em;
    overflow-x: auto;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface);
    box-shadow: inset 3px 0 0 var(--accent);
    font-size: 0.84em;
    line-height: 1.68;
    letter-spacing: 0;
    tab-size: 2;
  }

  .md-body :global(pre code) {
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: var(--text);
    font-size: 1em;
    white-space: pre;
  }

  .md-body :global(table) {
    width: 100%;
    margin: 1.4em 0;
    border-collapse: separate;
    border-spacing: 0;
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
    font-family: var(--font-ui);
    font-size: 0.88em;
    line-height: 1.55;
  }

  .md-body :global(th) {
    padding: 9px 13px;
    border-bottom: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text-strong);
    font-weight: 650;
    text-align: left;
  }

  .md-body :global(td) {
    padding: 9px 13px;
    border-bottom: 1px solid var(--border);
  }

  .md-body :global(tr:last-child td) {
    border-bottom: 0;
  }

  .md-body :global(tr:hover td) {
    background: color-mix(in srgb, var(--surface-hover) 60%, transparent);
  }

  .md-body :global(.md-image-placeholder) {
    display: flex;
    align-items: center;
    gap: 12px;
    max-width: 100%;
    margin: 1.1em 0;
    padding: 13px 15px;
    border: 1px dashed var(--border-strong);
    border-radius: 11px;
    background: var(--surface);
    font-family: var(--font-ui);
    line-height: 1.45;
    letter-spacing: 0;
  }

  .md-body :global(.md-image-badge) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 31px;
    height: 31px;
    flex: none;
    border-radius: 8px;
    background: var(--accent-soft);
    color: var(--accent-strong);
    font-size: 12px;
    font-weight: 700;
  }

  .md-body :global(.md-image-copy) {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
  }

  .md-body :global(.md-image-copy strong) {
    overflow-wrap: anywhere;
    font-size: 13px;
    font-weight: 600;
  }

  .md-body :global(.md-image-copy small) {
    overflow-wrap: anywhere;
    color: var(--text-faint);
    font-size: 11px;
  }

  .reading-empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 18px;
    padding: 80px 0;
    color: var(--text-muted);
    font-family: var(--font-serif);
    font-size: 1.2rem;
  }

  .reading-empty p {
    margin: 0;
  }

  .empty-rule {
    width: 38px;
    height: 2px;
    background: var(--accent);
  }

  .reading-end {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    margin-top: 56px;
    opacity: 0.55;
  }

  .reading-end span {
    width: 46px;
    height: 1px;
    background: var(--border-strong);
  }

  .reading-end i {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--accent);
  }

  @media (max-width: 1120px) {
    .reading-page {
      padding-right: 36px;
      padding-left: 36px;
    }
  }
</style>
