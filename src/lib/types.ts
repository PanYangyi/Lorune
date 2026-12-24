export type FileKind = 'markdown' | 'json' | 'text' | 'other' | 'directory';

export interface FileNode {
  name: string;
  path: string;
  relativePath: string;
  isDir: boolean;
  kind: FileKind;
  size: number;
  modifiedMs: number;
  children: FileNode[];
}

export interface WorkspaceTree {
  root: string;
  name: string;
  entries: FileNode[];
  fileCount: number;
  dirCount: number;
  truncated: boolean;
}

export interface WorkspaceChange {
  root: string;
  paths: string[];
}

export interface FileDocument {
  path: string;
  name: string;
  relativePath: string;
  kind: 'markdown' | 'json' | 'text';
  content: string;
  revision: string;
  size: number;
  modifiedMs: number;
}

export interface SaveOutcome {
  saved: boolean;
  revision?: string;
  modifiedMs?: number;
  conflictRevision?: string;
}

export interface FileMeta {
  exists: boolean;
  size?: number;
  modifiedMs?: number;
}

export interface FileSnapshot {
  exists: boolean;
  size?: number;
  modifiedMs?: number;
  revision?: string;
}

export interface ApiErrorShape {
  code: string;
  message: string;
}

export type ThemeName = 'light' | 'dark' | 'system';
export type MeasureName = 'comfortable' | 'wide';

export interface Preferences {
  theme: ThemeName;
  fontSize: number;
  measure: MeasureName;
  autoSave: boolean;
  sidebarOpen: boolean;
  aiOpen: boolean;
  sidebarWidth: number;
  aiWidth: number;
}

export interface ConflictState {
  kind: 'changed' | 'missing';
  diskRevision: string | null;
  diskModifiedMs: number | null;
  detectedAt: number;
}

export interface DocTab {
  id: string;
  path: string;
  /** Canonical root of the workspace folder that contains this document. */
  root: string;
  name: string;
  relativePath: string;
  kind: 'markdown' | 'json' | 'text';
  content: string;
  savedContent: string;
  revision: string;
  size: number;
  modifiedMs: number;
  dirty: boolean;
  saving: boolean;
  savedAt: number | null;
  saveError: string | null;
  conflict: ConflictState | null;
}

export interface Toast {
  id: number;
  tone: 'success' | 'error' | 'info';
  message: string;
}

export type Protocol = 'openai' | 'anthropic';

export interface ProviderConfig {
  id: string;
  name: string;
  protocol: Protocol;
  baseUrl: string;
  model: string;
  /** Model IDs discovered from the provider's model-list endpoint (plus preset defaults). */
  models?: string[];
  maxTokens?: number | null;
  requiresKey: boolean;
  /** Some OpenAI-compatible models do not implement tool calling. */
  supportsTools: boolean;
  preset?: string;
}

export interface ProviderRef {
  id: string;
  name: string;
  protocol: Protocol;
  baseUrl: string;
  model: string;
  maxTokens?: number | null;
  requiresKey: boolean;
  supportsTools?: boolean;
}

export interface AiToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface AiWireMessage {
  role: 'user' | 'assistant' | 'tool';
  content?: string | null;
  toolCalls?: AiToolCall[] | null;
  toolCallId?: string | null;
}

export interface AiStreamRequest {
  requestId: string;
  provider: ProviderRef;
  messages: AiWireMessage[];
  system: string;
  allowEdits: boolean;
}

export interface ModelInfo {
  id: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
  models: ModelInfo[];
}

export type AiStreamEvent =
  | { type: 'textDelta'; delta: string }
  | { type: 'reasoningDelta'; delta: string }
  | { type: 'toolCall'; id: string; name: string; arguments: string }
  | { type: 'done'; stopReason: string }
  | { type: 'cancelled' }
  | { type: 'error'; code: string; message: string };

export interface EditOperation {
  oldText: string;
  newText: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  /** Content sent over the wire. User messages include their context blocks. */
  content: string;
  /** What the user actually typed, shown in the chat bubble. */
  displayContent?: string;
  /** Small label describing what context was attached, e.g. "当前文档 · 笔记.md". */
  contextLabel?: string;
  reasoning?: string;
  toolCalls?: AiToolCall[];
  toolCallId?: string;
  toolName?: string;
  createdAt: number;
  error?: string | null;
  usageNote?: string | null;
}

export interface Proposal {
  id: string;
  messageId: string;
  summary: string;
  edits: EditOperation[];
  baseContent: string;
  resultContent: string;
  status: 'pending' | 'applied' | 'dismissed' | 'stale';
  createdAt: number;
}

export interface Conversation {
  messages: ChatMessage[];
  proposals: Proposal[];
  loaded: boolean;
}

export interface ChatDraft {
  text: string;
  mode: 'ask' | 'edit';
  includeDocument: boolean;
  selection: string;
}

export interface ProviderPreset {
  key: string;
  name: string;
  blurb: string;
  protocol: Protocol;
  baseUrl: string;
  model: string;
  models: string[];
  requiresKey: boolean;
  maxTokens?: number;
}
