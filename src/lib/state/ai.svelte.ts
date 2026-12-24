import type {
  ChatMessage,
  Proposal,
  ProviderConfig,
  ProviderPreset,
  Protocol,
} from '../types';

/** A selection is captured from the active editor and kept only in memory. */
export interface AiSelectionContext {
  text: string;
  originalChars: number;
  lineCount: number;
  truncated: boolean;
}

export interface AiConversation {
  docId: string;
  messages: ChatMessage[];
  proposals: Proposal[];
  loaded: boolean;
  loading: boolean;
  draft: string;
  mode: 'ask' | 'edit';
  includeDocument: boolean;
  selection: AiSelectionContext | null;
  error: string | null;
}

export interface ActiveStream {
  requestId: string;
  docId: string;
  phase: 'connecting' | 'streaming' | 'tool';
  text: string;
  reasoning: string;
  cancelling: boolean;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    key: 'deepseek',
    name: 'DeepSeek',
    blurb: 'OpenAI 兼容接口，支持工具调用。',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    requiresKey: true,
    maxTokens: 4096,
  },
  {
    key: 'openai',
    name: 'OpenAI',
    blurb: 'OpenAI 官方 API，或兼容其协议的网关。',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4.1-mini',
    models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini', 'gpt-4o'],
    requiresKey: true,
    maxTokens: 4096,
  },
  {
    key: 'anthropic',
    name: 'Anthropic Claude',
    blurb: '使用 Anthropic Messages 协议。',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-sonnet-4-5',
    models: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-haiku-4-5'],
    requiresKey: true,
    maxTokens: 4096,
  },
  {
    key: 'ollama',
    name: 'Ollama · 本地模型',
    blurb: '完全离线运行，API Key 可留空。',
    protocol: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen3:8b',
    models: ['qwen3:8b', 'qwen3:4b', 'llama3.2:3b', 'deepseek-r1:7b'],
    requiresKey: false,
    maxTokens: 4096,
  },
];

const PROVIDERS_KEY = 'lorune.ai.providers.v1';
const ACTIVE_PROVIDER_KEY = 'lorune.ai.active.v1';

function storage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // The app remains usable without localStorage; settings simply reset on next launch.
  }
  return null;
}

