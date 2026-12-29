<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { DocTab } from '../types';
  import { renderMarkdown } from '../markdown';
  import { parseApiError, readLocalImage } from '../api';
  import { errorMessage } from '../api';
  import 'katex/dist/katex.min.css';
  import Icon from './Icon.svelte';
  import {
    LIGHTBOX_MAX_ZOOM,
    LIGHTBOX_MIN_ZOOM,
    clampZoom,
    fitZoom,
    stepZoom,
    wheelZoom,
    zoomPercent,
  } from '../utils/image-zoom';

  interface Props {
    doc: DocTab;
    onOpenLink: (href: string) => void;
    onEdit: () => void;
  }

  let { doc, onOpenLink, onEdit }: Props = $props();
  let body = $state<HTMLElement | null>(null);
  let diagramTheme = $state<'light' | 'dark'>('light');
  let renderGeneration = 0;
  let diagramSequence = 0;
  let mermaidLib: Promise<typeof import('mermaid')['default']> | null = null;

  const rendered = $derived(renderMarkdown(doc.content));

  type LightboxItem =
    | {
        kind: 'image';
        src: string;
        caption: string;
        width: number;
        height: number;
      }
    | {
        kind: 'diagram';
        caption: string;
        width: number;
        height: number;
      };

  let lightbox = $state<LightboxItem | null>(null);
  let lightboxZoom = $state(1);
  let lightboxDialog = $state<HTMLDialogElement | null>(null);
  let lightboxStage = $state<HTMLDivElement | null>(null);
  let lightboxDiagramHost = $state<HTMLDivElement | null>(null);
  let lightboxCloseButton = $state<HTMLButtonElement | null>(null);
  let lightboxDragging = $state(false);
  let lightboxDragMoved = $state(false);
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartLeft = 0;
  let dragStartTop = 0;

  function rememberTheme(): void {
    diagramTheme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  onMount(() => {
    rememberTheme();
    const observer = new MutationObserver(rememberTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  });

  function markZoomable(element: HTMLElement, label: string, title: string): void {
    element.setAttribute('role', 'button');
    element.setAttribute('tabindex', '0');
    element.setAttribute('aria-label', label);
    element.title = title;
  }

  function clearZoomable(element: HTMLElement): void {
    element.removeAttribute('role');
    element.removeAttribute('tabindex');
    element.removeAttribute('aria-label');
    element.removeAttribute('title');
  }

  function diagramCaption(block: HTMLElement): string {
    const previous = block.previousElementSibling;
    if (previous && /^H[1-6]$/.test(previous.tagName)) {
      const text = previous.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      if (text) return text;
    }
    return 'Mermaid 图表';
  }

  function prepareDiagramForZoom(block: HTMLElement): void {
    const svg = block.querySelector<SVGSVGElement>('svg');
    if (!svg) return;
    const box = svg.viewBox?.baseVal;
    let width = box && box.width > 0 ? box.width : 0;
    let height = box && box.height > 0 ? box.height : 0;
    if (!width || !height) {
      const fallback = svg.getBoundingClientRect();
      width = fallback.width;
      height = fallback.height;
    }
    if (width <= 0 || height <= 0) return;
    const naturalWidth = Math.ceil(width);
    const naturalHeight = Math.ceil(height);
    block.dataset.diagramWidth = String(naturalWidth);
    block.dataset.diagramHeight = String(naturalHeight);
    // Show wide diagrams at their natural size with horizontal scrolling so the
    // labels stay legible instead of being scaled down to a thumbnail.
    svg.style.maxWidth = 'none';
    svg.style.width = `${naturalWidth}px`;
    svg.style.height = 'auto';
    const hint = document.createElement('span');
    hint.className = 'md-diagram-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = '点击放大查看';
    block.prepend(hint);
    markZoomable(block, `放大查看图表：${diagramCaption(block)}`, '点击放大查看图表');
  }

  type ZoomTarget = { kind: 'image' | 'diagram'; element: HTMLElement };

  function findZoomTarget(target: Element | null): ZoomTarget | null {
    if (!target) return null;
    const image = target.closest<HTMLElement>('.md-image-resolved');
    if (image) return { kind: 'image', element: image };
    const diagram = target.closest<HTMLElement>('pre.md-mermaid.md-mermaid-rendered');
    if (diagram) return { kind: 'diagram', element: diagram };
    return null;
  }

  function resetLightboxState(): void {
    lightbox = null;
    lightboxZoom = 1;
    lightboxDragging = false;
    lightboxDragMoved = false;
    lightboxDiagramHost?.replaceChildren();
  }

  function closeLightbox(): void {
    const dialog = lightboxDialog;
    if (dialog?.open) dialog.close();
    resetLightboxState();
  }

  function handleLightboxClosed(): void {
    resetLightboxState();
  }

  function handleLightboxCancel(event: Event): void {
    event.preventDefault();
    closeLightbox();
  }

  async function setLightboxZoom(
    next: number,
    anchor?: { clientX: number; clientY: number },
  ): Promise<void> {
    const value = clampZoom(next);
    const oldZoom = lightboxZoom;
    if (value === oldZoom) return;
    const stage = lightboxStage;
    if (!stage) {
      lightboxZoom = value;
      return;
    }
    const rect = stage.getBoundingClientRect();
    const offsetX = anchor
      ? Math.min(Math.max(anchor.clientX - rect.left, 0), stage.clientWidth)
      : stage.clientWidth / 2;
    const offsetY = anchor
      ? Math.min(Math.max(anchor.clientY - rect.top, 0), stage.clientHeight)
      : stage.clientHeight / 2;
    const ratioX = (stage.scrollLeft + offsetX) / Math.max(1, stage.scrollWidth);
    const ratioY = (stage.scrollTop + offsetY) / Math.max(1, stage.scrollHeight);
    lightboxZoom = value;
    await tick();
    const after = lightboxStage;
    if (!after) return;
    after.scrollLeft = Math.max(0, ratioX * after.scrollWidth - offsetX);
    after.scrollTop = Math.max(0, ratioY * after.scrollHeight - offsetY);
  }

  async function fitLightboxToView(): Promise<void> {
    const stage = lightboxStage;
    if (!lightbox || !stage) return;
    const value = fitZoom(
      lightbox.width,
      lightbox.height,
      stage.clientWidth - 48,
      stage.clientHeight - 48,
    );
    await setLightboxZoom(value);
    await tick();
    if (lightboxStage) {
      lightboxStage.scrollLeft = 0;
      lightboxStage.scrollTop = 0;
    }
  }

  function zoomLightbox(direction: 1 | -1): void {
    void setLightboxZoom(stepZoom(lightboxZoom, direction));
  }

  function handleLightboxKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeLightbox();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomLightbox(1);
      return;
    }
    if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomLightbox(-1);
      return;
    }
    if (event.key === '0') {
      event.preventDefault();
      void fitLightboxToView();
      return;
    }
    if (event.key === '1') {
      event.preventDefault();
      void setLightboxZoom(1);
      return;
    }
    if (
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight' ||
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown'
    ) {
      const stage = lightboxStage;
      if (!stage) return;
      event.preventDefault();
      const step = 48;
      if (event.key === 'ArrowLeft') stage.scrollLeft -= step;
      if (event.key === 'ArrowRight') stage.scrollLeft += step;
      if (event.key === 'ArrowUp') stage.scrollTop -= step;
      if (event.key === 'ArrowDown') stage.scrollTop += step;
    }
  }

  function handleLightboxClick(event: MouseEvent): void {
    // Pointer capture retargets the click after a pan to the stage; that click
    // must not be mistaken for a backdrop click that closes the preview.
    if (lightboxDragMoved) {
      lightboxDragMoved = false;
      return;
    }
    const target = event.target as Element | null;
    if (target === lightboxDialog || target === lightboxStage) closeLightbox();
  }

  function handleLightboxWheel(event: WheelEvent): void {
    if (!lightboxStage) return;
    event.preventDefault();
    void setLightboxZoom(wheelZoom(lightboxZoom, event.deltaY), {
      clientX: event.clientX,
      clientY: event.clientY,
    });
  }

  function handleLightboxPointerDown(event: PointerEvent): void {
    const stage = lightboxStage;
    if (event.button !== 0 || !stage) return;
    const target = event.target as Element | null;
    if (!target?.closest('.lightbox-canvas')) return;
    lightboxDragging = true;
    lightboxDragMoved = false;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    dragStartLeft = stage.scrollLeft;
    dragStartTop = stage.scrollTop;
    stage.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }

  function handleLightboxPointerMove(event: PointerEvent): void {
    const stage = lightboxStage;
    if (!lightboxDragging || !stage) return;
    if (Math.abs(event.clientX - dragStartX) > 3 || Math.abs(event.clientY - dragStartY) > 3) {
      lightboxDragMoved = true;
    }
    stage.scrollLeft = dragStartLeft - (event.clientX - dragStartX);
    stage.scrollTop = dragStartTop - (event.clientY - dragStartY);
  }

  function handleLightboxPointerEnd(event: PointerEvent): void {
    if (!lightboxDragging) return;
    lightboxDragging = false;
    if (lightboxStage?.hasPointerCapture(event.pointerId)) {
      lightboxStage.releasePointerCapture(event.pointerId);
    }
  }

  async function openLightbox(
    item: LightboxItem,
    sourceSvg: SVGSVGElement | null = null,
  ): Promise<void> {
    if (lightbox) return;
    lightboxZoom = 1;
    lightboxDragging = false;
    lightboxDragMoved = false;
    lightbox = item;
    await tick();
    const dialog = lightboxDialog;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    if (item.kind === 'diagram' && sourceSvg && lightboxDiagramHost) {
      const clone = sourceSvg.cloneNode(true) as SVGSVGElement;
      clone.style.maxWidth = 'none';
      clone.style.width = '100%';
      clone.style.height = '100%';
      clone.removeAttribute('aria-hidden');
      lightboxDiagramHost.replaceChildren(clone);
    }
    if (lightboxStage) {
      lightboxStage.scrollLeft = 0;
      lightboxStage.scrollTop = 0;
    }
    lightboxCloseButton?.focus({ preventScroll: true });
  }

  async function openImageLightbox(element: HTMLElement): Promise<void> {
    const image = element.querySelector<HTMLImageElement>('img');
    if (!image) return;
    if (!image.complete || image.naturalWidth === 0) {
      try {
        await image.decode();
      } catch {
        return;
      }
    }
    if (!image.naturalWidth || !image.naturalHeight) return;
    await openLightbox({
      kind: 'image',
      src: image.currentSrc || image.src,
      caption: image.alt || element.dataset.alt || '图片',
      width: image.naturalWidth,
      height: image.naturalHeight,
    });
  }

  async function openDiagramLightbox(block: HTMLElement): Promise<void> {
    const svg = block.querySelector<SVGSVGElement>('svg');
    if (!svg) return;
    const box = svg.viewBox?.baseVal;
    const width =
      Number(block.dataset.diagramWidth) ||
      Math.ceil(box?.width || svg.getBoundingClientRect().width);
    const height =
      Number(block.dataset.diagramHeight) ||
      Math.ceil(box?.height || svg.getBoundingClientRect().height);
    if (!width || !height) return;
    await openLightbox({ kind: 'diagram', caption: diagramCaption(block), width, height }, svg);
  }

  function activateZoomTarget(target: ZoomTarget): void {
    if (target.kind === 'image') void openImageLightbox(target.element);
    else void openDiagramLightbox(target.element);
  }

  function handleBodyClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    if (target?.closest('a')) {
      followLink(event);
      return;
    }
    const zoom = findZoomTarget(target);
    if (!zoom) return;
    event.preventDefault();
    activateZoomTarget(zoom);
  }

  function handleBodyKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const zoom = findZoomTarget(event.target as Element | null);
    if (!zoom || event.target !== zoom.element) return;
    event.preventDefault();
    activateZoomTarget(zoom);
  }

  function showLocalImage(element: HTMLElement, dataUrl: string, alt: string): void {
    const image = document.createElement('img');
    image.src = dataUrl;
    image.alt = alt || '本地图片';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.draggable = false;
    const caption = document.createElement('span');
    caption.className = 'md-image-caption';
    caption.textContent = alt || '本地图片';
    element.replaceChildren(image, caption);
    element.classList.add('md-image-resolved');
    element.setAttribute('data-image-state', 'done');
    markZoomable(element, `放大查看图片：${alt || '本地图片'}`, '点击放大查看图片');
  }

  function showImageError(element: HTMLElement, message: string): void {
    const detail = element.querySelector<HTMLElement>('.md-image-copy small');
    if (detail) {
      detail.textContent = message;
    } else {
      const badge = document.createElement('span');
      badge.className = 'md-image-badge';
      badge.textContent = '图';
      const copy = document.createElement('span');
      copy.className = 'md-image-copy';
      const heading = document.createElement('strong');
      heading.textContent = element.dataset.alt || '图片';
      const small = document.createElement('small');
      small.textContent = message;
      copy.append(heading, small);
      element.replaceChildren(badge, copy);
      element.classList.remove('md-image-resolved');
    }
    clearZoomable(element);
    element.classList.add('md-image-error');
    element.setAttribute('data-image-state', 'error');
  }

  function isDirectImageSource(src: string): boolean {
    return /^(?:https?:)?\/\//i.test(src) || /^data:image\//i.test(src);
  }

  function localPathFromFileUrl(raw: string): string | null {
    try {
      const url = new URL(raw);
      if (url.protocol !== 'file:') return null;
      const pathname = decodeURIComponent(url.pathname);
      if (url.host && url.host !== 'localhost') {
        return `\\\\${url.host}${pathname.replace(/\//g, '\\')}`;
      }
      if (/^\/[A-Za-z]:\//.test(pathname)) return pathname.slice(1).replace(/\//g, '\\');
      if (/^[A-Za-z]:\//.test(pathname)) return pathname.replace(/\//g, '\\');
      return pathname;
    } catch {
      return null;
    }
  }

  function showRemoteImage(element: HTMLElement, src: string, alt: string, title: string): void {
    const image = document.createElement('img');
    image.alt = alt || title || '图片';
    if (title) image.title = title;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.draggable = false;
    // Never send the document's file path or the app origin as a referrer.
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('load', () => {
      if (element.isConnected) element.setAttribute('data-image-state', 'done');
    });
    image.addEventListener('error', () => {
      if (element.isConnected) showImageError(element, '图片加载失败，请检查地址或网络');
    });
    image.src = src;
    const caption = document.createElement('span');
    caption.className = 'md-image-caption';
    caption.textContent = alt || title || '图片';
    element.replaceChildren(image, caption);
    element.classList.add('md-image-resolved');
    element.setAttribute('data-image-state', 'loading');
    markZoomable(element, `放大查看图片：${alt || title || '图片'}`, '点击放大查看图片');
  }

  async function hydrateImages(generation: number, path: string, root: HTMLElement): Promise<void> {
    const elements = Array.from(root.querySelectorAll<HTMLElement>('[data-md-image]'));
    await Promise.all(
      elements.map(async (element) => {
        const rawSrc = (element.dataset.src ?? '').trim();
        const alt = element.dataset.alt ?? '';
        const title = element.dataset.title ?? '';
        element.setAttribute('data-image-state', 'loading');
        // Remote images are loaded directly by the webview. No referrer, lazy
        // decoding and an explicit http(s) allow-list keep this predictable.
        if (isDirectImageSource(rawSrc)) {
          showRemoteImage(element, rawSrc, alt, title);
          return;
        }
        let src = rawSrc;
        if (/^file:\/\//i.test(rawSrc)) {
          const localPath = localPathFromFileUrl(rawSrc);
          if (!localPath) {
            showImageError(element, '无法解析这个本地图片地址');
            return;
          }
          src = localPath;
        }
        try {
          const dataUrl = await readLocalImage(path, src);
          if (generation !== renderGeneration || !element.isConnected) return;
          showLocalImage(element, dataUrl, alt);
        } catch (error) {
          if (generation !== renderGeneration || !element.isConnected) return;
          const parsed = parseApiError(error);
          const message =
            parsed.code === 'REMOTE_IMAGE_BLOCKED'
              ? '仅支持本地图片、http(s) 或 data 图片地址'
              : parsed.message;
          showImageError(element, message);
        }
      }),
    );
  }

  async function hydrateDiagrams(
    generation: number,
    root: HTMLElement,
    theme: 'light' | 'dark',
  ): Promise<void> {
    const blocks = Array.from(root.querySelectorAll<HTMLElement>('pre.md-mermaid'));
    if (blocks.length === 0) return;
    if (!mermaidLib) mermaidLib = import('mermaid').then((module) => module.default);
    try {
      const mermaid = await mermaidLib;
      if (generation !== renderGeneration) return;
      const light = theme === 'dark'
        ? {
            primaryColor: '#262626',
            primaryTextColor: '#e8e8e8',
            primaryBorderColor: '#666666',
            lineColor: '#a0a0a0',
            secondaryColor: '#202020',
            tertiaryColor: '#232323',
            tertiaryBorderColor: '#555555',
            tertiaryTextColor: '#e8e8e8',
            mainBkg: '#262626',
            nodeBorder: '#666666',
            clusterBkg: '#1c1c1c',
            clusterBorder: '#3f3f3f',
            titleColor: '#e8e8e8',
            edgeLabelBackground: '#161616',
            textColor: '#e8e8e8',
            labelTextColor: '#e8e8e8',
            nodeTextColor: '#e8e8e8',
          }
        : {
            primaryColor: '#f2f2f2',
            primaryTextColor: '#1c1c1c',
            primaryBorderColor: '#a3a3a3',
            lineColor: '#707070',
            secondaryColor: '#fafafa',
            tertiaryColor: '#f6f6f6',
            tertiaryBorderColor: '#cfcfcf',
            tertiaryTextColor: '#1c1c1c',
            mainBkg: '#f2f2f2',
            nodeBorder: '#a3a3a3',
            clusterBkg: '#fafafa',
            clusterBorder: '#dedede',
            titleColor: '#1c1c1c',
            edgeLabelBackground: '#ffffff',
            textColor: '#1c1c1c',
            labelTextColor: '#1c1c1c',
            nodeTextColor: '#1c1c1c',
          };
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        themeVariables: light,
        fontFamily: getComputedStyle(document.body).fontFamily,
      });
      for (const block of blocks) {
        if (!block.dataset.source) block.dataset.source = block.textContent ?? '';
        const source = block.dataset.source;
        if (block.dataset.state === 'done' && block.dataset.theme === theme) continue;
        block.dataset.theme = theme;
        block.dataset.state = 'rendering';
        block.classList.remove('md-mermaid-error');
        try {
          const id = `lorune-mermaid-${++diagramSequence}`;
          const result = await mermaid.render(id, source);
          if (generation !== renderGeneration || !block.isConnected) return;
          block.innerHTML = result.svg;
          block.classList.add('md-mermaid-rendered');
          block.dataset.state = 'done';
          prepareDiagramForZoom(block);
          result.bindFunctions?.(block);
        } catch (error) {
          if (generation !== renderGeneration || !block.isConnected) continue;
          block.classList.remove('md-mermaid-rendered');
          block.classList.add('md-mermaid-error');
          clearZoomable(block);
          delete block.dataset.diagramWidth;
          delete block.dataset.diagramHeight;
          block.dataset.state = 'error';
          block.textContent = `图表暂时无法渲染：${errorMessage(error)}\n\n${source}`;
        }
      }
    } catch (error) {
      for (const block of blocks) {
        if (generation !== renderGeneration || !block.isConnected) return;
        block.classList.add('md-mermaid-error');
        clearZoomable(block);
        delete block.dataset.diagramWidth;
        delete block.dataset.diagramHeight;
        block.dataset.state = 'error';
        block.textContent = `图表库加载失败：${errorMessage(error)}`;
      }
    }
  }

  async function hydrateRichContent(theme: 'light' | 'dark', path: string): Promise<void> {
    const generation = ++renderGeneration;
    await tick();
    const root = body;
    if (!root) return;
    await Promise.all([hydrateImages(generation, path, root), hydrateDiagrams(generation, root, theme)]);
  }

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

  $effect(() => {
    const html = rendered.html;
    const theme = diagramTheme;
    const path = doc.path;
    // HTML is inserted by Svelte before this effect runs. Rewrites below stay
    // inside the Markdown container and never touch the app's real controls.
    void html;
    void hydrateRichContent(theme, path);
  });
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
      <div
        class="md-body"
        role="document"
        bind:this={body}
        onclick={handleBodyClick}
        onkeydown={handleBodyKeyDown}
      >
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

