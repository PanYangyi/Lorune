<script lang="ts">
  import type { DocTab } from '../types';
  import { app } from '../state/app.svelte';
  import JianmoEditor from '../editor/JianmoEditor.svelte';

  interface Props {
    doc: DocTab;
  }

  let { doc }: Props = $props();
</script>

<div class="editor-pane" class:code={doc.kind !== 'markdown'} class:json={doc.kind === 'json'}>
  <div class="editor-glow" aria-hidden="true"></div>
  <JianmoEditor {doc} onchange={(content) => app.updateDocContent(doc.id, content)} />
</div>

<style>
  .editor-pane {
    position: relative;
    height: 100%;
    min-height: 0;
    background:
      radial-gradient(ellipse at 90% 0%, color-mix(in srgb, var(--accent-soft) 25%, transparent), transparent 35%),
      var(--bg);
  }

  .editor-glow {
    position: absolute;
    top: 0;
    left: 50%;
    width: min(820px, 70%);
    height: 1px;
    transform: translateX(-50%);
    background: linear-gradient(90deg, transparent, var(--border), transparent);
    pointer-events: none;
  }

  .editor-pane.json :global(.cm-scroller),
  .editor-pane.code :global(.cm-scroller) {
    font-family: var(--font-mono);
    line-height: 1.72;
  }

  .editor-pane.json :global(.cm-content),
  .editor-pane.code :global(.cm-content) {
    padding-top: 32px;
    font-size: 0.88em;
  }

  .editor-pane.code :global(.cm-gutters) {
    opacity: 0.8;
  }
</style>