function newProviderId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `provider-${crypto.randomUUID()}`;
  }
  return `provider-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function providerFromPreset(preset: ProviderPreset): ProviderConfig {
  return {
    id: newProviderId(),
    name: preset.name,
    protocol: preset.protocol,
    baseUrl: preset.baseUrl,
    model: preset.model,
    models: [...preset.models],
    maxTokens: preset.maxTokens ?? null,
    requiresKey: preset.requiresKey,
    supportsTools: true,
    preset: preset.key,
  };
}

export function defaultProviders(): ProviderConfig[] {
  const preset = PROVIDER_PRESETS[0];
  return [
    {
      id: 'deepseek-official',
      name: 'DeepSeek',
      protocol: preset.protocol,
      baseUrl: preset.baseUrl,
      model: preset.model,
      models: [...preset.models],
      maxTokens: preset.maxTokens ?? null,
      requiresKey: true,
      supportsTools: true,
      preset: preset.key,
    },
  ];
}

function parseProvider(raw: unknown): ProviderConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (
    typeof item.id !== 'string' ||
    !item.id.trim() ||
    typeof item.name !== 'string' ||
    typeof item.baseUrl !== 'string' ||
    typeof item.model !== 'string'
  ) {
    return null;
  }
  const protocol: Protocol = item.protocol === 'anthropic' ? 'anthropic' : 'openai';
  const numericMax = typeof item.maxTokens === 'number' ? item.maxTokens : null;
  const maxTokens =
    numericMax !== null && Number.isFinite(numericMax) && numericMax >= 1 && numericMax <= 100000
      ? Math.round(numericMax)
      : null;
  const models = Array.isArray(item.models)
    ? [...new Set(item.models.filter((id): id is string => typeof id === 'string').map((id) => id.trim()).filter(Boolean))].slice(0, 200)
    : undefined;
  return {
    id: item.id.trim(),
    name: item.name.trim() || '未命名配置',
    protocol,
    baseUrl: item.baseUrl.trim(),
    model: item.model.trim(),
    ...(models && models.length > 0 ? { models } : {}),
    maxTokens,
    requiresKey: typeof item.requiresKey === 'boolean' ? item.requiresKey : true,
    supportsTools: typeof item.supportsTools === 'boolean' ? item.supportsTools : true,
    preset: typeof item.preset === 'string' ? item.preset : undefined,
  };
}

function loadProviders(): ProviderConfig[] {
  const store = storage();
  if (!store) return defaultProviders();
  let raw: string | null = null;
  try {
    raw = store.getItem(PROVIDERS_KEY);
  } catch {
    return defaultProviders();
  }
  // No saved settings yet: first launch gets a ready-to-configure DeepSeek entry.
  if (raw === null) return defaultProviders();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return defaultProviders();
    const seen = new Set<string>();
    const result: ProviderConfig[] = [];
    for (const candidate of parsed) {
      const provider = parseProvider(candidate);
      if (provider && !seen.has(provider.id)) {
        seen.add(provider.id);
        result.push(provider);
      }
    }
    return result;
  } catch {
    return defaultProviders();
  }
}

function loadActiveProviderId(providers: ProviderConfig[]): string {
  const stored = storage()?.getItem(ACTIVE_PROVIDER_KEY) ?? '';
  if (stored && providers.some((provider) => provider.id === stored)) return stored;
  return providers[0]?.id ?? '';
}

class AiState {
  providers = $state<ProviderConfig[]>([]);
  activeProviderId = $state('');
  conversations = $state<Record<string, AiConversation>>({});
  activeStream = $state<ActiveStream | null>(null);
  /** Bumped by settings after keyring writes so panels can re-check whether a key exists. */
  keyVersion = $state(0);

  constructor() {
    this.providers = loadProviders();
    this.activeProviderId = loadActiveProviderId(this.providers);
  }

  get activeProvider(): ProviderConfig | null {
    return this.providers.find((provider) => provider.id === this.activeProviderId) ?? null;
  }

  providerById(id: string): ProviderConfig | null {
    return this.providers.find((provider) => provider.id === id) ?? null;
  }

  private persistProviders(): void {
    try {
      storage()?.setItem(PROVIDERS_KEY, JSON.stringify(this.providers));
    } catch {
      // Storage quota errors are non-fatal; the active session still holds the config.
    }
  }

  setActiveProvider(id: string): void {
    if (!this.providers.some((provider) => provider.id === id)) return;
    this.activeProviderId = id;
    try {
      storage()?.setItem(ACTIVE_PROVIDER_KEY, id);
    } catch {
      // Ignore storage failures; the selection is still active for this session.
    }
  }

  /** Switches the model used by the active provider without changing services. */
  setActiveModel(model: string): void {
    const provider = this.activeProvider;
    const next = model.trim();
    if (!provider || !next || provider.model === next) return;
    provider.model = next;
    this.persistProviders();
  }

  /** Remembers a discovered model list so the picker survives closing settings. */
  rememberModels(id: string, models: string[]): void {
    const provider = this.providerById(id);
    if (!provider) return;
    const clean = [
      ...new Set(
        models
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ].slice(0, 200);
    if (clean.length === 0) return;
    provider.models = clean;
    this.persistProviders();
  }

  notifyKeysChanged(): void {
    this.keyVersion += 1;
  }

  saveProvider(config: ProviderConfig): void {
    const index = this.providers.findIndex((provider) => provider.id === config.id);
    if (index >= 0) this.providers[index] = config;
    else this.providers.push(config);
    this.persistProviders();
  }

  removeProvider(id: string): void {
    this.providers = this.providers.filter((provider) => provider.id !== id);
    if (this.activeProviderId === id) {
      this.activeProviderId = this.providers[0]?.id ?? '';
      try {
        storage()?.setItem(ACTIVE_PROVIDER_KEY, this.activeProviderId);
      } catch {
        // Ignore storage failures.
      }
    }
    this.persistProviders();
  }

  /** Creates a conversation shell synchronously; history is loaded by the agent. */
  ensureConversation(docId: string): AiConversation {
    if (!this.conversations[docId]) {
      this.conversations[docId] = {
        docId,
        messages: [],
        proposals: [],
        loaded: false,
        loading: false,
        draft: '',
        mode: 'ask',
        includeDocument: true,
        selection: null,
        error: null,
      };
    }
    // Re-read through the state proxy so callers mutate a reactive object.
    return this.conversations[docId]!;
  }

  isStreaming(docId?: string): boolean {
    if (!this.activeStream) return false;
    return docId === undefined || this.activeStream.docId === docId;
  }
}

export const ai = new AiState();