{#if lightbox}
  <dialog
    class="image-lightbox"
    bind:this={lightboxDialog}
    aria-label={lightbox.kind === 'diagram'
      ? `图表预览：${lightbox.caption}`
      : `图片预览：${lightbox.caption}`}
    oncancel={handleLightboxCancel}
    onclose={handleLightboxClosed}
    onkeydown={handleLightboxKeydown}
    onclick={handleLightboxClick}
  >
    <div class="lightbox-shell">
      <header class="lightbox-bar">
        <div class="lightbox-title">
          <span class="lightbox-kind">{lightbox.kind === 'diagram' ? '图表预览' : '图片预览'}</span>
          <span class="lightbox-caption">{lightbox.caption}</span>
        </div>
        <div class="lightbox-tools" role="group" aria-label="缩放控制">
          <button
            type="button"
            class="lightbox-tool"
            aria-label="缩小"
            title="缩小（−）"
            disabled={lightboxZoom <= LIGHTBOX_MIN_ZOOM}
            onclick={() => zoomLightbox(-1)}
          >
            <Icon name="minus" size={15} />
          </button>
          <output
            class="lightbox-zoom"
            aria-live="polite"
            aria-label={`当前缩放 ${zoomPercent(lightboxZoom)}`}
          >
            {zoomPercent(lightboxZoom)}
          </output>
          <button
            type="button"
            class="lightbox-tool"
            aria-label="放大"
            title="放大（+）"
            disabled={lightboxZoom >= LIGHTBOX_MAX_ZOOM}
            onclick={() => zoomLightbox(1)}
          >
            <Icon name="plus" size={15} />
          </button>
          <span class="lightbox-sep" aria-hidden="true"></span>
          <button
            type="button"
            class="lightbox-text-btn"
            title="适应窗口（0）"
            onclick={() => void fitLightboxToView()}
          >
            适应窗口
          </button>
          <button
            type="button"
            class="lightbox-text-btn"
            title="实际大小（1）"
            onclick={() => void setLightboxZoom(1)}
          >
            100%
          </button>
          <span class="lightbox-sep" aria-hidden="true"></span>
          <button
            type="button"
            class="lightbox-tool lightbox-close"
            aria-label="关闭预览"
            title="关闭预览（Esc）"
            bind:this={lightboxCloseButton}
            onclick={closeLightbox}
          >
            <Icon name="x" size={18} />
          </button>
        </div>
      </header>

      <div
        class="lightbox-stage"
        role="group"
        aria-label="缩放与拖动预览区域"
        class:dragging={lightboxDragging}
        bind:this={lightboxStage}
        onwheel={handleLightboxWheel}
        onpointerdown={handleLightboxPointerDown}
        onpointermove={handleLightboxPointerMove}
        onpointerup={handleLightboxPointerEnd}
        onpointercancel={handleLightboxPointerEnd}
      >
        <div
          class="lightbox-canvas"
          class:diagram={lightbox.kind === 'diagram'}
          style:width={`${Math.max(1, Math.round(lightbox.width * lightboxZoom))}px`}
          style:height={`${Math.max(1, Math.round(lightbox.height * lightboxZoom))}px`}
        >
          {#if lightbox.kind === 'image'}
            <img src={lightbox.src} alt={lightbox.caption} draggable="false" />
          {:else}
            <div class="lightbox-diagram" bind:this={lightboxDiagramHost}></div>
          {/if}
        </div>
      </div>

      <footer class="lightbox-foot">
        <span>滚轮缩放</span>
        <i></i>
        <span>拖动平移</span>
        <i></i>
        <span>Esc 关闭</span>
      </footer>
    </div>
  </dialog>
{/if}

<style>
  .reading-view {
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    background: var(--bg);
    color: var(--text);
    scrollbar-gutter: stable;
  }

  .reading-page {
    width: 100%;
    max-width: calc(var(--measure-width) + 400px);
    margin: 0 auto;
    padding: 30px clamp(24px, 3vw, 44px) 120px;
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
    transition: border-color 0.15s ease, background 0.15s ease;
  }

  .md-body :global(.md-image-resolved) {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    max-width: 100%;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: transparent;
    cursor: zoom-in;
  }

  .md-body :global(.md-image-resolved:focus-visible),
  .md-body :global(pre.md-mermaid.md-mermaid-rendered:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }

  .md-body :global(.md-image-resolved img) {
    display: block;
    max-width: 100%;
    max-height: min(68vh, 640px);
    width: auto;
    height: auto;
    object-fit: contain;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }

  .md-body :global(.md-image-resolved:hover img) {
    border-color: var(--border-strong);
    box-shadow: var(--shadow-soft);
  }

  .md-body :global(.md-image-caption) {
    color: var(--text-faint);
    font-family: var(--font-ui);
    font-size: 11px;
    line-height: 1.4;
    letter-spacing: 0;
  }

  .md-body :global(.md-image-resolved .md-image-caption::after) {
    content: ' · 点击放大';
    color: var(--text-faint);
  }

  .md-body :global(.md-image-error) {
    border-style: solid;
    background: var(--surface);
  }

  .md-body :global(.md-image-error .md-image-badge) {
    background: var(--border);
    color: var(--text-strong);
  }

  .md-body :global(pre.md-mermaid) {
    overflow-x: auto;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    box-shadow: none;
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: 0.8em;
    text-align: center;
  }

  .md-body :global(pre.md-mermaid.md-mermaid-rendered) {
    padding: 14px 16px 18px;
    background: var(--bg);
    line-height: normal;
    cursor: zoom-in;
    scrollbar-color: var(--border-strong) transparent;
  }

  .md-body :global(pre.md-mermaid.md-mermaid-rendered:hover) {
    border-color: var(--border-strong);
  }

  .md-body :global(pre.md-mermaid.md-mermaid-rendered svg) {
    display: block;
    max-width: none;
    height: auto;
    margin: 0 auto;
  }

  .md-body :global(.md-diagram-hint) {
    position: sticky;
    left: 0;
    display: table;
    margin: 0 auto 10px;
    padding: 2px 9px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface);
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: 11px;
    font-weight: 550;
    line-height: 1.6;
    letter-spacing: 0.03em;
    white-space: nowrap;
  }

  .md-body :global(pre.md-mermaid.md-mermaid-error) {
    border-style: dashed;
    text-align: left;
    white-space: pre-wrap;
    opacity: 0.78;
  }

  .md-body :global(.katex-display) {
    margin: 1.15em 0;
    overflow-x: auto;
    overflow-y: hidden;
    padding: 0.25em 0;
  }

  .md-body :global(.katex) {
    font-size: 1.05em;
  }

  .md-body :global(.footnotes-sep) {
    width: 34%;
    margin: 2.6em 0 1.1em;
  }

  .md-body :global(.footnotes) {
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: 0.82em;
    line-height: 1.7;
  }

  .md-body :global(.footnotes ol) {
    margin-top: 0;
    padding-left: 1.4em;
  }

  .md-body :global(.footnote-ref) {
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: 0.72em;
    text-decoration: none;
  }

  .md-body :global(.footnote-backref) {
    margin-left: 0.25em;
    text-decoration: none;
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

  .image-lightbox {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100vh;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    color: #f4f4f4;
    overflow: hidden;
    color-scheme: dark;
  }

  .image-lightbox::backdrop {
    background: rgba(8, 8, 8, 0.84);
    backdrop-filter: blur(8px);
  }

  .image-lightbox :focus-visible {
    outline: 2px solid #ffffff;
    outline-offset: 2px;
  }

  .lightbox-shell {
    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
    flex-direction: column;
    background: rgba(12, 12, 12, 0.94);
    font-family: var(--font-ui);
    animation: lightbox-in 0.16s ease-out;
  }

  @keyframes lightbox-in {
    from {
      opacity: 0;
      transform: scale(0.985);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  .lightbox-bar {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    min-height: 58px;
    padding: 10px 20px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.12);
    background: rgba(16, 16, 16, 0.9);
  }

  .lightbox-title {
    display: flex;
    min-width: 0;
    align-items: baseline;
    gap: 11px;
  }

  .lightbox-kind {
    flex: none;
    color: #a8a8a8;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }

  .lightbox-caption {
    overflow: hidden;
    color: #f2f2f2;
    font-size: 13px;
    font-weight: 550;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lightbox-tools {
    display: flex;
    flex: none;
    align-items: center;
    gap: 3px;
  }

  .lightbox-tool {
    display: inline-flex;
    width: 30px;
    height: 30px;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: #efefef;
    cursor: pointer;
    transition:
      background 0.15s ease,
      border-color 0.15s ease;
  }

  .lightbox-tool:hover:not(:disabled) {
    border-color: rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.12);
  }

  .lightbox-tool:disabled {
    cursor: default;
    opacity: 0.32;
  }

  .lightbox-zoom {
    min-width: 50px;
    color: #ededed;
    font-family: var(--font-mono);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  .lightbox-sep {
    width: 1px;
    height: 18px;
    margin: 0 5px;
    background: rgba(255, 255, 255, 0.18);
  }

  .lightbox-text-btn {
    height: 28px;
    padding: 0 9px;
    border-radius: 6px;
    background: transparent;
    color: #dedede;
    cursor: pointer;
    font-size: 11px;
    font-weight: 550;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }

  .lightbox-text-btn:hover {
    background: rgba(255, 255, 255, 0.12);
    color: #ffffff;
  }

  .lightbox-close {
    margin-left: 2px;
  }

  .lightbox-stage {
    display: flex;
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 22px 24px 18px;
    background:
      radial-gradient(circle at 50% 0%, rgba(255, 255, 255, 0.055), transparent 58%),
      #111111;
    cursor: grab;
    overscroll-behavior: contain;
    scrollbar-color: #5a5a5a #1a1a1a;
    user-select: none;
  }

  .lightbox-stage.dragging {
    cursor: grabbing;
  }

  .lightbox-canvas {
    flex: none;
    margin: auto;
    overflow: hidden;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 4px;
    background: var(--bg);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
    line-height: 0;
  }

  .lightbox-canvas img {
    display: block;
    width: 100%;
    height: 100%;
    max-width: none;
    object-fit: contain;
  }

  .lightbox-canvas.diagram {
    border-color: var(--border);
  }

  .lightbox-diagram {
    width: 100%;
    height: 100%;
    line-height: 0;
  }

  .lightbox-diagram :global(svg) {
    display: block;
    width: 100% !important;
    height: 100% !important;
    max-width: none !important;
  }

  .lightbox-foot {
    display: flex;
    flex: none;
    height: 32px;
    align-items: center;
    justify-content: center;
    gap: 10px;
    border-top: 1px solid rgba(255, 255, 255, 0.08);
    background: #101010;
    color: #9d9d9d;
    font-size: 11px;
    letter-spacing: 0.02em;
  }

  .lightbox-foot i {
    width: 2px;
    height: 2px;
    border-radius: 50%;
    background: #777777;
  }

  @media (max-width: 760px) {
    .lightbox-bar {
      flex-wrap: wrap;
      gap: 8px;
      padding: 8px 12px;
    }

    .lightbox-title {
      width: 100%;
    }

    .lightbox-tools {
      width: 100%;
      justify-content: space-between;
    }

    .lightbox-stage {
      padding: 12px;
    }

    .lightbox-foot {
      display: none;
    }
  }

</style>
