export interface EditorBridge {
  focus(): void;
  getSelectionText(): string;
  /** Replaces the entire document. `emitChange` notifies the app of a user-visible edit. */
  replaceContent(content: string, emitChange?: boolean): void;
  requestMeasure(): void;
  getContent(): string;
}

const bridges = new Map<string, EditorBridge>();

export const editorRegistry = {
  register(docId: string, bridge: EditorBridge) {
    bridges.set(docId, bridge);
  },
  unregister(docId: string, bridge?: EditorBridge) {
    if (bridge && bridges.get(docId) !== bridge) return;
    bridges.delete(docId);
  },
  get(docId: string): EditorBridge | undefined {
    return bridges.get(docId);
  },
  focus(docId: string) {
    bridges.get(docId)?.focus();
  },
  requestMeasure(docId: string) {
    bridges.get(docId)?.requestMeasure();
  },
  replaceContent(docId: string, content: string, emitChange = false): boolean {
    const bridge = bridges.get(docId);
    if (!bridge) return false;
    bridge.replaceContent(content, emitChange);
    return true;
  },
  getSelectionText(docId: string): string {
    return bridges.get(docId)?.getSelectionText() ?? '';
  },
};
