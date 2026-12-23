<script lang="ts">
  import type { DocTab } from '../types';
  import { app } from '../state/app.svelte';
  import LoruneEditor from '../editor/LoruneEditor.svelte';

  interface Props {
    doc: DocTab;
  }

  let { doc }: Props = $props();
</script>

<div class="editor-pane" class:code={doc.kind !== 'markdown'} class:json={doc.kind === 'json'}>
  <LoruneEditor {doc} onchange={(content) => app.updateDocContent(doc.id, content)} />
</div>

<style>
  .editor-pane {
    position: relative;
    height: 100%;
    min-height: 0;
    background: var(--bg);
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
