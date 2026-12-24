<script lang="ts">
  import { untrack } from 'svelte';
  import { Annotation, EditorState, Transaction, type Extension } from '@codemirror/state';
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
  import {
    StreamLanguage,
    bracketMatching,
    codeFolding,
    foldGutter,
    foldKeymap,
    indentUnit,
  } from '@codemirror/language';
  import { markdown } from '@codemirror/lang-markdown';
  import { json } from '@codemirror/lang-json';
  import { javascript } from '@codemirror/lang-javascript';
  import { html } from '@codemirror/lang-html';
  import { css } from '@codemirror/lang-css';
  import { python } from '@codemirror/lang-python';
  import { java as javaLanguage } from '@codemirror/lang-java';
  import { cpp as cppLanguage } from '@codemirror/lang-cpp';
  import { sql as sqlLanguage } from '@codemirror/lang-sql';
  import { rust as rustLanguage } from '@codemirror/lang-rust';
  import { go as goLanguage } from '@codemirror/lang-go';
  import { yaml as yamlLanguage } from '@codemirror/lang-yaml';
  import { xml as xmlLanguage } from '@codemirror/lang-xml';
  import { php as phpLanguage } from '@codemirror/lang-php';
  import { csharp, dart, kotlin, scala } from '@codemirror/legacy-modes/mode/clike';
  import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
  import { haskell } from '@codemirror/legacy-modes/mode/haskell';
  import { lua } from '@codemirror/legacy-modes/mode/lua';
  import { perl } from '@codemirror/legacy-modes/mode/perl';
  import { powerShell } from '@codemirror/legacy-modes/mode/powershell';
  import { properties } from '@codemirror/legacy-modes/mode/properties';
  import { r } from '@codemirror/legacy-modes/mode/r';
  import { ruby } from '@codemirror/legacy-modes/mode/ruby';
  import { shell } from '@codemirror/legacy-modes/mode/shell';
  import { swift } from '@codemirror/legacy-modes/mode/swift';
  import { toml } from '@codemirror/legacy-modes/mode/toml';
  import type { DocTab } from '../types';
  import { codeLanguageForFileName } from '../codeLanguages';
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

  function languageSupportFor(kind: DocTab['kind'], name: string): Extension {
    if (kind === 'markdown') return markdown();
    if (kind === 'json') return json();
    if (kind !== 'text') return [];
    switch (codeLanguageForFileName(name)?.id) {
      case 'javascript':
        return javascript();
      case 'jsx':
        return javascript({ jsx: true });
      case 'typescript':
        return javascript({ typescript: true });
      case 'tsx':
        return javascript({ typescript: true, jsx: true });
      case 'html':
        return html();
      case 'css':
        return css();
      case 'python':
        return python();
      case 'java':
        return javaLanguage();
      case 'cpp':
        return cppLanguage();
      case 'csharp':
        return StreamLanguage.define(csharp);
      case 'rust':
        return rustLanguage();
      case 'go':
        return goLanguage();
      case 'sql':
        return sqlLanguage();
      case 'yaml':
        return yamlLanguage();
      case 'xml':
        return xmlLanguage();
      case 'php':
        return phpLanguage();
      case 'shell':
        return StreamLanguage.define(shell);
      case 'ruby':
        return StreamLanguage.define(ruby);
      case 'lua':
        return StreamLanguage.define(lua);
      case 'powershell':
        return StreamLanguage.define(powerShell);
      case 'swift':
        return StreamLanguage.define(swift);
      case 'dart':
        return StreamLanguage.define(dart);
      case 'kotlin':
        return StreamLanguage.define(kotlin);
      case 'scala':
        return StreamLanguage.define(scala);
      case 'haskell':
        return StreamLanguage.define(haskell);
      case 'perl':
        return StreamLanguage.define(perl);
      case 'r':
        return StreamLanguage.define(r);
      case 'toml':
        return StreamLanguage.define(toml);
      case 'properties':
        return StreamLanguage.define(properties);
      case 'dockerfile':
        return StreamLanguage.define(dockerFile);
      default:
        return [];
    }
  }

  function stateFor(content: string, kind: DocTab['kind'], name: string): EditorState {
    const codeLanguage = kind === 'text' ? codeLanguageForFileName(name) : null;
    const supportsFolding = kind === 'json' || codeLanguage !== null;
    const editorLabel =
      kind === 'markdown'
        ? 'Markdown 编辑器'
        : kind === 'json'
          ? 'JSON 编辑器'
          : codeLanguage
            ? `${codeLanguage.label} 编辑器`
            : '文本编辑器';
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
        supportsFolding
          ? [codeFolding(), foldGutter({ openText: '▾', closedText: '▸' })]
          : [],
        languageSupportFor(kind, name),
        editorHighlightExtension,
        editorBaseTheme,
        keymap.of([
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
          ...(supportsFolding ? foldKeymap : []),
          indentWithTab,
        ]),
        EditorView.contentAttributes.of({
          spellcheck: 'false',
          autocorrect: 'off',
          autocapitalize: 'off',
          'aria-label': editorLabel,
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
    const name = doc.name;
    // Typing updates doc.content; reading it untracked prevents rebuilding the
    // view on every keystroke. The effect belongs to the open file's identity.
    const content = untrack(() => doc.content);
    if (!host) return;
    const state = stateFor(content, kind, name);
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
