<script lang="ts">
  import { app } from '../state/app.svelte';
  import Icon from './Icon.svelte';

  const iconFor = {
    success: 'check-circle',
    error: 'x-circle',
    info: 'info',
  } as const;
</script>

<div class="toast-stack" aria-live="polite" aria-atomic="false">
  {#each app.toasts as toast (toast.id)}
    <div class="toast {toast.tone}" role="status">
      <span class="toast-icon"><Icon name={iconFor[toast.tone]} size={17} /></span>
      <span class="toast-message">{toast.message}</span>
      <button
        class="toast-close"
        type="button"
        aria-label="关闭提示"
        title="关闭提示"
        onclick={() => app.dismissToast(toast.id)}
      >
        <Icon name="x" size={13} />
      </button>
    </div>
  {/each}
</div>

<style>
  .toast-stack {
    position: fixed;
    right: 20px;
    bottom: 20px;
    z-index: 200;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    max-width: min(430px, calc(100vw - 40px));
    pointer-events: none;
  }

  .toast {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    max-width: 100%;
    padding: 11px 10px 11px 12px;
    border: 1px solid var(--border);
    border-radius: 11px;
    background: color-mix(in srgb, var(--surface-raised) 96%, transparent);
    color: var(--text);
    box-shadow: var(--shadow-pop);
    font-size: 12.5px;
    line-height: 1.5;
    pointer-events: auto;
    animation: toast-in 0.24s var(--ease) both;
  }

  .toast.success {
    border-left: 3px solid var(--success);
    padding-left: 10px;
  }

  .toast.error {
    border-left: 3px solid var(--danger);
    padding-left: 10px;
  }

  .toast.info {
    border-left: 3px solid var(--accent);
    padding-left: 10px;
  }

  .toast-icon {
    flex: none;
    margin-top: 1px;
    color: var(--accent-strong);
  }

  .toast.error .toast-icon {
    color: var(--danger);
  }

  .toast-message {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .toast-close {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 23px;
    height: 23px;
    margin: -2px -2px -2px 1px;
    border-radius: 6px;
    color: var(--text-faint);
  }

  .toast-close:hover {
    background: var(--surface-hover);
    color: var(--text-strong);
  }

  @keyframes toast-in {
    from {
      opacity: 0;
      transform: translateY(8px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
</style>
