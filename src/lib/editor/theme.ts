import { EditorView } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

/**
 * CodeMirror is styled entirely through the same CSS custom properties as the
 * rest of the app. Theme and font-size switches therefore need no editor rebuild.
 */
export const editorBaseTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      backgroundColor: 'transparent',
      color: 'var(--text)',
      fontSize: 'var(--editor-font-size)',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily: 'var(--font-editor)',
      lineHeight: '1.88',
      overflow: 'auto',
      fontVariantLigatures: 'none',
    },
    '.cm-content': {
      padding: '42px 48px 220px',
      maxWidth: 'calc(var(--measure-width) + 96px)',
      margin: '0 auto',
      minHeight: '100%',
      caretColor: 'var(--accent)',
    },
    '.cm-line': { padding: '0 2px' },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--accent)',
      borderLeftWidth: '2px',
    },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'var(--selection)',
    },
    '.cm-activeLine': {
      backgroundColor: 'var(--editor-active-line)',
      borderRadius: '3px',
    },
    '.cm-selectionMatch': { backgroundColor: 'var(--accent-soft)' },
    '.cm-searchMatch': {
      backgroundColor: 'var(--search-match)',
      outline: '1px solid var(--search-match-border)',
    },
    '.cm-searchMatch.cm-searchMatch-selected': {
      backgroundColor: 'var(--search-match-active)',
    },
    '.cm-foldPlaceholder': {
      backgroundColor: 'var(--accent-soft)',
      border: '1px solid var(--border)',
      color: 'var(--text-muted)',
      padding: '0 5px',
    },
    '.cm-gutters': {
      backgroundColor: 'transparent',
      color: 'var(--text-faint)',
      border: 'none',
      paddingLeft: '14px',
      fontFamily: 'var(--font-mono)',
      fontSize: '0.78em',
    },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 0' },
    '.cm-foldGutter .cm-gutterElement': {
      padding: '0 3px 0 0',
      color: 'var(--text-faint)',
      cursor: 'pointer',
      userSelect: 'none',
    },
    '.cm-foldGutter .cm-gutterElement:hover': { color: 'var(--text-strong)' },
    '.cm-foldPlaceholder:hover': { color: 'var(--text)' },
    '.cm-panels': {
      backgroundColor: 'var(--surface-raised)',
      color: 'var(--text)',
      borderColor: 'var(--border)',
    },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
    '.cm-panel.cm-search': {
      padding: '10px 16px',
      fontFamily: 'var(--font-ui)',
      fontSize: '12px',
      lineHeight: '1.4',
    },
    '.cm-panel.cm-search label': {
      fontSize: '11px',
      color: 'var(--text-muted)',
      marginRight: '8px',
    },
    '.cm-textfield': {
      backgroundColor: 'var(--field-bg)',
      color: 'var(--text)',
      border: '1px solid var(--border-strong)',
      borderRadius: '7px',
      padding: '4px 8px',
      fontSize: '12px',
    },
    '.cm-textfield:focus': {
      outline: '2px solid var(--focus-ring)',
      outlineOffset: '1px',
    },
    '.cm-button': {
      backgroundImage: 'none',
      backgroundColor: 'var(--surface)',
      color: 'var(--text)',
      border: '1px solid var(--border)',
      borderRadius: '7px',
      padding: '4px 9px',
      fontSize: '11px',
      textTransform: 'none',
    },
    '.cm-button:hover': { backgroundColor: 'var(--surface-hover)' },
    '.cm-tooltip': {
      backgroundColor: 'var(--surface-raised)',
      border: '1px solid var(--border)',
      borderRadius: '8px',
      color: 'var(--text)',
    },
    '.cm-tooltip-autocomplete ul li[aria-selected]': {
      backgroundColor: 'var(--accent-soft)',
      color: 'var(--text)',
    },
  },
  { dark: false },
);

export const editorHighlight = HighlightStyle.define([
  { tag: t.heading1, color: 'var(--text-strong)', fontWeight: '700', fontSize: '1.55em' },
  { tag: t.heading2, color: 'var(--text-strong)', fontWeight: '700', fontSize: '1.34em' },
  { tag: t.heading3, color: 'var(--text-strong)', fontWeight: '700', fontSize: '1.17em' },
  { tag: [t.heading4, t.heading5, t.heading6], color: 'var(--text-strong)', fontWeight: '650' },
  { tag: t.strong, fontWeight: '700', color: 'var(--text-strong)' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through', color: 'var(--text-muted)' },
  { tag: t.link, color: 'var(--accent-strong)', textDecoration: 'underline' },
  { tag: t.url, color: 'var(--syntax-number)' },
  { tag: t.monospace, fontFamily: 'var(--font-mono)', fontSize: '0.9em', color: 'var(--syntax-string)' },
  { tag: t.quote, color: 'var(--text-muted)', fontStyle: 'italic' },
  { tag: t.list, color: 'var(--accent-strong)' },
  { tag: [t.processingInstruction, t.meta], color: 'var(--text-faint)' },
  { tag: t.contentSeparator, color: 'var(--border-strong)' },
  {
    tag: [
      t.keyword,
      t.modifier,
      t.controlKeyword,
      t.definitionKeyword,
      t.moduleKeyword,
      t.operatorKeyword,
      t.self,
    ],
    color: 'var(--syntax-keyword)',
  },
  {
    tag: [
      t.operator,
      t.derefOperator,
      t.arithmeticOperator,
      t.logicOperator,
      t.bitwiseOperator,
      t.compareOperator,
      t.updateOperator,
      t.definitionOperator,
      t.typeOperator,
      t.controlOperator,
      t.separator,
    ],
    color: 'var(--syntax-operator)',
  },
  {
    tag: [t.string, t.special(t.string), t.escape, t.regexp, t.docString, t.character, t.attributeValue],
    color: 'var(--syntax-string)',
  },
  { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom, t.unit], color: 'var(--syntax-number)' },
  { tag: [t.propertyName, t.attributeName], color: 'var(--syntax-property)' },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: 'var(--syntax-comment)',
    fontStyle: 'italic',
  },
  {
    tag: [
      t.definition(t.variableName),
      t.function(t.variableName),
      t.function(t.propertyName),
      t.className,
      t.typeName,
      t.namespace,
      t.macroName,
      t.labelName,
    ],
    color: 'var(--syntax-definition)',
  },
  {
    tag: [
      t.standard(t.variableName),
      t.standard(t.name),
      t.constant(t.variableName),
      t.constant(t.name),
      t.special(t.variableName),
    ],
    color: 'var(--syntax-builtin)',
  },
  { tag: [t.variableName, t.name], color: 'var(--text)' },
  { tag: [t.tagName], color: 'var(--syntax-keyword)' },
  {
    tag: [t.angleBracket, t.punctuation, t.squareBracket, t.paren, t.brace],
    color: 'var(--text-muted)',
  },
]);

export const editorHighlightExtension = syntaxHighlighting(editorHighlight);
