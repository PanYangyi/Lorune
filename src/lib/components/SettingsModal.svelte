<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { app } from '../state/app.svelte';
  import { ai, PROVIDER_PRESETS, providerFromPreset } from '../state/ai.svelte';
  import {
    aiDeleteApiKey,
    aiHasApiKey,
    aiListModels,
    aiSetApiKey,
    aiTestConnection,
    errorMessage,
    providerRef,
  } from '../api';
  import type {
    ConnectionTestResult,
    Protocol,
    ProviderConfig,
    ProviderPreset,
    ThemeName,
  } from '../types';
  import Icon from './Icon.svelte';
  import BrandMark from './BrandMark.svelte';

  interface ProviderDraft {
    name: string;
    protocol: Protocol;
    baseUrl: string;
    model: string;
    maxTokens: string;
    requiresKey: boolean;
    supportsTools: boolean;
    preset?: string;
  }

  const CUSTOM_PRESET: ProviderPreset = {
    key: 'custom',
    name: '自定义服务',
    blurb: '接入任意 OpenAI 兼容或 Anthropic 接口。',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: '',
    models: [],
    requiresKey: true,
    maxTokens: 4096,
  };

  const presetChoices: ProviderPreset[] = [...PROVIDER_PRESETS, CUSTOM_PRESET];

  const themeChoices: { value: ThemeName; label: string; hint: string; icon: 'sun' | 'moon' | 'monitor' }[] = [
    { value: 'light', label: '浅色', hint: '白底黑字', icon: 'sun' },
    { value: 'dark', label: '深色', hint: '深底浅字', icon: 'moon' },
    { value: 'system', label: '跟随系统', hint: '自动切换', icon: 'monitor' },
  ];

  let dialogCard: HTMLDivElement | undefined = $state();
  let chosenId = $state(ai.activeProviderId || ai.providers[0]?.id || '');
  let draft: ProviderDraft | null = $state(null);
  let formError: string | null = $state(null);
  let addOpen = $state(false);
  let keyInput = $state('');
  let showKey = $state(false);
  let keyPresent: boolean | null = $state(null);
  let keyBusy = $state(false);
  let keyError: string | null = $state(null);
  let keyRemoveArmed = $state(false);
  let deleteArmed = $state(false);
  let testBusy = $state(false);
  let testResult: { ok: boolean; message: string } | null = $state(null);
  let fetchingModels = $state(false);
  let modelOptions: string[] = $state([]);

  const tab = $derived(app.settingsTab);
  const selectedProvider = $derived(ai.providers.find((provider) => provider.id === chosenId) ?? null);
  const hasUnsavedChanges = $derived.by(() => {
    if (!draft || !selectedProvider) return false;
    return (
      draft.name !== selectedProvider.name ||
      draft.protocol !== selectedProvider.protocol ||
      draft.baseUrl !== selectedProvider.baseUrl ||
      draft.model !== selectedProvider.model ||
      draft.maxTokens !== (selectedProvider.maxTokens?.toString() ?? '') ||
      draft.requiresKey !== selectedProvider.requiresKey ||
      draft.supportsTools !== selectedProvider.supportsTools
    );
  });

  onMount(() => {
    void Promise.resolve().then(() => dialogCard?.focus());
  });

  // Re-seed the form whenever the chosen provider changes. Don't depend on the
  // providers array here, otherwise saving the form would wipe test results.
  $effect(() => {
    const id = chosenId;
    const provider = untrack(() => ai.providers.find((item) => item.id === id) ?? null);
    formError = null;
    testResult = null;
    keyError = null;
    keyInput = '';
    showKey = false;
    keyPresent = null;
    keyRemoveArmed = false;
    deleteArmed = false;
    modelOptions = modelOptionsFor(provider);
    addOpen = false;
    draft = provider ? makeDraft(provider) : null;
    if (provider) void probeKey(id);
  });

  function makeDraft(provider: ProviderConfig): ProviderDraft {
    return {
      name: provider.name,
      protocol: provider.protocol,
      baseUrl: provider.baseUrl,
      model: provider.model,
      maxTokens: provider.maxTokens?.toString() ?? '',
      requiresKey: provider.requiresKey,
      supportsTools: provider.supportsTools,
      preset: provider.preset,
    };
  }

  async function probeKey(id: string): Promise<void> {
    try {
      const present = await aiHasApiKey(id);
      if (chosenId === id) keyPresent = present;
    } catch {
      if (chosenId === id) keyPresent = null;
    }
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    if (addOpen) {
      addOpen = false;
      return;
    }
    event.preventDefault();
    app.closeSettings();
  }

  function uniqueName(base: string): string {
    const names = new Set(ai.providers.map((provider) => provider.name));
    if (!names.has(base)) return base;
    let suffix = 2;
    while (names.has(`${base} ${suffix}`)) suffix += 1;
    return `${base} ${suffix}`;
  }

  function addPreset(preset: ProviderPreset): void {
    const config = providerFromPreset(preset);
    config.name = uniqueName(preset.name);
    ai.saveProvider(config);
    chosenId = config.id;
    app.toast('success', `已添加「${config.name}」，按需填写并保存。`);
  }

  function selectProvider(id: string): void {
    if (id === chosenId) return;
    chosenId = id;
    addOpen = false;
  }

  function resetDraft(): void {
    if (!selectedProvider) return;
    draft = makeDraft(selectedProvider);
    formError = null;
    testResult = null;
  }

  /**
   * Builds a provider from the form. A model can be omitted for listing models,
   * because discovering names is the point of that request; saving still requires it.
   */
  function configFromDraft(requireModel: boolean): ProviderConfig | null {
    if (!draft || !chosenId) {
      formError = '请先添加或选择一个 AI 服务。';
      return null;
    }
    const name = draft.name.trim();
    const baseUrl = draft.baseUrl.trim();
    const model = draft.model.trim();
    const problems: string[] = [];
    if (!name) problems.push('请填写显示名称');
    if (!baseUrl) {
      problems.push('请填写接口地址');
    } else {
      try {
        const parsed = new URL(baseUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          problems.push('接口地址需以 http:// 或 https:// 开头');
        }
      } catch {
        problems.push('接口地址不是有效的 URL');
      }
    }
    if (requireModel && !model) problems.push('请填写模型名称');
    let maxTokens: number | null = null;
    if (draft.maxTokens.trim()) {
      const parsed = Number(draft.maxTokens.trim());
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100000) {
        problems.push('最大输出长度需为 1–100000 的整数');
      } else {
        maxTokens = parsed;
      }
    }
    if (problems.length > 0) {
      formError = `${problems.join('；')}。`;
      return null;
    }
    formError = null;
    return {
      id: chosenId,
      name,
      protocol: draft.protocol,
      baseUrl,
      model,
      ...(modelOptions.length > 0
        ? { models: [...modelOptions] }
        : selectedProvider?.models?.length
          ? { models: [...selectedProvider.models] }
          : {}),
      maxTokens,
      requiresKey: draft.requiresKey,
      supportsTools: draft.supportsTools,
      preset: draft.preset,
    };
  }

  function commitProvider(config: ProviderConfig, makeActive: boolean): void {
    ai.saveProvider(config);
    if (makeActive) ai.setActiveProvider(config.id);
    ai.notifyKeysChanged();
    if (makeActive) app.toast('success', 'AI 服务已保存并设为当前服务');
    else app.toast('success', 'AI 服务设置已保存');
  }

  function saveSelected(): void {
    const config = configFromDraft(true);
    if (config) commitProvider(config, false);
  }

  function activateSelected(): void {
    const config = configFromDraft(true);
    if (!config) return;
    commitProvider(config, true);
  }

  async function saveKey(): Promise<void> {
    const value = keyInput.trim();
    if (!value || !chosenId) return;
    keyBusy = true;
    keyError = null;
    try {
      await aiSetApiKey(chosenId, value);
      keyInput = '';
      showKey = false;
      keyPresent = true;
      keyRemoveArmed = false;
      ai.notifyKeysChanged();
      app.toast('success', 'API Key 已保存到本机系统钥匙串');
    } catch (error) {
      keyError = errorMessage(error);
    } finally {
      keyBusy = false;
    }
  }

  async function removeKey(): Promise<void> {
    if (!chosenId) return;
    keyBusy = true;
    keyError = null;
    try {
      await aiDeleteApiKey(chosenId);
      keyPresent = false;
      keyRemoveArmed = false;
      ai.notifyKeysChanged();
      app.toast('info', '已移除保存的 API Key');
    } catch (error) {
      keyError = errorMessage(error);
    } finally {
      keyBusy = false;
    }
  }

  async function testConnection(): Promise<void> {
    const config = configFromDraft(false);
    if (!config || testBusy) return;
    testBusy = true;
    testResult = null;
    try {
      const result: ConnectionTestResult = await aiTestConnection(
        providerRef(config),
        keyInput.trim() || undefined,
      );
      if (result.models.length > 0) {
        applyModelCatalog(result.models.map((model) => model.id));
      }
      testResult = {
        ok: result.ok,
        message: result.ok ? `${result.message} · ${result.latencyMs} ms` : result.message,
      };
    } catch (error) {
      testResult = { ok: false, message: errorMessage(error) };
    } finally {
      testBusy = false;
    }
  }

  async function fetchModels(): Promise<void> {
    const config = configFromDraft(false);
    if (!config || fetchingModels) return;
    fetchingModels = true;
    formError = null;
    try {
      const models = await aiListModels(providerRef(config), keyInput.trim() || undefined);
      const found = applyModelCatalog(models.map((model) => model.id));
      app.toast(
        found.length > 0 ? 'success' : 'info',
        found.length > 0 ? `已找到 ${found.length} 个可用模型` : '接口返回了空模型列表，可手动填写模型名。',
      );
    } catch (error) {
      formError = `获取模型失败：${errorMessage(error)}`;
    } finally {
      fetchingModels = false;
    }
  }

  function uniqueModelIds(ids: string[]): string[] {
    return [...new Set(ids.filter((id) => id.trim()).map((id) => id.trim()))].sort((a, b) => a.localeCompare(b));
  }

  /** Preset defaults are shown until a real /models response replaces them. */
  function modelOptionsFor(provider: ProviderConfig | null): string[] {
    if (!provider) return [];
    const preset = PROVIDER_PRESETS.find((item) => item.key === provider.preset)?.models ?? [];
    const models = provider.models?.length ? provider.models : preset;
    return uniqueModelIds([...models, provider.model]);
  }

  function applyModelCatalog(ids: string[]): string[] {
    const next = uniqueModelIds(ids);
    if (next.length > 0) {
      modelOptions = next;
      ai.rememberModels(chosenId, next);
    }
    return next;
  }

  function chooseModel(id: string): void {
    if (!draft) return;
    draft.model = id;
    formError = null;
  }

  async function deleteSelected(): Promise<void> {
    if (!selectedProvider) return;
    if (!deleteArmed) {
      deleteArmed = true;
      return;
    }
    const id = selectedProvider.id;
    const name = selectedProvider.name;
    deleteArmed = false;
    try {
      await aiDeleteApiKey(id);
      ai.removeProvider(id);
      ai.notifyKeysChanged();
      chosenId = ai.providers[0]?.id ?? '';
      app.toast('info', `已删除「${name}」及其保存的密钥`);
    } catch (error) {
      app.toast('error', `删除失败：${errorMessage(error)}`);
    }
  }

  function bumpFont(delta: number): void {
    app.updatePreferences({ fontSize: Math.min(24, Math.max(14, app.preferences.fontSize + delta)) });
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="settings-layer">
  <button class="settings-scrim" type="button" aria-label="关闭设置" onclick={() => app.closeSettings()}></button>
  <div
    class="settings-card"
    role="dialog"
    aria-modal="true"
    aria-labelledby="settings-title"
    tabindex="-1"
    bind:this={dialogCard}
  >
    <header class="settings-header">
      <div class="settings-title">
        <span class="title-emblem"><Icon name="sliders" size={17} /></span>
        <div>
          <h2 id="settings-title">设置</h2>
          <p>调整外观、阅读与写作选项。</p>
        </div>
      </div>
      <button class="icon-btn" type="button" aria-label="关闭设置" onclick={() => app.closeSettings()}>
        <Icon name="x" size={17} />
      </button>
    </header>

    <div class="settings-tabs" role="tablist" aria-label="设置分类">
      <button
        class="settings-tab"
        class:active={tab === 'general'}
        type="button"
        role="tab"
        aria-selected={tab === 'general'}
        onclick={() => (app.settingsTab = 'general')}
      >
        <Icon name="sliders" size={14} /> 通用
      </button>
      <button
        class="settings-tab"
        class:active={tab === 'ai'}
        type="button"
        role="tab"
        aria-selected={tab === 'ai'}
        onclick={() => (app.settingsTab = 'ai')}
      >
        <Icon name="sparkles" size={14} /> AI 服务
      </button>
    </div>

    <div class="settings-body">
      {#if tab === 'general'}
        <div class="general-settings">
          <section class="setting-section">
            <div class="section-heading">
              <div>
                <h3>外观</h3>
                <p>选择界面的明暗。</p>
              </div>
            </div>
            <div class="theme-grid" role="group" aria-label="主题">
              {#each themeChoices as choice (choice.value)}
                <button
                  class="theme-option"
                  class:active={app.preferences.theme === choice.value}
                  type="button"
                  aria-pressed={app.preferences.theme === choice.value}
                  onclick={() => app.updatePreferences({ theme: choice.value })}
                >
                  <span class="theme-swatch {choice.value}" aria-hidden="true">
                    <span class="swatch-bar"></span>
                    <span class="swatch-line"></span>
                    <span class="swatch-line short"></span>
                  </span>
                  <span class="theme-text">
                    <span class="theme-name">
                      <Icon name={choice.icon} size={14} /> {choice.label}
                    </span>
                    <span class="theme-hint">{choice.hint}</span>
                  </span>
                  {#if app.preferences.theme === choice.value}
                    <span class="choice-check"><Icon name="check" size={12} /></span>
                  {/if}
                </button>
              {/each}
            </div>
          </section>

          <section class="setting-section">
            <div class="section-heading">
              <div>
                <h3>阅读与书写</h3>
                <p>字号与行宽会同时作用于写作和阅读视图。</p>
              </div>
            </div>
            <div class="setting-row font-row">
              <div class="setting-copy">
                <label for="font-size">正文字号</label>
                <p>编辑器和阅读视图会一起变化。</p>
              </div>
              <div class="font-controls">
                <button class="font-step" type="button" aria-label="减小字号" disabled={app.preferences.fontSize <= 14} onclick={() => bumpFont(-1)}>A<span>−</span></button>
                <input
                  id="font-size"
                  type="range"
                  min="14"
                  max="24"
                  step="1"
                  value={app.preferences.fontSize}
                  oninput={(event) => app.updatePreferences({ fontSize: Number(event.currentTarget.value) })}
                />
                <button class="font-step" type="button" aria-label="增大字号" disabled={app.preferences.fontSize >= 24} onclick={() => bumpFont(1)}>A<span>＋</span></button>
                <output class="font-value" for="font-size">{app.preferences.fontSize} px</output>
              </div>
            </div>
            <div class="font-preview" style="font-size: {app.preferences.fontSize}px">
              写下来，就是让想法有迹可循。
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <span class="row-label">行宽</span>
                <p>专注长文时，窄一些更好读。</p>
              </div>
              <div class="segmented" role="group" aria-label="行宽">
                <button
                  class="segment"
                  class:active={app.preferences.measure === 'comfortable'}
                  type="button"
                  aria-pressed={app.preferences.measure === 'comfortable'}
                  onclick={() => app.updatePreferences({ measure: 'comfortable' })}
                >舒适</button>
                <button
                  class="segment"
                  class:active={app.preferences.measure === 'wide'}
                  type="button"
                  aria-pressed={app.preferences.measure === 'wide'}
                  onclick={() => app.updatePreferences({ measure: 'wide' })}
                >宽阔</button>
              </div>
            </div>
          </section>

          <section class="setting-section">
            <div class="setting-row">
              <div class="setting-copy">
                <span class="row-label">自动保存</span>
                <p>停顿片刻后写回磁盘；关闭后请用 ⌘ / Ctrl + S 手动保存。</p>
              </div>
              <button
                class="switch"
                class:on={app.preferences.autoSave}
                type="button"
                role="switch"
                aria-checked={app.preferences.autoSave}
                aria-label="自动保存"
                onclick={() => app.updatePreferences({ autoSave: !app.preferences.autoSave })}
              >
                <span></span>
              </button>
            </div>
            <div class="inline-note">
              <Icon name="shield" size={14} />
              <span>文档始终是普通文件，留在你选择的本地文件夹里，不经过任何云端服务。</span>
            </div>
          </section>

          <section class="setting-section">
            <div class="section-heading">
              <div>
                <h3>快捷键</h3>
                <p>少动鼠标，多写两句。</p>
              </div>
            </div>
            <div class="shortcut-grid">
              <div><span>保存当前文档</span><kbd>⌘ / Ctrl + S</kbd></div>
              <div><span>新建文件</span><kbd>⌘ / Ctrl + N</kbd></div>
              <div><span>切换写作 / 阅读</span><kbd>⌘ / Ctrl + E</kbd></div>
              <div><span>专注模式</span><kbd>⌘ / Ctrl + Shift + F</kbd></div>
              <div><span>显示 / 隐藏 AI 助手</span><kbd>⌘ / Ctrl + J</kbd></div>
              <div><span>显示 / 隐藏侧栏</span><kbd>⌘ / Ctrl + B</kbd></div>
              <div><span>整理当前 Markdown</span><kbd>Shift + Alt + F</kbd></div>
              <div><span>设置</span><kbd>⌘ / Ctrl + ,</kbd></div>
            </div>
          </section>

          <div class="about-line">
            <BrandMark size={16} />
            <span class="about-mark">lorune</span>
            <span>v0.1.0 · 轻量、离线优先的本地 Markdown 编辑器</span>
          </div>
        </div>
      {:else}
        <div class="ai-settings">
          <aside class="provider-column">
            <div class="provider-column-head">
              <div>
                <h3>AI 服务</h3>
                <p>模型由你选择，密钥留在本机。</p>
              </div>
            </div>
            <div class="provider-list">
              {#each ai.providers as item (item.id)}
                <button
                  class="provider-item"
                  class:selected={item.id === chosenId}
                  type="button"
                  aria-pressed={item.id === chosenId}
                  onclick={() => selectProvider(item.id)}
                >
                  <span class="provider-letter">{item.name.trim().slice(0, 1).toUpperCase() || 'A'}</span>
                  <span class="provider-item-text">
                    <span class="provider-item-name">{item.name}</span>
                    <span class="provider-item-model">{item.model || '未设置模型'}</span>
                  </span>
                  {#if item.id === ai.activeProviderId}
                    <span class="active-dot" title="当前服务" aria-label="当前服务"></span>
                  {/if}
                </button>
              {:else}
                <div class="no-provider">还没有服务。从下面添加一个预设吧。</div>
              {/each}
            </div>
            <button class="add-provider-button" type="button" onclick={() => (addOpen = !addOpen)}>
              <Icon name="plus" size={14} /> 添加服务
            </button>
            {#if addOpen}
              <div class="add-menu">
                {#each presetChoices as preset (preset.key)}
                  <button class="add-option" type="button" onclick={() => addPreset(preset)}>
                    <span>
                      <strong>{preset.name}</strong>
                      <small>{preset.blurb}</small>
                    </span>
                    <Icon name="plus" size={13} />
                  </button>
                {/each}
              </div>
            {/if}
            <p class="provider-column-note">
              支持 OpenAI 兼容接口与 Anthropic Messages 协议。Ollama 等本地模型可完全离线使用。
            </p>
          </aside>

          <section class="provider-editor">
            {#if draft && selectedProvider}
              <div class="editor-heading">
                <div>
                  <div class="editor-kicker">
                    {selectedProvider.id === ai.activeProviderId ? '当前服务' : 'AI 服务配置'}
                    {#if hasUnsavedChanges}<span class="unsaved"><span></span>未保存的修改</span>{/if}
                  </div>
                  <h3>{draft.name || '未命名服务'}</h3>
                </div>
                <div class="editor-heading-actions">
                  {#if selectedProvider.id === ai.activeProviderId}
                    <span class="current-badge"><Icon name="check-circle" size={13} />正在使用</span>
                  {:else}
                    <button class="btn btn-secondary btn-sm" type="button" onclick={activateSelected}>
                      设为当前服务
                    </button>
                  {/if}
                </div>
              </div>

              {#if formError}
                <div class="form-error" role="alert"><Icon name="alert-triangle" size={14} /><span>{formError}</span></div>
              {/if}

              <div class="form-grid">
                <div class="form-field full">
                  <label for="provider-name">显示名称</label>
                  <input id="provider-name" type="text" bind:value={draft.name} placeholder="例如：DeepSeek · 工作" autocomplete="off" />
                </div>

                <div class="form-field">
                  <label for="provider-protocol">接口协议</label>
                  <div class="select-wrap">
                    <select id="provider-protocol" bind:value={draft.protocol}>
                      <option value="openai">OpenAI 兼容</option>
                      <option value="anthropic">Anthropic Messages</option>
                    </select>
                    <Icon name="chevron-down" size={13} />
                  </div>
                </div>

                <div class="form-field">
                  <label for="provider-model">模型</label>
                  <input
                    id="provider-model"
                    type="text"
                    bind:value={draft.model}
                    list="lorune-model-options"
                    placeholder="模型 ID，例如 deepseek-chat"
                    autocomplete="off"
                    spellcheck="false"
                  />
                  <datalist id="lorune-model-options">
                    {#each modelOptions as model (model)}
                      <option value={model}></option>
                    {/each}
                  </datalist>
                </div>

                <div class="form-field full">
                  <label for="provider-base-url">接口地址</label>
                  <input
                    id="provider-base-url"
                    type="url"
                    bind:value={draft.baseUrl}
                    placeholder="https://api.example.com/v1"
                    autocomplete="off"
                    spellcheck="false"
                  />
                  <span class="field-hint">OpenAI 兼容服务通常以 <code>/v1</code> 结尾，最终地址取决于你的服务商。</span>
                </div>

                <div class="form-field">
                  <label for="provider-max-tokens">最大输出长度 <span class="optional">可选</span></label>
                  <input id="provider-max-tokens" type="number" min="1" max="100000" step="1" bind:value={draft.maxTokens} placeholder="留空交给服务默认值" />
                </div>

                <div class="form-field actions-field">
                  <span class="field-label">模型列表</span>
                  <div class="model-actions">
                    <button class="btn btn-secondary btn-sm" type="button" disabled={fetchingModels || testBusy} onclick={() => void fetchModels()}>
                      <Icon name="refresh" size={13} /> {fetchingModels ? '获取中…' : '获取模型'}
                    </button>
                    <button class="btn btn-secondary btn-sm" type="button" disabled={testBusy || fetchingModels} onclick={() => void testConnection()}>
                      <Icon name="link" size={13} /> {testBusy ? '测试中…' : '测试连接'}
                    </button>
                  </div>
                </div>
              </div>

              {#if testResult}
                <div class="test-result" class:success={testResult.ok} class:failure={!testResult.ok} role="status">
                  <Icon name={testResult.ok ? 'check-circle' : 'alert-triangle'} size={14} />
                  <span>{testResult.message}</span>
                </div>
              {/if}

              {#if modelOptions.length > 0}
                <div class="model-catalog" aria-label="可用模型">
                  <div class="model-catalog-head">
                    <span class="model-catalog-title">
                      可用模型
                      <span class="model-catalog-count">{modelOptions.length}</span>
                    </span>
                    <span class="field-hint">点击即可选用；也可以在「模型」中直接填写其它 ID。</span>
                  </div>
                  <div class="model-catalog-list" role="listbox" aria-label="可用模型">
                    {#each modelOptions as modelId (modelId)}
                      <button
                        type="button"
                        class="model-catalog-item"
                        class:selected={draft.model.trim() === modelId}
                        role="option"
                        aria-selected={draft.model.trim() === modelId}
                        onclick={() => chooseModel(modelId)}
                      >
                        <span class="model-catalog-check" aria-hidden="true">
                          {#if draft.model.trim() === modelId}<Icon name="check" size={11} />{/if}
                        </span>
                        <span class="model-catalog-name">{modelId}</span>
                        {#if draft.model.trim() === modelId}<span class="model-catalog-now">当前</span>{/if}
                      </button>
                    {/each}
                  </div>
                </div>
              {:else}
                <p class="model-catalog-empty">点「获取模型」后，可用模型会列在这里；也可以直接填写模型 ID。</p>
              {/if}

              <div class="toggle-list">
                <div class="toggle-row">
                  <div>
                    <strong>需要 API Key</strong>
                    <p>关闭后，密钥区域变为可选项，适合本机或内网服务。</p>
                  </div>
                  <button
                    class="switch"
                    class:on={draft.requiresKey}
                    type="button"
                    role="switch"
                    aria-checked={draft.requiresKey}
                    aria-label="需要 API Key"
                    onclick={() => {
                      if (draft) draft.requiresKey = !draft.requiresKey;
                    }}
                  >
                    <span></span>
                  </button>
                </div>
                <div class="toggle-row">
                  <div>
                    <strong>允许 AI 提议改稿</strong>
                    <p>开启工具调用后，改稿模式会提出修改建议，由你点击「应用」才会写入。部分本地模型并不支持。</p>
                  </div>
                  <button
                    class="switch"
                    class:on={draft.supportsTools}
                    type="button"
                    role="switch"
                    aria-checked={draft.supportsTools}
                    aria-label="允许 AI 提议改稿"
                    onclick={() => {
                      if (draft) draft.supportsTools = !draft.supportsTools;
                    }}
                  >
                    <span></span>
                  </button>
                </div>
              </div>

              <div class="key-section">
                <div class="key-heading">
                  <div>
                    <h4>API Key</h4>
                    <p>
                      {#if keyPresent === true}
                        <span class="key-saved"><Icon name="check-circle" size={13} />已保存在本机系统钥匙串</span>
                      {:else if keyPresent === false}
                        还没有保存密钥{!draft.requiresKey ? '（也可留空）' : ''}。
                      {:else}
                        正在检查本机密钥状态…
                      {/if}
                    </p>
                  </div>
                  <span class="keyring-note"><Icon name="lock" size={12} /> 不写入文档或配置</span>
                </div>
                <div class="key-input-row">
                  <div class="key-input-wrap">
                    <input
                      id="provider-api-key"
                      type={showKey ? 'text' : 'password'}
                      bind:value={keyInput}
                      placeholder={keyPresent ? '输入新密钥可替换已保存的密钥' : 'sk-…'}
                      autocomplete="new-password"
                      spellcheck="false"
                      aria-label="API Key"
                    />
                    <button
                      class="key-reveal"
                      type="button"
                      aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                      title={showKey ? '隐藏密钥' : '显示密钥'}
                      onclick={() => (showKey = !showKey)}
                    >
                      <Icon name="eye" size={15} />
                    </button>
                  </div>
                  <button class="btn btn-primary btn-sm" type="button" disabled={keyBusy || !keyInput.trim()} onclick={() => void saveKey()}>
                    {keyBusy ? '保存中…' : '保存密钥'}
                  </button>
                </div>
                {#if keyPresent === true}
                  <div class="key-actions">
                    {#if keyRemoveArmed}
                      <span>确定从钥匙串移除？</span>
                      <button class="btn btn-danger btn-sm" type="button" disabled={keyBusy} onclick={() => void removeKey()}>移除</button>
                      <button class="btn btn-ghost btn-sm" type="button" onclick={() => (keyRemoveArmed = false)}>取消</button>
                    {:else}
                      <button class="text-button" type="button" onclick={() => (keyRemoveArmed = true)}>移除已保存的密钥</button>
                    {/if}
                  </div>
                {/if}
                {#if keyError}
                  <div class="key-error" role="alert"><Icon name="alert-triangle" size={13} /><span>{keyError}</span></div>
                {/if}
                <p class="key-help">
                  测试连接或获取模型时，会临时使用输入框里的新密钥；点击「保存密钥」后才会写入系统钥匙串，输入框和对话内容里都不会回显已保存的密钥。
                </p>
              </div>

              <div class="editor-actions">
                {#if hasUnsavedChanges}
                  <button class="btn btn-ghost btn-sm" type="button" onclick={resetDraft}>还原修改</button>
                {/if}
                <span class="actions-spacer"></span>
                <button class="btn btn-primary btn-sm" type="button" disabled={!hasUnsavedChanges} onclick={saveSelected}>
                  <Icon name="save" size={13} /> 保存设置
                </button>
              </div>

              <div class="danger-zone">
                {#if deleteArmed}
                  <span>删除「{selectedProvider.name}」及其保存的密钥？</span>
                  <button class="btn btn-danger btn-sm" type="button" onclick={() => void deleteSelected()}>确认删除</button>
                  <button class="btn btn-ghost btn-sm" type="button" onclick={() => (deleteArmed = false)}>取消</button>
                {:else}
                  <button class="danger-link" type="button" onclick={() => (deleteArmed = true)}>
                    <Icon name="trash" size={12} /> 删除这个服务
                  </button>
                {/if}
              </div>
            {:else}
              <div class="no-selection">
                <span><Icon name="sparkles" size={24} /></span>
                <h3>还没有选择 AI 服务</h3>
                <p>从左侧「添加服务」开始，接入 DeepSeek、OpenAI、Claude 或本机 Ollama。</p>
              </div>
            {/if}
          </section>
        </div>
      {/if}
    </div>

    <footer class="settings-footer">
      <span><Icon name="lock" size={12} /> 设置与密钥只保存本机</span>
      <button class="btn btn-secondary btn-sm" type="button" onclick={() => app.closeSettings()}>完成</button>
    </footer>
  </div>
</div>

<style>
  .settings-layer {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }

  .settings-scrim {
    position: absolute;
    inset: 0;
    padding: 0;
    border: 0;
    background: rgba(26, 23, 17, 0.42);
    backdrop-filter: blur(5px);
    cursor: default;
    animation: fade-in 0.18s ease both;
  }

  :root[data-theme='dark'] .settings-scrim {
    background: rgba(0, 0, 0, 0.58);
  }

  .settings-card {
    position: relative;
    display: flex;
    flex-direction: column;
    width: min(890px, calc(100vw - 44px));
    height: min(740px, calc(100vh - 48px));
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 16px;
    background: var(--bg-elev);
    color: var(--text);
    box-shadow: var(--shadow);
    outline: none;
    animation: rise-in 0.24s var(--ease) both;
  }

  .settings-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    padding: 18px 20px 11px 22px;
  }

  .settings-title {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .title-emblem {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 35px;
    height: 35px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--accent-soft);
    color: var(--accent-strong);
  }

  .settings-title h2 {
    margin: 0;
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 20px;
    font-weight: 650;
    line-height: 1.3;
  }

  .settings-title p {
    margin: 3px 0 0;
    color: var(--text-muted);
    font-size: 11px;
  }

  .settings-tabs {
    display: flex;
    align-items: center;
    gap: 3px;
    padding: 2px 22px 0;
    border-bottom: 1px solid var(--border);
  }

  .settings-tab {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 35px;
    padding: 0 10px;
    border: 0;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 12px;
    font-weight: 550;
    cursor: pointer;
  }

  .settings-tab::after {
    content: '';
    position: absolute;
    right: 8px;
    bottom: -1px;
    left: 8px;
    height: 2px;
    border-radius: 2px 2px 0 0;
    background: transparent;
  }

  .settings-tab:hover {
    color: var(--text);
  }

  .settings-tab.active {
    color: var(--accent-strong);
  }

  .settings-tab.active::after {
    background: var(--accent);
  }

  .settings-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 22px 26px 24px;
  }

  .general-settings {
    display: flex;
    flex-direction: column;
    gap: 20px;
    max-width: 700px;
    margin: 0 auto;
  }

  .setting-section {
    padding-bottom: 19px;
    border-bottom: 1px solid var(--border);
  }

  .setting-section:last-of-type {
    border-bottom: 0;
    padding-bottom: 3px;
  }

  .section-heading {
    margin-bottom: 11px;
  }

  .section-heading h3,
  .provider-column-head h3 {
    margin: 0;
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 15px;
    font-weight: 650;
  }

  .section-heading p,
  .provider-column-head p {
    margin: 4px 0 0;
    color: var(--text-muted);
    font-size: 11px;
    line-height: 1.5;
  }

  .theme-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 9px;
  }

  .theme-option {
    position: relative;
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    padding: 8px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 0.16s ease,
      background 0.16s ease,
      box-shadow 0.16s ease;
  }

  .theme-option:hover {
    border-color: var(--border-strong);
    background: var(--surface-raised);
  }

  .theme-option.active {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent-soft) 48%, var(--surface-raised));
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 30%, transparent);
  }

  .theme-swatch {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 4px;
    width: 44px;
    height: 37px;
    padding: 8px 7px;
    overflow: hidden;
    border: 1px solid #cfcfcf;
    border-radius: 6px;
    background: #ffffff;
    box-shadow: 0 2px 5px rgba(0, 0, 0, 0.08);
  }

  .theme-swatch.dark {
    border-color: #454545;
    background: #1a1a1a;
  }

  .theme-swatch.system {
    background: linear-gradient(108deg, #ffffff 0 54%, #1a1a1a 54% 100%);
  }

  .swatch-bar {
    display: block;
    width: 60%;
    height: 4px;
    border-radius: 2px;
    background: #222222;
  }

  .theme-swatch.dark .swatch-bar,
  .theme-swatch.system .swatch-bar {
    background: #e6e6e6;
  }

  .swatch-line {
    display: block;
    width: 100%;
    height: 2px;
    border-radius: 1px;
    background: #999999;
  }

  .swatch-line.short {
    width: 68%;
    margin-top: 1px;
    background: #c4c4c4;
  }

  .theme-swatch.dark .swatch-line {
    background: #7d7d7d;
  }

  .theme-text {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .theme-name {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--text);
    font-size: 11.5px;
    font-weight: 600;
    white-space: nowrap;
  }

  .theme-hint {
    color: var(--text-faint);
    font-size: 9.5px;
    white-space: nowrap;
  }

  .choice-check {
    position: absolute;
    top: 6px;
    right: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--accent-contrast);
  }

  .setting-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18px;
    padding: 9px 0;
  }

  .font-row {
    align-items: flex-end;
  }

  .setting-copy {
    min-width: 0;
  }

  .setting-copy label,
  .row-label {
    color: var(--text);
    font-size: 12px;
    font-weight: 600;
  }

  .setting-copy p {
    margin: 3px 0 0;
    color: var(--text-muted);
    font-size: 10.5px;
    line-height: 1.5;
  }

  .font-controls {
    display: flex;
    align-items: center;
    flex: none;
    gap: 7px;
  }

  .font-step {
    display: inline-flex;
    align-items: baseline;
    justify-content: center;
    gap: 1px;
    width: 29px;
    height: 27px;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--field-bg);
    color: var(--text);
    font-family: var(--font-serif);
    font-size: 11px;
    cursor: pointer;
  }

  .font-step span {
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: 9px;
  }

  .font-step:hover:not(:disabled) {
    border-color: var(--accent);
    color: var(--accent-strong);
  }

  .font-step:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .font-controls input[type='range'] {
    width: 122px;
    accent-color: var(--accent);
    cursor: pointer;
  }

  .font-value {
    width: 43px;
    color: var(--text-muted);
    font-size: 10.5px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .font-preview {
    margin: 4px 0 11px;
    padding: 12px 14px;
    overflow: hidden;
    border: 1px dashed var(--border);
    border-radius: 8px;
    background: var(--field-bg);
    color: var(--text-strong);
    font-family: var(--font-serif);
    line-height: 1.65;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .segmented {
    display: inline-flex;
    flex: none;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--field-bg);
  }

  .segment {
    height: 25px;
    padding: 0 14px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 11px;
    cursor: pointer;
  }

  .segment.active {
    background: var(--surface-raised);
    color: var(--accent-strong);
    font-weight: 600;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1);
  }

  .switch {
    position: relative;
    flex: none;
    width: 35px;
    height: 21px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: 999px;
    background: var(--surface-hover);
    cursor: pointer;
    transition:
      background 0.18s ease,
      border-color 0.18s ease;
  }

  .switch span {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 15px;
    height: 15px;
    border-radius: 50%;
    background: var(--surface-raised);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
    transition: transform 0.18s var(--ease);
  }

  .switch.on {
    border-color: var(--accent);
    background: var(--accent);
  }

  .switch.on span {
    transform: translateX(14px);
  }

  .inline-note {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    margin-top: 5px;
    padding: 9px 10px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--accent-soft) 46%, transparent);
    color: var(--text-muted);
    font-size: 10.5px;
    line-height: 1.55;
  }

  .inline-note :global(.icon) {
    margin-top: 1px;
    flex: none;
    color: var(--accent-strong);
  }

  .shortcut-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px 24px;
  }

  .shortcut-grid > div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 5px 0;
    color: var(--text-muted);
    font-size: 11px;
  }

  .shortcut-grid kbd {
    flex: none;
    padding: 3px 6px;
    border: 1px solid var(--border);
    border-bottom-width: 2px;
    border-radius: 5px;
    background: var(--field-bg);
    color: var(--text);
    font-family: var(--font-ui);
    font-size: 9.5px;
    white-space: nowrap;
  }

  .about-line {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding-top: 1px;
    color: var(--text-faint);
    font-size: 10px;
  }

  .about-mark {
    color: var(--accent-strong);
    font-family: var(--font-serif);
    font-size: 13px;
    font-weight: 650;
  }

  .ai-settings {
    display: grid;
    grid-template-columns: 212px minmax(0, 1fr);
    gap: 22px;
    align-items: start;
    min-height: 100%;
  }

  .provider-column {
    min-width: 0;
    padding-right: 15px;
    border-right: 1px solid var(--border);
  }

  .provider-column-head {
    margin-bottom: 11px;
  }

  .provider-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .provider-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-width: 0;
    padding: 7px 7px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .provider-item:hover {
    background: var(--surface-hover);
  }

  .provider-item.selected {
    border-color: color-mix(in srgb, var(--accent) 24%, var(--border));
    background: var(--accent-soft);
  }

  .provider-letter {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 27px;
    height: 27px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--field-bg);
    color: var(--accent-strong);
    font-family: var(--font-serif);
    font-size: 12px;
    font-weight: 650;
  }

  .provider-item-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .provider-item-name {
    overflow: hidden;
    color: var(--text);
    font-size: 11.5px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .provider-item-model {
    overflow: hidden;
    color: var(--text-faint);
    font-family: var(--font-mono);
    font-size: 9px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .active-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--success);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--success) 12%, transparent);
  }

  .no-provider {
    padding: 12px 5px;
    color: var(--text-faint);
    font-size: 10.5px;
    line-height: 1.6;
  }

  .add-provider-button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    margin-top: 10px;
    padding: 5px 4px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--accent-strong);
    font: inherit;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
  }

  .add-provider-button:hover {
    background: var(--accent-soft);
  }

  .add-menu {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin-top: 5px;
    padding: 5px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface-raised);
    box-shadow: var(--shadow-soft);
  }

  .add-option {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 6px;
    padding: 6px 6px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .add-option:hover {
    background: var(--surface-hover);
  }

  .add-option > span {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .add-option strong {
    font-size: 10.5px;
    font-weight: 600;
  }

  .add-option small {
    color: var(--text-faint);
    font-size: 9px;
    line-height: 1.45;
  }

  .add-option > :global(.icon) {
    margin-top: 2px;
    color: var(--accent);
  }

  .provider-column-note {
    margin: 16px 0 0;
    color: var(--text-faint);
    font-size: 9.5px;
    line-height: 1.7;
  }

  .provider-editor {
    min-width: 0;
  }

  .editor-heading {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 14px;
  }

  .editor-kicker {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    color: var(--text-faint);
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.08em;
  }

  .editor-heading h3 {
    margin: 4px 0 0;
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 20px;
    font-weight: 650;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .unsaved {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--warning);
    font-weight: 550;
    letter-spacing: 0;
  }

  .unsaved > span {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--warning);
  }

  .editor-heading-actions {
    flex: none;
    padding-top: 11px;
  }

  .current-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 7px;
    border-radius: 6px;
    background: var(--accent-soft);
    color: var(--accent-strong);
    font-size: 10px;
    font-weight: 600;
  }

  .form-error,
  .test-result,
  .key-error {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    margin-bottom: 11px;
    padding: 8px 10px;
    border: 1px solid color-mix(in srgb, var(--danger) 25%, var(--border));
    border-radius: 8px;
    background: color-mix(in srgb, var(--danger-soft) 45%, transparent);
    color: var(--danger);
    font-size: 10.5px;
    line-height: 1.55;
  }

  .form-error :global(.icon),
  .test-result :global(.icon),
  .key-error :global(.icon) {
    flex: none;
    margin-top: 1px;
  }

  .test-result {
    border-color: color-mix(in srgb, var(--accent) 24%, var(--border));
    background: var(--accent-soft);
    color: var(--accent-strong);
  }

  .test-result.failure {
    border-color: color-mix(in srgb, var(--danger) 25%, var(--border));
    background: color-mix(in srgb, var(--danger-soft) 45%, transparent);
    color: var(--danger);
  }

  .test-result span {
    overflow-wrap: anywhere;
  }

  .form-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px 12px;
    margin-bottom: 15px;
  }

  .form-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .form-field.full {
    grid-column: 1 / -1;
  }

  .form-field label,
  .field-label {
    color: var(--text);
    font-size: 10.5px;
    font-weight: 600;
  }

  .optional {
    margin-left: 3px;
    color: var(--text-faint);
    font-size: 9px;
    font-weight: 400;
  }

  .form-field input,
  .form-field select,
  .key-input-wrap input {
    width: 100%;
    min-width: 0;
    height: 32px;
    padding: 0 9px;
    border: 1px solid var(--border);
    border-radius: 7px;
    outline: 0;
    background: var(--field-bg);
    color: var(--text);
    font: inherit;
    font-size: 11.5px;
    transition:
      border-color 0.16s ease,
      box-shadow 0.16s ease;
  }

  .form-field input::placeholder,
  .key-input-wrap input::placeholder {
    color: var(--text-faint);
  }

  .form-field input:focus,
  .form-field select:focus,
  .key-input-wrap:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .select-wrap {
    position: relative;
  }

  .select-wrap select {
    appearance: none;
    padding-right: 26px;
    cursor: pointer;
  }

  .select-wrap > :global(.icon) {
    position: absolute;
    top: 10px;
    right: 8px;
    color: var(--text-muted);
    pointer-events: none;
  }

  .field-hint {
    color: var(--text-faint);
    font-size: 9.5px;
    line-height: 1.5;
  }

  .field-hint code {
    padding: 1px 3px;
    border-radius: 3px;
    background: var(--surface-hover);
    font-family: var(--font-mono);
    font-size: 9px;
  }

  .actions-field {
    justify-content: flex-end;
  }

  .model-actions {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .model-actions .btn {
    flex: 1;
    padding-inline: 5px;
    white-space: nowrap;
  }

  .model-catalog {
    margin-bottom: 13px;
    padding: 10px 11px 9px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: color-mix(in srgb, var(--surface) 70%, transparent);
  }

  .model-catalog-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 7px;
  }

  .model-catalog-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: none;
    color: var(--text);
    font-size: 10.5px;
    font-weight: 600;
  }

  .model-catalog-count {
    min-width: 16px;
    padding: 1px 5px;
    border-radius: 999px;
    background: var(--accent-soft);
    color: var(--accent-strong);
    font-size: 9px;
    font-weight: 650;
    text-align: center;
  }

  .model-catalog-list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 5px;
    max-height: 142px;
    overflow: auto;
  }

  .model-catalog-item {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    min-height: 30px;
    padding: 4px 8px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 11px;
    text-align: left;
    cursor: pointer;
  }

  .model-catalog-item:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .model-catalog-item.selected {
    border-color: color-mix(in srgb, var(--accent) 38%, var(--border));
    background: var(--accent-soft);
    color: var(--accent-strong);
    font-weight: 600;
  }

  .model-catalog-check {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    border: 1px solid var(--border-strong);
    border-radius: 50%;
    color: var(--accent-strong);
  }

  .model-catalog-item.selected .model-catalog-check {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--bg);
  }

  .model-catalog-name {
    min-width: 0;
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
    font-size: 10.5px;
    line-height: 1.4;
  }

  .model-catalog-now {
    flex: none;
    margin-left: auto;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--bg);
    color: var(--accent-strong);
    font-size: 9px;
    font-weight: 600;
  }

  .model-catalog-empty {
    margin: -3px 0 13px;
    color: var(--text-faint);
    font-size: 9.5px;
    line-height: 1.55;
  }

  .toggle-list {
    display: flex;
    flex-direction: column;
    gap: 0;
    margin-bottom: 4px;
    border-top: 1px solid var(--border);
  }

  .toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 15px;
    padding: 10px 0;
    border-bottom: 1px solid var(--border);
  }

  .toggle-row strong {
    display: block;
    color: var(--text);
    font-size: 11px;
    font-weight: 600;
  }

  .toggle-row p {
    margin: 3px 0 0;
    color: var(--text-muted);
    font-size: 10px;
    line-height: 1.55;
  }

  .key-section {
    margin-top: 15px;
    padding: 12px 12px 11px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: color-mix(in srgb, var(--surface) 75%, transparent);
  }

  .key-heading {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 8px;
  }

  .key-heading h4 {
    margin: 0;
    color: var(--text);
    font-size: 11px;
    font-weight: 650;
  }

  .key-heading p {
    margin: 3px 0 0;
    color: var(--text-muted);
    font-size: 10px;
    line-height: 1.5;
  }

  .key-saved {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--success);
  }

  .keyring-note {
    display: inline-flex;
    align-items: center;
    flex: none;
    gap: 3px;
    color: var(--text-faint);
    font-size: 9px;
    white-space: nowrap;
  }

  .key-input-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .key-input-row .btn {
    flex: none;
    height: 32px;
    padding-inline: 10px;
  }

  .key-input-wrap {
    position: relative;
    flex: 1;
    min-width: 0;
  }

  .key-input-wrap input {
    padding-right: 32px;
    font-family: var(--font-mono);
    font-size: 10.5px;
  }

  .key-reveal {
    position: absolute;
    top: 5px;
    right: 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 23px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--text-faint);
    cursor: pointer;
  }

  .key-reveal:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .key-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 6px;
    color: var(--text-muted);
    font-size: 10px;
  }

  .key-actions .btn {
    height: 24px;
    padding-inline: 7px;
    font-size: 10px;
  }

  .text-button {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent-strong);
    font: inherit;
    font-size: 10px;
    cursor: pointer;
  }

  .text-button:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .key-error {
    margin: 7px 0 0;
    padding: 6px 8px;
    font-size: 10px;
  }

  .key-help {
    margin: 8px 0 0;
    color: var(--text-faint);
    font-size: 9.5px;
    line-height: 1.6;
  }

  .editor-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 14px;
  }

  .actions-spacer {
    flex: 1;
  }

  .editor-actions .btn {
    height: 30px;
    padding-inline: 10px;
    font-size: 10.5px;
  }

  .danger-zone {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px dashed var(--border);
    color: var(--text-muted);
    font-size: 10px;
  }

  .danger-zone .btn {
    height: 24px;
    padding-inline: 7px;
    font-size: 10px;
  }

  .danger-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text-faint);
    font: inherit;
    font-size: 10px;
    cursor: pointer;
  }

  .danger-link:hover {
    color: var(--danger);
  }

  .no-selection {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 300px;
    padding: 25px;
    color: var(--text-muted);
    text-align: center;
  }

  .no-selection > span {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    border: 1px solid var(--border);
    border-radius: 15px;
    background: var(--surface);
    color: var(--accent);
  }

  .no-selection h3 {
    margin: 11px 0 0;
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 17px;
    font-weight: 650;
  }

  .no-selection p {
    max-width: 250px;
    margin: 6px 0 0;
    font-size: 11px;
    line-height: 1.65;
  }

  .settings-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 20px 11px 25px;
    border-top: 1px solid var(--border);
    background: color-mix(in srgb, var(--surface) 45%, var(--bg-elev));
    color: var(--text-faint);
    font-size: 9.5px;
  }

  .settings-footer > span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .settings-footer .btn {
    height: 28px;
    padding-inline: 16px;
    font-size: 11px;
  }

  @media (max-width: 760px) {
    .settings-layer {
      padding: 12px;
    }

    .settings-card {
      width: calc(100vw - 24px);
      height: calc(100vh - 24px);
    }

    .settings-body {
      padding: 18px 18px 20px;
    }

    .theme-grid {
      grid-template-columns: 1fr;
    }

    .ai-settings {
      grid-template-columns: 1fr;
    }

    .provider-column {
      padding-right: 0;
      padding-bottom: 14px;
      border-right: 0;
      border-bottom: 1px solid var(--border);
    }

    .shortcut-grid {
      grid-template-columns: 1fr;
    }

    .font-row {
      align-items: flex-start;
      flex-direction: column;
    }
  }
</style>
