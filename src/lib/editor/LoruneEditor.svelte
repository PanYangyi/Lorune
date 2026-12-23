<script lang="ts">
  import { untrack } from 'svelte';
  import { Annotation, EditorState, Transaction } from '@codemirror/state';
  import {
    EditorView,
    drawSelection,
    dropCursor,
    highlightActiveLine,
    highlightSpecialChars,
    keymap,
    lineNumbers,
  } from '@codemirror/view';
  import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
  import { search, searchKeymap } from '@codemirror/search';
  import { bracketMatching, indentUnit } from '@codemirror/language';
  import { markdown } from '@codemirror/lang-markdown';
  import { json } from '@codemirror/lang-json';
  import type { DocTab } from '../types';
  import { editorRegistry, type EditorBridge } from './registry';
  import { editorBaseTheme, editorHighlightExtension } from './theme';

  interface Props {
    doc: DocTab;
    onchange: (content: string) => void;
  }

  let { doc, onchange }: Props = $props();
  let host: HTMLDivElement;
  let view: EditorView | null = null;

  const externalUpdate = Annotation.define<boolean>();

  const phrases: Record<string, string> = {
    Find: '查找',
    Replace: '替换',
    next: '下一个',
    previous: '上一个',
    all: '全部',
    'match case': '区分大小写',
    'by word': '全词匹配',
    regexp: '正则表达式',
    replace: '替换',
    'replace all': '全部替换',
    close: '关闭',
    'current match': '当前匹配',
  };

  function stateFor(content: string, kind: DocTab['kind'], docId: string): EditorState {
    const language = kind === 'markdown' ? markdown() : kind === 'json' ? json() : [];
    return EditorState.create({
      doc: content,
      extensions: [
        EditorState.phrases.of(phrases),
        EditorState.tabSize.of(2),
        indentUnit.of('  '),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        EditorView.lineWrapping,
        highlightActiveLine(),
        bracketMatching(),
        search({ top: true }),
        lineNumbers(),
        language,
        editorHighlightExtension,
        editorBaseTheme,
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        EditorView.contentAttributes.of({
          spellcheck: 'false',
          autocorrect: 'off',
          autocapitalize: 'off',
          'aria-label': kind === 'markdown' ? 'Markdown 编辑器' : '文本编辑器',
        }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          if (update.transactions.some((tr) => tr.annotation(externalUpdate))) return;
          onchange(update.state.doc.toString());
        }),
      ],
    });
  }

  $effect(() => {
    const docId = doc.id;
    const kind = doc.kind;
    // Typing updates doc.content; reading it untracked prevents rebuilding the
    // view on every keystroke. The effect belongs to the open file's identity.
    const content = untrack(() => doc.content);
    if (!host) return;
    const state = stateFor(content, kind, docId);
    const nextView = new EditorView({ parent: host, state });
    view = nextView;
    // Register the actual view-bound bridge; replacing the placeholder above.
    const bridge: EditorBridge = {
      focus: () => nextView.focus(),
      getSelectionText: () => {
        const { from, to } = nextView.state.selection.main;
        return nextView.state.sliceDoc(from, to);
      },
      getContent: () => nextView.state.doc.toString(),
      requestMeasure: () => nextView.requestMeasure(),
      replaceContent: (next, emitChange = false) => {
        nextView.dispatch({
          changes: { from: 0, to: nextView.state.doc.length, insert: next },
          annotations: emitChange
            ? [Transaction.userEvent.of('input')]
            : [externalUpdate.of(true), Transaction.userEvent.of('external')],
        });
      },
    };
    editorRegistry.register(docId, bridge);
    return () => {
      editorRegistry.unregister(docId, bridge);
      nextView.destroy();
      if (view === nextView) view = null;
    };
  });

</script>

<div class="editor-host" bind:this={host}></div>

<style>
  .editor-host {
    height: 100%;
    width: 100%;
    min-height: 0;
  }
</style>
