<script lang="ts">
  import { tick } from 'svelte';
  import { app } from '../state/app.svelte';
  import { ai, PROVIDER_PRESETS } from '../state/ai.svelte';
  import { aiHasApiKey } from '../api';
  import {
    captureSelection,
    clearConversation,
    isProviderReady,
    loadConversation,
    sendMessage,
    stopGeneration,
  } from '../agent';
  import type { ChatMessage } from '../types';
  import Icon from './Icon.svelte';
  import ProposalCard from './ProposalCard.svelte';

  type Suggestion = { label: string; text: string; mode: 'ask' | 'edit'; icon: 'pen-line' | 'book-open' | 'sparkles' };

  const suggestions: Suggestion[] = [
    {
      label: '润色这一篇',
      text: '请润色当前文档，让表达更准确、简洁、自然，保留我的原意和原有结构。',
      mode: 'edit',
      icon: 'pen-line',
    },
    {
      label: '接着写下去',
      text: '请顺着当前文档的思路和语气，再续写一段内容。',
      mode: 'edit',
      icon: 'book-open',
    },
    {
      label: '找出没想清楚的地方',
      text: '请通读当前文档，指出最值得补充的三个信息缺口，并说说为什么。',
      mode: 'ask',
      icon: 'sparkles',
    },
  ];

  let scroller: HTMLDivElement | undefined = $state();
  let textarea: HTMLTextAreaElement | undefined = $state();
  let keyProbe: 'unknown' | 'present' | 'missing' | 'error' = $state('unknown');
  let clearPrompt = $state(false);
  let copiedId = $state<string | null>(null);

  const doc = $derived(app.activeDoc);
  const conv = $derived(doc ? (ai.conversations[doc.id] ?? null) : null);
  const provider = $derived(ai.activeProvider);
  const modelChoices = $derived.by(() => {
    if (!provider) return [];
    const preset = PROVIDER_PRESETS.find((item) => item.key === provider.preset)?.models ?? [];
    const source = provider.models?.length ? provider.models : preset;
    return [...new Set([provider.model, ...source].filter(Boolean))];
  });
  const providerProblem = $derived(provider ? isProviderReady(provider) : '还没有可用的 AI 服务');
  const thisStream = $derived(doc && ai.activeStream?.docId === doc.id ? ai.activeStream : null);
  const visibleMessages = $derived(conv ? conv.messages.filter((message) => message.role !== 'tool') : []);
  const streamingAnotherDoc = $derived(
    Boolean(ai.activeStream && doc && ai.activeStream.docId !== doc.id),
  );
  const canEditMode = $derived(provider?.supportsTools !== false && provider !== null);

  // Load the history for the document that is currently on screen.
  $effect(() => {
    const id = doc?.id;
    if (!id) return;
    ai.ensureConversation(id);
    void loadConversation(id);
  });

  // The key lives in the OS keyring, not in localStorage. Probe it when the provider changes.
  $effect(() => {
    const current = ai.activeProvider;
    void ai.keyVersion;
    keyProbe = 'unknown';
    if (!current) return;
    if (!current.requiresKey) {
      keyProbe = 'present';
      return;
    }
    let active = true;
    aiHasApiKey(current.id)
      .then((present) => {
        if (active) keyProbe = present ? 'present' : 'missing';
      })
      .catch(() => {
        if (active) keyProbe = 'error';
      });
    return () => {
      active = false;
    };
  });

  // Switching to a provider without tool support must not leave the composer in an unusable mode.
  $effect(() => {
    if (conv && provider && !provider.supportsTools && conv.mode === 'edit') {
      conv.mode = 'ask';
    }
  });

  $effect(() => {
    void doc?.id;
    clearPrompt = false;
  });

  // Follow the live answer while it arrives; keep the scroll pinned only while a new item lands.
  $effect(() => {
    void visibleMessages.length;
    void visibleMessages.at(-1)?.content;
    void thisStream?.text;
    void thisStream?.reasoning;
    void thisStream?.phase;
    void conv?.loading;
    void tick().then(() => {
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
    });
  });

  async function submit(): Promise<void> {
    if (!doc) return;
    const current = conv;
    if (!current || !current.draft.trim() || ai.activeStream) return;
    await sendMessage(doc.id);
  }

  async function stop(): Promise<void> {
    if (doc) await stopGeneration(doc.id);
  }

  function useSuggestion(suggestion: Suggestion): void {
    if (!conv) return;
    conv.mode = suggestion.mode;
    if (suggestion.mode === 'edit') conv.includeDocument = true;
    conv.draft = suggestion.text;
    void tick().then(() => textarea?.focus());
  }

  function quoteSelection(): void {
    if (!doc || !conv) return;
    const selected = captureSelection(doc.id);
    if (!selected) {
      app.toast('info', '先在编辑器或预览里选中一段文字，再引用选区。');
      return;
    }
    conv.selection = selected;
  }

  function handleComposerKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void submit();
    }
  }

  function clearError(): void {
    if (conv) conv.error = null;
  }

  async function confirmClear(): Promise<void> {
    if (!doc) return;
    clearPrompt = false;
    await clearConversation(doc.id);
  }

  async function copyAnswer(message: ChatMessage): Promise<void> {
    try {
      await navigator.clipboard.writeText(message.displayContent ?? message.content);
      copiedId = message.id;
      window.setTimeout(() => {
        if (copiedId === message.id) copiedId = null;
      }, 1600);
    } catch {
      app.toast('error', '复制失败，当前环境不允许访问剪贴板。');
    }
  }

  const streamLabel = $derived(
    thisStream?.phase === 'connecting'
      ? '正在连接'
      : thisStream?.phase === 'tool'
        ? '正在整理修改'
        : '正在回答',
  );
