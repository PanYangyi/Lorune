import { Channel, invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import type {
  AiStreamEvent,
  AiStreamRequest,
  AiWireMessage,
  ConnectionTestResult,
  FileDocument,
  FileMeta,
  FileNode,
  FileSnapshot,
  ModelInfo,
  ProviderConfig,
  ProviderRef,
  SaveOutcome,
  WorkspaceChange,
  WorkspaceTree,
} from './types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function providerRef(provider: ProviderConfig): ProviderRef {
  return {
    id: provider.id,
    name: provider.name,
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    model: provider.model,
    maxTokens: provider.maxTokens ?? null,
    requiresKey: provider.requiresKey,
    supportsTools: provider.supportsTools,
  };
}

export async function chooseWorkspaceFolders(): Promise<string[]> {
  const selected = await open({
    directory: true,
    multiple: true,
    title: '选择要加入工作区的文件夹',
    buttonLabel: '加入工作区',
  });
  if (typeof selected === 'string') return [selected];
  return Array.isArray(selected) ? selected : [];
}

export function openWorkspace(path: string): Promise<WorkspaceTree> {
  return invoke<WorkspaceTree>('open_workspace', { path });
}

export function listWorkspaces(): Promise<WorkspaceTree[]> {
  return invoke<WorkspaceTree[]>('list_workspaces');
}

export function removeWorkspace(root: string): Promise<void> {
  return invoke<void>('remove_workspace', { root });
}

export function readTextFile(path: string): Promise<FileDocument> {
  return invoke<FileDocument>('read_text_file', { path });
}

export function saveTextFile(
  path: string,
  content: string,
  expectedRevision: string,
): Promise<SaveOutcome> {
  return invoke<SaveOutcome>('save_text_file', { path, content, expectedRevision });
}

export function createTextFile(
  root: string,
  name: string,
  kind: 'markdown' | 'json' | 'text',
  parent?: string | null,
): Promise<FileNode> {
  return invoke<FileNode>('create_text_file', { root, name, kind, parent: parent ?? null });
}

export function createFolder(
  root: string,
  parent: string | null,
  name: string,
): Promise<FileNode> {
  return invoke<FileNode>('create_folder', { root, parent, name });
}

export function renameEntry(path: string, newName: string): Promise<string> {
  return invoke<string>('rename_entry', { path, newName });
}

export function moveEntry(path: string, destination: string): Promise<string> {
  return invoke<string>('move_entry', { path, destination });
}

export function trashEntry(path: string): Promise<void> {
  return invoke<void>('trash_entry', { path });
}

export function readLocalImage(docPath: string, src: string): Promise<string> {
  return invoke<string>('read_local_image', { docPath, src });
}

export async function listenWorkspaceChanges(
  handler: (change: WorkspaceChange) => void,
): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  return listen<WorkspaceChange>('workspace-changed', (event) => handler(event.payload));
}

/** File handed to us by the OS (file association) or a second app launch. */
export function getStartupFile(): Promise<string | null> {
  return invoke<string | null>('startup_file');
}

export async function listenOpenFile(handler: (path: string) => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  return listen<string>('lorune:open-file', (event) => handler(event.payload));
}

export function restoreTextFile(path: string, content: string): Promise<SaveOutcome> {
  return invoke<SaveOutcome>('restore_text_file', { path, content });
}

export function getFileMeta(path: string): Promise<FileMeta> {
  return invoke<FileMeta>('get_file_meta', { path });
}

export function getFileSnapshot(path: string): Promise<FileSnapshot> {
  return invoke<FileSnapshot>('get_file_snapshot', { path });
}

export function openExternalUrl(url: string): Promise<void> {
  return invoke<void>('open_external_url', { url });
}

export function aiHasApiKey(providerId: string): Promise<boolean> {
  return invoke<boolean>('ai_has_api_key', { providerId });
}

export function aiSetApiKey(providerId: string, apiKey: string): Promise<void> {
  return invoke<void>('ai_set_api_key', { providerId, apiKey });
}

export function aiDeleteApiKey(providerId: string): Promise<void> {
  return invoke<void>('ai_delete_api_key', { providerId });
}

export function aiTestConnection(
  provider: ProviderRef,
  apiKey?: string,
): Promise<ConnectionTestResult> {
  return invoke<ConnectionTestResult>('ai_test_connection', { provider, apiKey: apiKey ?? null });
}

export function aiListModels(provider: ProviderRef, apiKey?: string): Promise<ModelInfo[]> {
  return invoke<ModelInfo[]>('ai_list_models', { provider, apiKey: apiKey ?? null });
}

export function aiCancel(requestId: string): Promise<boolean> {
  return invoke<boolean>('ai_cancel', { requestId });
}

export function aiStream(
  request: AiStreamRequest,
  onEvent: (event: AiStreamEvent) => void,
): { channel: Channel<AiStreamEvent>; promise: Promise<void> } {
  const channel = new Channel<AiStreamEvent>();
  channel.onmessage = onEvent;
  const promise = invoke<void>('ai_stream', { request, onEvent: channel });
  return { channel, promise };
}

export function aiLoadChatHistory(key: string): Promise<string | null> {
  return invoke<string | null>('ai_load_chat_history', { key });
}

export function aiSaveChatHistory(key: string, content: string): Promise<void> {
  return invoke<void>('ai_save_chat_history', { key, content });
}

export function aiClearChatHistory(key: string): Promise<void> {
  return invoke<void>('ai_clear_chat_history', { key });
}

/** Convert Tauri's rejection (object or string) into a readable message + code. */
export function parseApiError(error: unknown): { code: string; message: string } {
  if (error && typeof error === 'object') {
    const candidate = error as { code?: unknown; message?: unknown };
    const message = typeof candidate.message === 'string' ? candidate.message : null;
    const code = typeof candidate.code === 'string' ? candidate.code : 'ERROR';
    if (message) return { code, message };
  }
  if (typeof error === 'string') {
    try {
      return parseApiError(JSON.parse(error));
    } catch {
      return { code: 'ERROR', message: error };
    }
  }
  return { code: 'ERROR', message: '操作失败，请稍后重试。' };
}

export function errorMessage(error: unknown): string {
  return parseApiError(error).message;
}

export function wireMessage(message: AiWireMessage): AiWireMessage {
  return message;
}