</script>

<aside class="ai-panel" aria-label="AI 写作助手">
  <header class="ai-header">
    <div class="ai-heading">
      <span class="ai-emblem"><Icon name="sparkles" size={16} /></span>
      <div>
        <div class="eyebrow">AI 写作助手</div>
        <h2>与这篇文档对话</h2>
      </div>
    </div>
    <div class="ai-header-actions">
      <button
        class="icon-btn icon-btn-sm"
        type="button"
        title="清空这篇文档的对话"
        aria-label="清空对话"
        disabled={!conv || conv.messages.length === 0 || Boolean(thisStream)}
        onclick={() => (clearPrompt = true)}
      >
        <Icon name="trash" size={15} />
      </button>
      <button
        class="icon-btn icon-btn-sm"
        type="button"
        title="AI 服务设置"
        aria-label="AI 服务设置"
        onclick={() => app.openSettings('ai')}
      >
        <Icon name="settings" size={15} />
      </button>
      <button
        class="icon-btn icon-btn-sm"
        type="button"
        title="收起 AI 助手"
        aria-label="收起 AI 助手"
        onclick={() => app.toggleAiPanel()}
      >
        <Icon name="x" size={15} />
      </button>
    </div>
  </header>

  {#if clearPrompt}
    <div class="clear-confirm" role="alert">
      <span>清空与这篇文档的 AI 对话？</span>
      <div class="clear-actions">
        <button class="btn btn-ghost btn-sm" type="button" onclick={() => (clearPrompt = false)}>取消</button>
        <button class="btn btn-danger btn-sm" type="button" onclick={() => void confirmClear()}>清空</button>
      </div>
    </div>
  {/if}

  <div class="provider-row">
    <label class="provider-picker">
      <span class="provider-dot" class:offline={!provider || Boolean(providerProblem) || keyProbe === 'missing'}></span>
      <select
        aria-label="当前 AI 服务"
        value={ai.activeProviderId}
        onchange={(event) => ai.setActiveProvider(event.currentTarget.value)}
      >
        {#each ai.providers as item (item.id)}
          <option value={item.id}>{item.name}</option>
        {/each}
        {#if ai.providers.length === 0}
          <option value="">尚未配置 AI 服务</option>
        {/if}
      </select>
      <Icon name="chevron-down" size={13} />
    </label>
    <button class="btn btn-ghost btn-sm" type="button" onclick={() => app.openSettings('ai')}>
      配置
    </button>
  </div>

  <div class="model-row">
    <label class="model-picker">
      <span class="model-picker-tag">模型</span>
      <select
        aria-label="当前模型"
        value={provider?.model ?? ''}
        disabled={!provider || modelChoices.length === 0}
        onchange={(event) => ai.setActiveModel(event.currentTarget.value)}
      >
        {#each modelChoices as modelId (modelId)}
          <option value={modelId}>{modelId}</option>
        {/each}
        {#if modelChoices.length === 0}
          <option value="">尚未配置模型</option>
        {/if}
      </select>
      <Icon name="chevron-down" size={13} />
    </label>
    {#if provider}
      <button
        class="model-settings-link"
        type="button"
        title="查看全部模型并获取最新列表"
        onclick={() => app.openSettings('ai')}
      >
        {modelChoices.length > 1 ? `${modelChoices.length} 个模型` : '管理模型'}
      </button>
    {/if}
  </div>

  {#if !provider}
    <div class="setup-banner">
      <Icon name="key" size={15} />
      <div>
        <strong>先连接一个 AI 服务</strong>
        <p>可以接入 DeepSeek、OpenAI、Anthropic，或本机的 Ollama。</p>
        <button class="text-button" type="button" onclick={() => app.openSettings('ai')}>打开 AI 服务设置 →</button>
      </div>
    </div>
  {:else if providerProblem}
    <div class="setup-banner">
      <Icon name="alert-triangle" size={15} />
      <div>
        <strong>服务配置还不完整</strong>
        <p>{providerProblem}</p>
        <button class="text-button" type="button" onclick={() => app.openSettings('ai')}>检查 AI 服务设置 →</button>
      </div>
    </div>
  {:else if provider.requiresKey && keyProbe === 'missing'}
    <div class="setup-banner">
      <Icon name="key" size={15} />
      <div>
        <strong>还没有填写 API Key</strong>
        <p>密钥只保存在本机系统钥匙串里，不会出现在对话或项目文件中。</p>
        <button class="text-button" type="button" onclick={() => app.openSettings('ai')}>填写 {provider.name} 的密钥 →</button>
      </div>
    </div>
  {:else if provider.requiresKey && keyProbe === 'error'}
    <div class="setup-banner">
      <Icon name="alert-triangle" size={15} />
      <div>
        <strong>无法确认密钥状态</strong>
        <p>系统钥匙串暂时不可用。可以直接尝试发送；如果失败，再到设置里检查。</p>
      </div>
    </div>
  {/if}

  <div class="ai-scroll" bind:this={scroller}>
    {#if !doc}
      <div class="ai-empty">
        <span class="empty-emblem"><Icon name="message" size={22} /></span>
        <h3>先打开一篇文档</h3>
        <p>AI 会根据当前文档和你的选区来回答。</p>
      </div>
    {:else if !conv || (conv.loading && visibleMessages.length === 0 && !conv.loaded)}
      <div class="ai-loading" aria-live="polite">
        <span class="loading-ring"></span>
        正在找回这篇文档的对话…
      </div>
    {:else}
      {#if visibleMessages.length === 0 && !thisStream}
        <div class="ai-welcome">
          <div class="welcome-art" aria-hidden="true">
            <span class="art-orbit orbit-one"></span>
            <span class="art-orbit orbit-two"></span>
            <span class="art-core"><Icon name="sparkles" size={22} /></span>
          </div>
          <h3>可以帮你做什么</h3>
          <p>
            回答会依据当前文档和选区。<br />
            修改文档前，会先给出可审批的建议。
          </p>
          <div class="suggestion-label">从一件小事开始</div>
          <div class="suggestions">
            {#each suggestions as suggestion (suggestion.label)}
              <button
                class="suggestion"
                type="button"
                onclick={() => useSuggestion(suggestion)}
              >
                <span class="suggestion-icon"><Icon name={suggestion.icon} size={15} /></span>
                <span class="suggestion-label-text">{suggestion.label}</span>
                <Icon name="chevron-right" size={13} />
              </button>
            {/each}
          </div>
        </div>
      {/if}

      <div class="message-list" role="log" aria-live="polite">
        {#each visibleMessages as message (message.id)}
          {#if message.role === 'user'}
            <article class="message user-message">
              <div class="message-meta user-meta">
                <span>你</span>
                {#if message.contextLabel}
                  <span class="context-badge"><Icon name="file-text" size={11} />{message.contextLabel}</span>
                {/if}
              </div>
              <div class="user-bubble">{message.displayContent ?? message.content}</div>
            </article>
          {:else}
            <article class="message assistant-message">
              <span class="message-avatar"><Icon name="sparkles" size={14} /></span>
              <div class="assistant-body">
                <div class="message-meta">
                  <span class="assistant-name">lorune</span>
                  {#if message.usageNote}<span class="usage-note">{message.usageNote}</span>{/if}
                </div>
                {#if message.reasoning}
                  <details class="reasoning">
                    <summary><Icon name="chevron-right" size={12} />思考过程</summary>
                    <div class="reasoning-body">{message.reasoning}</div>
                  </details>
                {/if}
                {#if message.content}
                  <div class="assistant-text">{message.content}</div>
                {:else if message.toolCalls?.length && !message.error}
                  <p class="tool-note">已经读完上下文，正在整理修改建议…</p>
                {/if}
                {#if message.error}
                  <p class="message-error"><Icon name="alert-triangle" size={14} />{message.error}</p>
                {/if}
                {#each conv.proposals.filter((proposal) => proposal.messageId === message.id) as proposal (proposal.id)}
                  <ProposalCard docId={doc.id} {proposal} />
                {/each}
                {#if message.content && !message.error}
                  <div class="message-actions">
                    <button class="message-action" type="button" onclick={() => void copyAnswer(message)}>
                      <Icon name={copiedId === message.id ? 'check' : 'copy'} size={12} />
                      {copiedId === message.id ? '已复制' : '复制'}
                    </button>
                  </div>
                {/if}
              </div>
            </article>
          {/if}
        {/each}

        {#if thisStream}
          <article class="message assistant-message streaming-message">
            <span class="message-avatar"><Icon name="sparkles" size={14} /></span>
            <div class="assistant-body">
              <div class="message-meta">
                <span class="assistant-name">lorune</span>
                <span class="stream-status"><span class="stream-dot"></span>{streamLabel}</span>
              </div>
              {#if thisStream.reasoning}
                <details class="reasoning" open>
                  <summary><Icon name="chevron-right" size={12} />思考过程</summary>
                  <div class="reasoning-body">{thisStream.reasoning}</div>
                </details>
              {/if}
              {#if thisStream.text}
                <div class="assistant-text">{thisStream.text}<span class="caret" aria-hidden="true"></span></div>
              {:else if !thisStream.reasoning}
                <div class="typing-dots" aria-label="正在思考">
                  <span></span><span></span><span></span>
                </div>
              {/if}
              {#if thisStream.phase === 'tool'}
                <p class="tool-note">正在准备建议修改，尚未写入文档…</p>
              {:else if thisStream.phase === 'connecting' && !thisStream.text}
                <p class="tool-note">正在连接 {provider?.name ?? '模型'}…</p>
              {/if}
            </div>
          </article>
        {/if}
      </div>

      {#if conv.error}
        <div class="chat-error" role="alert">
          <Icon name="alert-triangle" size={14} />
          <span>{conv.error}</span>
          <button class="icon-btn icon-btn-sm" type="button" aria-label="关闭提示" onclick={clearError}>
            <Icon name="x" size={13} />
          </button>
        </div>
      {/if}
    {/if}
  </div>

  {#if doc}
    <div class="composer">
      {#if conv}
        <div class="mode-row">
          <div class="mode-switch" role="group" aria-label="对话模式">
            <button
              class="mode-button"
              class:active={conv.mode === 'ask'}
              type="button"
              aria-pressed={conv.mode === 'ask'}
              onclick={() => (conv.mode = 'ask')}
            >
              <Icon name="message" size={13} /> 问答
            </button>
            <button
              class="mode-button"
              class:active={conv.mode === 'edit'}
              type="button"
              aria-pressed={conv.mode === 'edit'}
              disabled={!canEditMode}
              title={!canEditMode ? '当前服务没有开启工具调用，请先在设置中允许。' : '提出修改建议，由你确认后才写入文档。'}
              onclick={() => {
                conv.mode = 'edit';
                conv.includeDocument = true;
              }}
            >
              <Icon name="pen-line" size={13} /> 改稿
            </button>
          </div>
          <span class="mode-hint">{conv.mode === 'edit' ? '先建议，后应用' : '不会改动文档'}</span>
        </div>

        {#if conv.selection}
          <div class="selection-chip">
            <Icon name="link" size={12} />
            <span class="selection-text">
              引用选区 · {conv.selection.lineCount} 行{conv.selection.truncated ? '（已截短）' : ''}
            </span>
            <button class="chip-close" type="button" aria-label="移除选区引用" onclick={() => (conv.selection = null)}>
              <Icon name="x" size={12} />
            </button>
          </div>
        {/if}

        <div class="composer-box">
          <textarea
            bind:this={textarea}
            bind:value={conv.draft}
            rows="3"
            aria-label="给 AI 助手的消息"
            placeholder={conv.mode === 'edit' ? '想怎么改？例如：把这一节写得更简洁…' : '问点什么，或说说你的想法…'}
            onkeydown={handleComposerKeydown}
          ></textarea>
          <div class="composer-tools">
            <div class="composer-chips">
              <button
                class="composer-chip"
                class:active={conv.mode === 'edit' || conv.includeDocument}
                type="button"
                aria-pressed={conv.mode === 'edit' || conv.includeDocument}
                disabled={conv.mode === 'edit'}
                title={conv.mode === 'edit' ? '改稿模式需要阅读整篇文档。' : '将当前文档作为上下文发送。'}
                onclick={() => (conv.includeDocument = !conv.includeDocument)}
              >
                <Icon name="file-text" size={12} />
                附带文档
              </button>
              <button
                class="composer-chip"
                class:active={Boolean(conv.selection)}
                type="button"
                title="把编辑器中选中的文字作为本次提问的重点。"
                onclick={quoteSelection}
              >
                <Icon name="link" size={12} />
                引用选区
              </button>
            </div>
            {#if thisStream}
              <button
                class="send-button stop-button"
                type="button"
                title="停止生成"
                aria-label="停止生成"
                disabled={thisStream.cancelling}
                onclick={() => void stop()}
              >
                <Icon name="stop" size={14} />
              </button>
            {:else}
              <button
                class="send-button"
                type="button"
                title={streamingAnotherDoc ? '另一篇文档正在生成，请稍候' : '发送 (Enter)'}
                aria-label="发送"
                disabled={!conv.draft.trim() || streamingAnotherDoc}
                onclick={() => void submit()}
              >
                <Icon name="arrow-up" size={16} />
              </button>
            {/if}
          </div>
        </div>
        <div class="composer-foot">
          <span>Enter 发送 · Shift+Enter 换行</span>
          <span>AI 也会出错，请核对重要内容</span>
        </div>
      {/if}
    </div>
  {/if}
</aside>

<style>
  .ai-panel {
    display: flex;
    flex: none;
    flex-direction: column;
    width: var(--ai-w, 376px);
    min-width: 0;
    height: 100%;
    border-left: 1px solid var(--border);
    background:
      linear-gradient(180deg, color-mix(in srgb, var(--accent-soft) 17%, transparent), transparent 190px),
      var(--surface);
    color: var(--text);
  }

  .ai-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 15px 14px 10px 16px;
  }

  .ai-heading {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
  }

  .ai-emblem {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 32px;
    height: 32px;
    border: 1px solid color-mix(in srgb, var(--accent) 24%, var(--border));
    border-radius: 10px;
    background: var(--accent-soft);
    color: var(--accent-strong);
    box-shadow: 0 2px 8px color-mix(in srgb, var(--accent) 13%, transparent);
  }

  .ai-heading h2 {
    margin: 1px 0 0;
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 15px;
    font-weight: 650;
    line-height: 1.35;
    letter-spacing: 0.01em;
  }

  .ai-heading .eyebrow {
    margin: 0;
    font-size: 9px;
  }

  .ai-header-actions {
    display: flex;
    align-items: center;
    gap: 1px;
    flex: none;
  }

  .ai-header-actions .icon-btn {
    color: var(--text-muted);
  }

  .clear-confirm {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin: 0 12px 8px;
    padding: 8px 9px 8px 11px;
    border: 1px solid color-mix(in srgb, var(--danger) 28%, var(--border));
    border-radius: 9px;
    background: var(--danger-soft);
    color: var(--text);
    font-size: 11px;
  }

  .clear-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
  }

  .clear-actions .btn {
    height: 24px;
    padding-inline: 7px;
    font-size: 10.5px;
  }

  .provider-row {
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 0 12px 0 14px;
  }

  .provider-picker {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 5px;
    min-width: 0;
    height: 30px;
    padding: 0 7px 0 9px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: color-mix(in srgb, var(--field-bg) 82%, transparent);
    color: var(--text-muted);
  }

  .provider-picker:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .provider-picker select {
    width: 100%;
    min-width: 0;
    appearance: none;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 11.5px;
    font-weight: 550;
    text-overflow: ellipsis;
    cursor: pointer;
  }

  .provider-picker option {
    background: var(--surface-raised);
    color: var(--text);
  }

  .provider-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--success);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--success) 12%, transparent);
  }

  .provider-dot.offline {
    background: var(--warning);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--warning) 12%, transparent);
  }

  .provider-row > .btn {
    flex: none;
    height: 28px;
    padding-inline: 7px;
    color: var(--text-muted);
    font-size: 11px;
  }

  .model-row {
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 6px 12px 0 14px;
  }

  .model-picker {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 7px;
    min-width: 0;
    height: 28px;
    padding: 0 7px 0 9px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: transparent;
    color: var(--text-muted);
  }

  .model-picker:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .model-picker-tag {
    flex: none;
    color: var(--text-faint);
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.06em;
  }

  .model-picker select {
    flex: 1;
    width: 100%;
    min-width: 0;
    appearance: none;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 550;
    text-overflow: ellipsis;
    cursor: pointer;
  }

  .model-picker select:disabled {
    cursor: default;
    opacity: 0.6;
  }

  .model-picker option {
    background: var(--surface-raised);
    color: var(--text);
  }

  .model-picker > :global(.icon) {
    flex: none;
    color: var(--text-muted);
    pointer-events: none;
  }

  .model-settings-link {
    flex: none;
    height: 28px;
    padding: 0 6px;
    border-radius: 6px;
    color: var(--text-muted);
    font-size: 10px;
    white-space: nowrap;
  }

  .model-settings-link:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .setup-banner {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 9px 12px 0;
    padding: 10px 11px;
    border: 1px solid color-mix(in srgb, var(--warning) 25%, var(--border));
    border-radius: 9px;
    background: color-mix(in srgb, var(--warning-soft) 58%, var(--surface));
    color: var(--text-muted);
  }

  .setup-banner > :global(.icon) {
    margin-top: 2px;
    color: var(--warning);
  }

  .setup-banner strong {
    display: block;
    color: var(--text);
    font-size: 11.5px;
    font-weight: 650;
  }

  .setup-banner p {
    margin: 3px 0 0;
    font-size: 10.5px;
    line-height: 1.55;
  }

  .text-button {
    margin-top: 5px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent-strong);
    font: inherit;
    font-size: 10.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .text-button:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .ai-scroll {
    flex: 1;
    min-height: 0;
    padding: 4px 15px 12px;
    overflow-x: hidden;
    overflow-y: auto;
    scroll-behavior: smooth;
    scrollbar-gutter: stable;
  }

  .ai-empty,
  .ai-loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 250px;
    gap: 7px;
    padding: 20px;
    color: var(--text-muted);
    text-align: center;
  }

  .empty-emblem {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    border: 1px solid var(--border);
    border-radius: 15px;
    background: var(--field-bg);
    color: var(--accent);
  }

  .ai-empty h3 {
    margin: 6px 0 0;
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 17px;
    font-weight: 600;
  }

  .ai-empty p {
    margin: 0;
    font-size: 11.5px;
  }

  .ai-loading {
    min-height: 0;
    flex-direction: row;
    justify-content: flex-start;
    padding: 24px 4px;
    font-size: 11px;
  }

  .loading-ring {
    width: 13px;
    height: 13px;
    border: 1.5px solid var(--border);
    border-top-color: var(--accent);
    border-radius: 50%;
    animation: spin 0.9s linear infinite;
  }

  .ai-welcome {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 28px 2px 14px;
    text-align: center;
  }

  .welcome-art {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 78px;
    height: 62px;
    margin-bottom: 8px;
  }

  .art-core {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 43px;
    height: 43px;
    border: 1px solid color-mix(in srgb, var(--accent) 23%, var(--border));
    border-radius: 14px;
    background:
      linear-gradient(145deg, color-mix(in srgb, var(--accent-soft) 75%, white 8%), var(--surface-raised));
    color: var(--accent-strong);
    box-shadow: 0 8px 20px color-mix(in srgb, var(--accent) 14%, transparent);
  }

  .art-orbit {
    position: absolute;
    border: 1px solid color-mix(in srgb, var(--accent) 25%, transparent);
    border-radius: 50%;
  }

  .orbit-one {
    width: 66px;
    height: 31px;
    transform: rotate(-23deg);
  }

  .orbit-two {
    width: 56px;
    height: 23px;
    transform: rotate(36deg);
    opacity: 0.7;
  }

  .ai-welcome h3 {
    margin: 0;
    color: var(--text-strong);
    font-family: var(--font-serif);
    font-size: 20px;
    font-weight: 600;
    letter-spacing: 0.01em;
  }

  .ai-welcome > p {
    margin: 9px 0 0;
    color: var(--text-muted);
    font-size: 11.5px;
    line-height: 1.8;
  }

  .suggestion-label {
    align-self: stretch;
    margin: 24px 0 7px;
    color: var(--text-faint);
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.1em;
    text-align: left;
  }

  .suggestions {
    display: flex;
    flex-direction: column;
    align-self: stretch;
    gap: 6px;
  }

  .suggestion {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 39px;
    padding: 6px 9px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: color-mix(in srgb, var(--surface-raised) 65%, transparent);
    color: var(--text);
    font: inherit;
    font-size: 11.5px;
    text-align: left;
    cursor: pointer;
    transition:
      border-color 0.16s ease,
      background 0.16s ease,
      transform 0.16s ease;
  }

  .suggestion:hover {
    border-color: color-mix(in srgb, var(--accent) 35%, var(--border));
    background: var(--surface-raised);
    transform: translateX(2px);
  }

  .suggestion-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 25px;
    height: 25px;
    border-radius: 7px;
    background: var(--accent-soft);
    color: var(--accent-strong);
  }

  .suggestion-label-text {
    flex: 1;
    min-width: 0;
  }

  .suggestion > :global(.icon:last-child) {
    color: var(--text-faint);
  }

  .message-list {
    display: flex;
    flex-direction: column;
    gap: 17px;
    padding-top: 13px;
  }

  .message {
    min-width: 0;
    animation: rise-in 0.22s var(--ease) both;
  }

  .message-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 5px;
    color: var(--text-muted);
    font-size: 10px;
  }

  .user-message {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
  }

  .user-message .message-meta {
    justify-content: flex-end;
  }

  .context-badge {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    max-width: 230px;
    padding: 1px 5px 1px 4px;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 4px;
    color: var(--text-faint);
    font-size: 9px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .user-bubble {
    max-width: 90%;
    padding: 9px 12px;
    border-radius: 13px 13px 4px 13px;
    background: var(--accent-strong);
    color: var(--accent-contrast);
    font-size: 12px;
    line-height: 1.7;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    box-shadow: 0 3px 10px color-mix(in srgb, var(--accent-strong) 13%, transparent);
  }

  :root[data-theme='dark'] .user-bubble {
    background: color-mix(in srgb, var(--accent) 38%, var(--surface-raised));
    color: var(--text-strong);
  }

  .assistant-message {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }

  .message-avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 26px;
    height: 26px;
    margin-top: 1px;
    border: 1px solid color-mix(in srgb, var(--accent) 20%, var(--border));
    border-radius: 8px;
    background: var(--accent-soft);
    color: var(--accent-strong);
  }

  .assistant-body {
    flex: 1;
    min-width: 0;
    padding-top: 1px;
  }

  .assistant-name {
    color: var(--text-strong);
    font-weight: 650;
    letter-spacing: 0.04em;
  }

  .usage-note {
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--surface-hover);
    color: var(--text-faint);
    font-size: 8.5px;
  }

  .assistant-text {
    color: var(--text);
    font-family: var(--font-serif);
    font-size: 13px;
    line-height: 1.85;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .reasoning {
    margin: 2px 0 8px;
    color: var(--text-muted);
    font-size: 10.5px;
  }

  .reasoning summary {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    list-style: none;
    cursor: pointer;
    user-select: none;
  }

  .reasoning summary::-webkit-details-marker {
    display: none;
  }

  .reasoning summary :global(.icon) {
    transition: transform 0.16s ease;
  }

  .reasoning[open] summary :global(.icon) {
    transform: rotate(90deg);
  }

  .reasoning-body {
    margin-top: 6px;
    padding: 8px 9px;
    border-left: 2px solid var(--border);
    color: var(--text-faint);
    font-size: 10.5px;
    line-height: 1.7;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .tool-note {
    margin: 4px 0 2px;
    color: var(--text-muted);
    font-size: 10.5px;
    font-style: italic;
  }

  .message-error {
    display: flex;
    align-items: flex-start;
    gap: 5px;
    margin: 6px 0;
    padding: 7px 9px;
    border: 1px solid color-mix(in srgb, var(--danger) 24%, var(--border));
    border-radius: 7px;
    background: color-mix(in srgb, var(--danger-soft) 45%, transparent);
    color: var(--danger);
    font-size: 10.5px;
    line-height: 1.5;
  }

  .message-error :global(.icon) {
    margin-top: 1px;
  }

  .message-actions {
    display: flex;
    justify-content: flex-start;
    margin-top: 5px;
  }

  .message-action {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 5px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--text-faint);
    font: inherit;
    font-size: 9.5px;
    cursor: pointer;
  }

  .message-action:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .stream-status {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--accent-strong);
    font-size: 9.5px;
  }

  .stream-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentColor;
    animation: soft-pulse 1.3s ease-in-out infinite;
  }

  .caret {
    display: inline-block;
    width: 1.5px;
    height: 1em;
    margin-left: 2px;
    background: var(--accent);
    vertical-align: -0.12em;
    animation: blink 1s step-end infinite;
  }

  .typing-dots {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 24px;
  }

  .typing-dots span {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--accent);
    opacity: 0.45;
    animation: dot-bounce 1.1s ease-in-out infinite;
  }

  .typing-dots span:nth-child(2) {
    animation-delay: 0.16s;
  }

  .typing-dots span:nth-child(3) {
    animation-delay: 0.32s;
  }

  .chat-error {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    margin: 11px 0 3px;
    padding: 9px 7px 9px 10px;
    border: 1px solid color-mix(in srgb, var(--danger) 26%, var(--border));
    border-radius: 8px;
    background: color-mix(in srgb, var(--danger-soft) 45%, var(--surface));
    color: var(--danger);
    font-size: 10.5px;
    line-height: 1.55;
  }

  .chat-error > span {
    flex: 1;
    overflow-wrap: anywhere;
  }

  .chat-error > :global(.icon) {
    margin-top: 2px;
  }

  .chat-error .icon-btn {
    flex: none;
    color: inherit;
  }

  .composer {
    flex: none;
    padding: 11px 12px 10px;
    border-top: 1px solid var(--border);
    background: color-mix(in srgb, var(--bg-elev) 68%, var(--surface));
  }

  .mode-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 7px;
  }

  .mode-switch {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--field-bg);
  }

  .mode-button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 23px;
    padding: 0 8px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: 10px;
    font-weight: 550;
    cursor: pointer;
  }

  .mode-button:hover:not(:disabled) {
    color: var(--text);
  }

  .mode-button.active {
    background: var(--surface-raised);
    color: var(--accent-strong);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1);
  }

  .mode-button:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .mode-hint {
    color: var(--text-faint);
    font-size: 9.5px;
  }

  .selection-chip {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-bottom: 6px;
    padding: 4px 5px 4px 8px;
    border: 1px solid color-mix(in srgb, var(--accent) 24%, var(--border));
    border-radius: 6px;
    background: var(--accent-soft);
    color: var(--accent-strong);
    font-size: 10px;
  }

  .selection-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chip-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }

  .chip-close:hover {
    background: color-mix(in srgb, var(--accent) 13%, transparent);
  }

  .composer-box {
    border: 1px solid var(--border-strong);
    border-radius: 11px;
    background: var(--field-bg);
    box-shadow: 0 2px 8px color-mix(in srgb, var(--text-strong) 4%, transparent);
    transition:
      border-color 0.16s ease,
      box-shadow 0.16s ease;
  }

  .composer-box:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .composer-box textarea {
    display: block;
    width: 100%;
    min-height: 64px;
    max-height: 184px;
    padding: 10px 11px 3px;
    resize: vertical;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 12px;
    line-height: 1.65;
  }

  .composer-box textarea::placeholder {
    color: var(--text-faint);
  }

  .composer-tools {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 3px 6px 6px 7px;
  }

  .composer-chips {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    min-width: 0;
  }

  .composer-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 23px;
    padding: 0 6px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: var(--text-faint);
    font: inherit;
    font-size: 9.5px;
    cursor: pointer;
  }

  .composer-chip:hover:not(:disabled) {
    background: var(--surface-hover);
    color: var(--text);
  }

  .composer-chip.active {
    border-color: color-mix(in srgb, var(--accent) 21%, var(--border));
    background: var(--accent-soft);
    color: var(--accent-strong);
  }

  .composer-chip:disabled {
    cursor: default;
  }

  .send-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: 8px;
    background: var(--accent-strong);
    color: var(--accent-contrast);
    cursor: pointer;
    transition:
      transform 0.15s ease,
      background 0.15s ease,
      opacity 0.15s ease;
  }

  .send-button:hover:not(:disabled) {
    transform: translateY(-1px);
    background: var(--accent);
  }

  .send-button:disabled {
    cursor: not-allowed;
    opacity: 0.32;
  }

  .send-button.stop-button {
    background: var(--danger);
    color: var(--accent-contrast);
  }

  .composer-foot {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    margin-top: 5px;
    padding: 0 2px;
    color: var(--text-faint);
    font-size: 9px;
    line-height: 1.4;
  }

  .composer-foot span:last-child {
    text-align: right;
  }

  @media (max-width: 1120px) {
    .composer-foot span:first-child {
      display: none;
    }
    .composer-foot {
      justify-content: flex-end;
    }
  }

  @keyframes blink {
    50% {
      opacity: 0;
    }
  }

  @keyframes dot-bounce {
    0%,
    60%,
    100% {
      opacity: 0.35;
      transform: translateY(0);
    }
    30% {
      opacity: 1;
      transform: translateY(-3px);
    }
  }
</style>
