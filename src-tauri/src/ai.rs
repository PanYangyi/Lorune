//! Minimal multi-provider LLM gateway.
//!
//! Plaintext API keys never leave the OS keychain. They are only read immediately
//! before a request, attached to that outbound request, and discarded from memory.
//! The frontend sends explicit document context; the model never gets filesystem
//! tools from this module.

use crate::error::{ApiError, ApiResult};
use eventsource_stream::Eventsource;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tauri::ipc::Channel;
use tauri::State;
use tauri::{AppHandle, Manager};
use tokio::sync::{watch, Mutex};

const KEYRING_SERVICE: &str = "com.jianmo.editor";
const EDIT_TOOL_NAME: &str = "propose_edits";
const MAX_MODELS: usize = 500;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderRef {
    pub id: String,
    pub name: String,
    /// "openai" (OpenAI-compatible) or "anthropic".
    pub protocol: String,
    pub base_url: String,
    pub model: String,
    #[serde(default)]
    pub max_tokens: Option<u32>,
    #[serde(default)]
    pub requires_key: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AiToolCall {
    pub id: String,
    pub name: String,
    /// JSON-encoded arguments, kept as a string just like the provider sends them.
    pub arguments: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiMessage {
    /// "system" | "user" | "assistant" | "tool"
    pub role: String,
    #[serde(default)]
    pub content: Option<String>,
    #[serde(default)]
    pub tool_calls: Option<Vec<AiToolCall>>,
    #[serde(default)]
    pub tool_call_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStreamRequest {
    pub request_id: String,
    pub provider: ProviderRef,
    pub messages: Vec<AiMessage>,
    #[serde(default)]
    pub system: String,
    /// Edit mode exposes the single `propose_edits` tool; Ask mode exposes no tools.
    #[serde(default)]
    pub allow_edits: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionTestResult {
    pub ok: bool,
    pub message: String,
    pub latency_ms: u64,
    pub models: Vec<ModelInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum AiEvent {
    TextDelta {
        delta: String,
    },
    ReasoningDelta {
        delta: String,
    },
    ToolCall {
        id: String,
        name: String,
        arguments: String,
    },
    Done {
        #[serde(rename = "stopReason")]
        stop_reason: String,
    },
    Cancelled,
    Error {
        code: String,
        message: String,
    },
}

pub struct AiState {
    client: reqwest::Client,
    streams: Mutex<HashMap<String, watch::Sender<bool>>>,
}

impl AiState {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .user_agent("JianMo/0.1.0")
            .build()
            .expect("failed to build HTTP client");
        Self {
            client,
            streams: Mutex::new(HashMap::new()),
        }
    }
}

fn validate_provider(provider: &ProviderRef) -> ApiResult<()> {
    if provider.id.trim().is_empty() || provider.id.chars().count() > 128 {
        return Err(ApiError::new("INVALID_PROVIDER", "提供商标识无效。"));
    }
    let base = provider.base_url.trim();
    if !(base.starts_with("https://") || base.starts_with("http://")) {
        return Err(ApiError::new(
            "INVALID_PROVIDER",
            "接口地址需要以 https:// 或 http:// 开头。",
        ));
    }
    if !matches!(provider.protocol.as_str(), "openai" | "anthropic") {
        return Err(ApiError::new(
            "UNSUPPORTED_PROTOCOL",
            "暂不支持这种接口协议。",
        ));
    }
    if let Some(max_tokens) = provider.max_tokens {
        if max_tokens == 0 || max_tokens > 100_000 {
            return Err(ApiError::new(
                "INVALID_PROVIDER",
                "最大输出 token 需要在 1 到 100000 之间。",
            ));
        }
    }
    Ok(())
}

fn has_version_suffix(base: &str) -> bool {
    let last = base.trim_end_matches('/').rsplit('/').next().unwrap_or("");
    let rest = last.strip_prefix('v').unwrap_or(last);
    !rest.is_empty() && rest.chars().all(|c| c.is_ascii_digit())
}

fn api_root(provider: &ProviderRef) -> String {
    let base = provider.base_url.trim().trim_end_matches('/').to_string();
    if has_version_suffix(&base) {
        base
    } else {
        format!("{base}/v1")
    }
}

fn chat_endpoint(provider: &ProviderRef) -> String {
    if provider.protocol == "anthropic" {
        format!("{}/messages", api_root(provider))
    } else {
        format!("{}/chat/completions", api_root(provider))
    }
}

fn models_endpoint(provider: &ProviderRef) -> String {
    format!("{}/models", api_root(provider))
}

fn header_value(value: &str, what: &str) -> ApiResult<reqwest::header::HeaderValue> {
    reqwest::header::HeaderValue::from_str(value)
        .map_err(|_| ApiError::new("INVALID_PROVIDER", format!("{what}包含无效字符。")))
}

fn attach_auth(
    mut builder: reqwest::RequestBuilder,
    provider: &ProviderRef,
    key: &str,
) -> ApiResult<reqwest::RequestBuilder> {
    if provider.protocol == "anthropic" {
        if !key.is_empty() {
            builder = builder.header("x-api-key", header_value(key, "API Key")?);
        }
        builder = builder.header("anthropic-version", "2023-06-01");
    } else if !key.is_empty() {
        builder = builder.header(
            "Authorization",
            header_value(&format!("Bearer {key}"), "API Key")?,
        );
    }
    Ok(builder)
}

fn keyring_entry(provider_id: &str) -> ApiResult<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, provider_id)
        .map_err(|e| ApiError::new("KEYCHAIN_ERROR", format!("无法访问系统钥匙串：{e}")))
}

fn stored_key(provider_id: &str) -> ApiResult<Option<String>> {
    match keyring_entry(provider_id)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(ApiError::new(
            "KEYCHAIN_ERROR",
            format!("无法读取系统钥匙串：{error}"),
        )),
    }
}

fn resolve_key(provider: &ProviderRef, explicit_key: Option<&str>) -> ApiResult<String> {
    let key = match explicit_key.map(str::trim).filter(|key| !key.is_empty()) {
        Some(key) => key.to_string(),
        None => stored_key(&provider.id)?.unwrap_or_default(),
    };
    if provider.requires_key && key.trim().is_empty() {
        return Err(ApiError::new(
            "MISSING_API_KEY",
            "还没有填写 API Key，请先在 AI 设置里保存密钥。",
        ));
    }
    Ok(key)
}

fn provider_error(status: reqwest::StatusCode, body: &str) -> ApiError {
    let detail = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|value| {
            value
                .pointer("/error/message")
                .and_then(Value::as_str)
                .or_else(|| value.get("message").and_then(Value::as_str))
                .map(str::to_string)
        })
        .unwrap_or_else(|| {
            let clean = body.split_whitespace().collect::<Vec<_>>().join(" ");
            clean.chars().take(360).collect()
        });
    let detail = if detail.is_empty() {
        "服务没有提供更多错误信息。".to_string()
    } else {
        detail
    };
    let (code, prefix) = if status == reqwest::StatusCode::UNAUTHORIZED
        || status == reqwest::StatusCode::FORBIDDEN
    {
        ("AUTH_FAILED", "认证失败，请检查 API Key 和模型权限。")
    } else if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        ("RATE_LIMITED", "请求过于频繁或额度不足，请稍后重试。")
    } else if status.is_server_error() {
        ("PROVIDER_UNAVAILABLE", "模型服务暂时不可用，请稍后重试。")
    } else {
        ("PROVIDER_ERROR", "模型服务返回了错误。")
    };
    ApiError::new(
        code,
        format!("{prefix}（HTTP {}）{detail}", status.as_u16()),
    )
}

async fn read_provider_json(response: reqwest::Response) -> ApiResult<Value> {
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|e| ApiError::new("PROVIDER_UNAVAILABLE", format!("读取模型服务响应失败：{e}")))?;
    if !status.is_success() {
        return Err(provider_error(status, &text));
    }
    serde_json::from_str(&text)
        .map_err(|_| ApiError::new("PROVIDER_ERROR", "模型服务返回的模型列表不是有效的 JSON。"))
}

fn models_from_json(value: &Value) -> Vec<ModelInfo> {
    let mut ids: Vec<String> = value
        .get("data")
        .and_then(Value::as_array)
        .or_else(|| value.get("models").and_then(Value::as_array))
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    item.get("id")
                        .and_then(Value::as_str)
                        .or_else(|| item.get("name").and_then(Value::as_str))
                        .or_else(|| item.as_str())
                        .map(str::to_string)
                })
                .collect()
        })
        .unwrap_or_default();
    ids.sort_by_key(|id| id.to_lowercase());
    ids.dedup();
    ids.truncate(MAX_MODELS);
    ids.into_iter().map(|id| ModelInfo { id }).collect()
}

async fn fetch_models(
    client: &reqwest::Client,
    provider: &ProviderRef,
    key: &str,
) -> ApiResult<Vec<ModelInfo>> {
    let endpoint = models_endpoint(provider);
    let builder = client
        .get(endpoint)
        .timeout(Duration::from_secs(20))
        .header("Accept", "application/json");
    let builder = attach_auth(builder, provider, key)?;
    let response = builder.send().await.map_err(|e| {
        ApiError::new(
            "PROVIDER_UNAVAILABLE",
            format!("无法连接到模型服务：{}", friendly_reqwest(&e)),
        )
    })?;
    Ok(models_from_json(&read_provider_json(response).await?))
}

fn friendly_reqwest(error: &reqwest::Error) -> String {
    if error.is_timeout() {
        "请求超时".into()
    } else if error.is_connect() {
        "无法建立连接，请检查网络或接口地址".into()
    } else {
        error.to_string()
    }
}

#[tauri::command]
pub fn ai_has_api_key(provider_id: String) -> ApiResult<bool> {
    if provider_id.trim().is_empty() {
        return Ok(false);
    }
    Ok(stored_key(&provider_id)?.is_some())
}

#[tauri::command]
pub fn ai_set_api_key(provider_id: String, api_key: String) -> ApiResult<()> {
    if provider_id.trim().is_empty() {
        return Err(ApiError::new("INVALID_PROVIDER", "提供商标识无效。"));
    }
    let entry = keyring_entry(&provider_id)?;
    if api_key.trim().is_empty() {
        return match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(ApiError::new(
                "KEYCHAIN_ERROR",
                format!("无法清除系统钥匙串中的密钥：{error}"),
            )),
        };
    }
    entry.set_password(api_key.trim()).map_err(|error| {
        ApiError::new(
            "KEYCHAIN_ERROR",
            format!("无法保存密钥到系统钥匙串：{error}"),
        )
    })
}

#[tauri::command]
pub fn ai_delete_api_key(provider_id: String) -> ApiResult<()> {
    let entry = keyring_entry(&provider_id)?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(ApiError::new(
            "KEYCHAIN_ERROR",
            format!("无法清除系统钥匙串中的密钥：{error}"),
        )),
    }
}

#[tauri::command]
pub async fn ai_list_models(
    provider: ProviderRef,
    api_key: Option<String>,
    state: State<'_, AiState>,
) -> ApiResult<Vec<ModelInfo>> {
    validate_provider(&provider)?;
    let key = resolve_key(&provider, api_key.as_deref())?;
    fetch_models(&state.client, &provider, &key).await
}

#[tauri::command]
pub async fn ai_test_connection(
    provider: ProviderRef,
    api_key: Option<String>,
    state: State<'_, AiState>,
) -> ApiResult<ConnectionTestResult> {
    validate_provider(&provider)?;
    let key = resolve_key(&provider, api_key.as_deref())?;
    let started = Instant::now();
    let models = fetch_models(&state.client, &provider, &key).await?;
    let latency_ms = started.elapsed().as_millis() as u64;
    let message = if models.is_empty() {
        "连接成功，但服务没有返回可选模型。你仍可以手动填写模型名称。".to_string()
    } else {
        format!("连接成功，读取到 {} 个模型。", models.len())
    };
    Ok(ConnectionTestResult {
        ok: true,
        message,
        latency_ms,
        models,
    })
}

fn edit_tool_description() -> &'static str {
    "Suggests one or more precise replacements to the user's current document. Use this only in Edit mode. Every oldText must be an exact, unique substring of the current document and anchors must be provided in top-to-bottom order. The app validates the anchors and asks the user to approve a diff; nothing is written directly."
}

fn edit_tool_parameters() -> Value {
    json!({
        "type": "object",
        "properties": {
            "summary": {
                "type": "string",
                "description": "A one-sentence Chinese summary of the proposed change."
            },
            "edits": {
                "type": "array",
                "minItems": 1,
                "items": {
                    "type": "object",
                    "properties": {
                        "oldText": {
                            "type": "string",
                            "description": "Exact text copied from the current document. It must occur exactly once and be non-empty."
                        },
                        "newText": {
                            "type": "string",
                            "description": "Replacement text. May be empty to delete the anchored text."
                        }
                    },
                    "required": ["oldText", "newText"],
                    "additionalProperties": false
                }
            }
        },
        "required": ["summary", "edits"],
        "additionalProperties": false
    })
}

fn openai_tools() -> Value {
    json!([{
        "type": "function",
        "function": {
            "name": EDIT_TOOL_NAME,
            "description": edit_tool_description(),
            "parameters": edit_tool_parameters()
        }
    }])
}

fn anthropic_tools() -> Value {
    json!([{
        "name": EDIT_TOOL_NAME,
        "description": edit_tool_description(),
        "input_schema": edit_tool_parameters()
    }])
}

fn openai_messages(request: &AiStreamRequest) -> Vec<Value> {
    let mut messages = Vec::new();
    if !request.system.trim().is_empty() {
        messages.push(json!({"role": "system", "content": request.system}));
    }
    for message in &request.messages {
        let role = message.role.as_str();
        if role == "system" {
            if let Some(content) = &message.content {
                messages.push(json!({"role": "system", "content": content}));
            }
        } else if role == "assistant" {
            let mut item = json!({"role": "assistant"});
            if let Some(content) = &message.content {
                if !content.is_empty() || message.tool_calls.is_none() {
                    item["content"] = json!(content);
                } else {
                    item["content"] = Value::Null;
                }
            } else if message.tool_calls.is_some() {
                item["content"] = Value::Null;
            }
            if let Some(calls) = &message.tool_calls {
                let calls_json: Vec<Value> = calls
                    .iter()
                    .map(|call| {
                        json!({
                            "id": call.id,
                            "type": "function",
                            "function": {
                                "name": call.name,
                                "arguments": call.arguments
                            }
                        })
                    })
                    .collect();
                item["tool_calls"] = json!(calls_json);
            }
            messages.push(item);
        } else if role == "tool" {
            messages.push(json!({
                "role": "tool",
                "tool_call_id": message.tool_call_id.clone().unwrap_or_default(),
                "content": message.content.clone().unwrap_or_default()
            }));
        } else if role == "user" {
            messages.push(json!({
                "role": "user",
                "content": message.content.clone().unwrap_or_default()
            }));
        }
    }
    messages
}

fn anthropic_messages(request: &AiStreamRequest) -> Vec<Value> {
    // Anthropic uses user/assistant turns whose content is an array of blocks.
    // Consecutive tool results belong in one user turn.
    let mut messages: Vec<Value> = Vec::new();
    let mut roles: Vec<String> = Vec::new();
    let mut blocks: Vec<Vec<Value>> = Vec::new();

    let push_blocks = |role: &str,
                       new_blocks: Vec<Value>,
                       messages: &mut Vec<Value>,
                       roles: &mut Vec<String>,
                       blocks: &mut Vec<Vec<Value>>| {
        if let (Some(last_role), Some(last_blocks)) = (roles.last_mut(), blocks.last_mut()) {
            if last_role == role {
                last_blocks.extend(new_blocks);
                return;
            }
        }
        roles.push(role.to_string());
        blocks.push(new_blocks.clone());
        messages.push(Value::Null);
    };

    for message in &request.messages {
        match message.role.as_str() {
            "system" => {}
            "user" => {
                push_blocks(
                    "user",
                    vec![
                        json!({"type": "text", "text": message.content.clone().unwrap_or_default()}),
                    ],
                    &mut messages,
                    &mut roles,
                    &mut blocks,
                );
            }
            "assistant" => {
                let mut content_blocks = Vec::new();
                if let Some(text) = message.content.as_deref() {
                    if !text.is_empty() {
                        content_blocks.push(json!({"type": "text", "text": text}));
                    }
                }
                if let Some(calls) = &message.tool_calls {
                    for call in calls {
                        let input: Value =
                            serde_json::from_str(&call.arguments).unwrap_or_else(|_| json!({}));
                        content_blocks.push(json!({
                            "type": "tool_use",
                            "id": call.id,
                            "name": call.name,
                            "input": input
                        }));
                    }
                }
                if content_blocks.is_empty() {
                    content_blocks.push(json!({"type": "text", "text": ""}));
                }
                push_blocks(
                    "assistant",
                    content_blocks,
                    &mut messages,
                    &mut roles,
                    &mut blocks,
                );
            }
            "tool" => {
                push_blocks(
                    "user",
                    vec![json!({
                        "type": "tool_result",
                        "tool_use_id": message.tool_call_id.clone().unwrap_or_default(),
                        "content": message.content.clone().unwrap_or_default()
                    })],
                    &mut messages,
                    &mut roles,
                    &mut blocks,
                );
            }
            _ => {}
        }
    }
    let indexed_roles = roles;
    messages
        .into_iter()
        .zip(blocks)
        .map(|(_, blocks)| json!({"role": "user", "content": blocks}))
        .enumerate()
        .map(|(index, mut item)| {
            item["role"] = json!(indexed_roles[index]);
            item
        })
        .collect()
}

fn openai_body(request: &AiStreamRequest) -> Value {
    let mut body = json!({
        "model": request.provider.model,
        "messages": openai_messages(request),
        "stream": true
    });
    if let Some(max_tokens) = request.provider.max_tokens {
        body["max_tokens"] = json!(max_tokens);
    }
    if request.allow_edits {
        body["tools"] = openai_tools();
        body["tool_choice"] = json!("auto");
    }
    body
}

fn anthropic_body(request: &AiStreamRequest) -> Value {
    let mut body = json!({
        "model": request.provider.model,
        "max_tokens": request.provider.max_tokens.unwrap_or(4096),
        "messages": anthropic_messages(request),
        "stream": true
    });
    if !request.system.trim().is_empty() {
        body["system"] = json!(request.system);
    }
    if request.allow_edits {
        body["tools"] = anthropic_tools();
    }
    body
}

#[derive(Default, Debug)]
struct PendingCall {
    id: String,
    name: String,
    arguments: String,
}

#[derive(Default)]
struct StreamAccumulator {
    calls: BTreeMap<usize, PendingCall>,
    finish_reason: Option<String>,
}

impl StreamAccumulator {
    fn tool_events(&self) -> Vec<AiEvent> {
        self.calls
            .values()
            .filter(|call| !call.name.is_empty())
            .enumerate()
            .map(|(index, call)| AiEvent::ToolCall {
                id: if call.id.is_empty() {
                    format!("call_{index}")
                } else {
                    call.id.clone()
                },
                name: call.name.clone(),
                arguments: call.arguments.clone(),
            })
            .collect()
    }
}

fn normalize_stop_reason(reason: Option<&str>, has_tool_calls: bool) -> &'static str {
    if has_tool_calls {
        return "tool_calls";
    }
    match reason.unwrap_or("") {
        "tool_calls" | "function_call" | "tool_use" => "tool_calls",
        "length" | "max_tokens" => "length",
        "content_filter" => "content_filter",
        "refusal" => "refusal",
        "stop_sequence" => "stop_sequence",
        _ => "stop",
    }
}

fn handle_openai_chunk(
    data: &str,
    accumulator: &mut StreamAccumulator,
    send: &mut impl FnMut(AiEvent),
) -> ApiResult<()> {
    if data.trim() == "[DONE]" {
        return Ok(());
    }
    let value: Value = match serde_json::from_str(data) {
        Ok(value) => value,
        Err(_) => return Ok(()),
    };
    if let Some(error) = value.get("error") {
        let message = error
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("模型服务在生成过程中返回了错误。");
        return Err(ApiError::new("PROVIDER_ERROR", message.to_string()));
    }
    let Some(choice) = value.get("choices").and_then(|c| c.get(0)) else {
        return Ok(());
    };
    if let Some(reason) = choice.get("finish_reason").and_then(Value::as_str) {
        accumulator.finish_reason = Some(reason.to_string());
    }
    let Some(delta) = choice.get("delta") else {
        return Ok(());
    };
    if let Some(text) = delta.get("content").and_then(Value::as_str) {
        if !text.is_empty() {
            send(AiEvent::TextDelta {
                delta: text.to_string(),
            });
        }
    }
    let reasoning = delta
        .get("reasoning_content")
        .and_then(Value::as_str)
        .or_else(|| delta.get("reasoning").and_then(Value::as_str));
    if let Some(text) = reasoning {
        if !text.is_empty() {
            send(AiEvent::ReasoningDelta {
                delta: text.to_string(),
            });
        }
    }
    if let Some(calls) = delta.get("tool_calls").and_then(Value::as_array) {
        for call in calls {
            let index = call.get("index").and_then(Value::as_u64).unwrap_or(0) as usize;
            let pending = accumulator.calls.entry(index).or_default();
            if let Some(id) = call.get("id").and_then(Value::as_str) {
                if !id.is_empty() {
                    pending.id = id.to_string();
                }
            }
            if let Some(function) = call.get("function") {
                if let Some(name) = function.get("name").and_then(Value::as_str) {
                    if !name.is_empty() {
                        pending.name.push_str(name);
                    }
                }
                if let Some(arguments) = function.get("arguments").and_then(Value::as_str) {
                    pending.arguments.push_str(arguments);
                }
            }
        }
    }
    Ok(())
}

fn handle_anthropic_chunk(
    data: &str,
    accumulator: &mut StreamAccumulator,
    send: &mut impl FnMut(AiEvent),
) -> ApiResult<()> {
    let value: Value = match serde_json::from_str(data) {
        Ok(value) => value,
        Err(_) => return Ok(()),
    };
    let kind = value.get("type").and_then(Value::as_str).unwrap_or("");
    match kind {
        "error" => {
            let message = value
                .pointer("/error/message")
                .and_then(Value::as_str)
                .unwrap_or("模型服务在生成过程中返回了错误。");
            return Err(ApiError::new("PROVIDER_ERROR", message.to_string()));
        }
        "message_start" => {
            if let Some(reason) = value
                .pointer("/message/stop_reason")
                .and_then(Value::as_str)
            {
                accumulator.finish_reason = Some(reason.to_string());
            }
        }
        "message_delta" => {
            if let Some(reason) = value.pointer("/delta/stop_reason").and_then(Value::as_str) {
                accumulator.finish_reason = Some(reason.to_string());
            }
        }
        "content_block_start" => {
            let index = value.get("index").and_then(Value::as_u64).unwrap_or(0) as usize;
            if let Some(block) = value.get("content_block") {
                if block.get("type").and_then(Value::as_str) == Some("tool_use") {
                    let pending = accumulator.calls.entry(index).or_default();
                    pending.id = block
                        .get("id")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    pending.name = block
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                } else if block.get("type").and_then(Value::as_str) == Some("text") {
                    if let Some(text) = block.get("text").and_then(Value::as_str) {
                        if !text.is_empty() {
                            send(AiEvent::TextDelta {
                                delta: text.to_string(),
                            });
                        }
                    }
                }
            }
        }
        "content_block_delta" => {
            let index = value.get("index").and_then(Value::as_u64).unwrap_or(0) as usize;
            if let Some(delta) = value.get("delta") {
                match delta.get("type").and_then(Value::as_str).unwrap_or("") {
                    "text_delta" => {
                        if let Some(text) = delta.get("text").and_then(Value::as_str) {
                            if !text.is_empty() {
                                send(AiEvent::TextDelta {
                                    delta: text.to_string(),
                                });
                            }
                        }
                    }
                    "thinking_delta" => {
                        if let Some(text) = delta.get("thinking").and_then(Value::as_str) {
                            if !text.is_empty() {
                                send(AiEvent::ReasoningDelta {
                                    delta: text.to_string(),
                                });
                            }
                        }
                    }
                    "input_json_delta" => {
                        if let Some(partial) = delta.get("partial_json").and_then(Value::as_str) {
                            accumulator
                                .calls
                                .entry(index)
                                .or_default()
                                .arguments
                                .push_str(partial);
                        }
                    }
                    _ => {}
                }
            }
        }
        "message_stop" if accumulator.finish_reason.is_none() => {
            accumulator.finish_reason = Some("stop".into());
        }
        _ => {}
    }
    Ok(())
}

async fn run_stream(
    client: &reqwest::Client,
    request: &AiStreamRequest,
    key: &str,
    on_event: &Channel<AiEvent>,
) -> ApiResult<()> {
    let mut emit = |event: AiEvent| {
        let _ = on_event.send(event);
    };
    consume_stream(client, request, key, &mut emit).await
}

/// The HTTP/SSE transport, separated from Tauri's `Channel` so that it can be
/// exercised against a loopback server in tests without a running app window.
async fn consume_stream<F>(
    client: &reqwest::Client,
    request: &AiStreamRequest,
    key: &str,
    emit: &mut F,
) -> ApiResult<()>
where
    F: FnMut(AiEvent),
{
    let is_anthropic = request.provider.protocol == "anthropic";
    let endpoint = chat_endpoint(&request.provider);
    let body = if is_anthropic {
        anthropic_body(request)
    } else {
        openai_body(request)
    };
    let builder = client
        .post(endpoint)
        .header("Accept", "text/event-stream")
        .header("Content-Type", "application/json")
        .json(&body);
    let builder = attach_auth(builder, &request.provider, key)?;
    let response = builder.send().await.map_err(|e| {
        ApiError::new(
            "PROVIDER_UNAVAILABLE",
            format!("无法连接到模型服务：{}", friendly_reqwest(&e)),
        )
    })?;
    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(provider_error(status, &body));
    }

    let mut stream = response.bytes_stream().eventsource();
    let mut accumulator = StreamAccumulator::default();
    let mut send = |event: AiEvent| emit(event);

    while let Some(next) = stream.next().await {
        match next {
            Ok(event) => {
                let data = event.data;
                if data.trim().is_empty() || data.trim() == "[DONE]" {
                    if data.trim() == "[DONE]" && !is_anthropic {
                        break;
                    }
                    continue;
                }
                if is_anthropic {
                    handle_anthropic_chunk(&data, &mut accumulator, &mut send)?;
                } else {
                    handle_openai_chunk(&data, &mut accumulator, &mut send)?;
                }
                if is_anthropic
                    && serde_json::from_str::<Value>(&data)
                        .ok()
                        .and_then(|value| {
                            value
                                .get("type")
                                .and_then(Value::as_str)
                                .map(|s| s == "message_stop")
                        })
                        .unwrap_or(false)
                {
                    break;
                }
            }
            Err(error) => {
                return Err(ApiError::new(
                    "STREAM_INTERRUPTED",
                    format!("生成流中断：{error}"),
                ))
            }
        }
    }

    let tool_events = accumulator.tool_events();
    let has_tools = !tool_events.is_empty();
    for event in tool_events {
        send(event);
    }
    send(AiEvent::Done {
        stop_reason: normalize_stop_reason(accumulator.finish_reason.as_deref(), has_tools).into(),
    });
    Ok(())
}

async fn wait_for_cancel(mut receiver: watch::Receiver<bool>) {
    loop {
        if *receiver.borrow() {
            return;
        }
        if receiver.changed().await.is_err() {
            return;
        }
    }
}

fn validate_stream_request(request: &AiStreamRequest) -> ApiResult<()> {
    if request.request_id.trim().is_empty() || request.request_id.chars().count() > 128 {
        return Err(ApiError::new("INVALID_REQUEST", "请求标识无效。"));
    }
    validate_provider(&request.provider)?;
    if request.provider.model.trim().is_empty() {
        return Err(ApiError::new("INVALID_PROVIDER", "请先填写模型名称。"));
    }
    if request.messages.is_empty() {
        return Err(ApiError::new("INVALID_REQUEST", "没有可发送的消息。"));
    }
    if request.messages.len() > 200 {
        return Err(ApiError::new(
            "INVALID_REQUEST",
            "对话轮次太长了，请清空对话后重试。",
        ));
    }
    Ok(())
}

#[tauri::command]
pub async fn ai_stream(
    request: AiStreamRequest,
    on_event: Channel<AiEvent>,
    state: State<'_, AiState>,
) -> ApiResult<()> {
    validate_stream_request(&request)?;
    let key = match resolve_key(&request.provider, None) {
        Ok(key) => key,
        Err(error) => {
            let _ = on_event.send(AiEvent::Error {
                code: error.code.clone(),
                message: error.message.clone(),
            });
            return Ok(());
        }
    };

    let (cancel_tx, cancel_rx) = watch::channel(false);
    {
        let mut streams = state.streams.lock().await;
        if streams.contains_key(&request.request_id) {
            let _ = on_event.send(AiEvent::Error {
                code: "STREAM_ACTIVE".into(),
                message: "这个请求已经在进行中。".into(),
            });
            return Ok(());
        }
        streams.insert(request.request_id.clone(), cancel_tx);
    }

    let result = tokio::select! {
        result = run_stream(&state.client, &request, &key, &on_event) => result,
        _ = wait_for_cancel(cancel_rx) => Err(ApiError::new("CANCELLED", "已停止生成。")),
    };
    state.streams.lock().await.remove(&request.request_id);
    if let Err(error) = result {
        let _ = on_event.send(if error.code == "CANCELLED" {
            AiEvent::Cancelled
        } else {
            AiEvent::Error {
                code: error.code,
                message: error.message,
            }
        });
    }
    Ok(())
}

#[tauri::command]
pub async fn ai_cancel(request_id: String, state: State<'_, AiState>) -> ApiResult<bool> {
    let streams = state.streams.lock().await;
    if let Some(sender) = streams.get(&request_id) {
        let _ = sender.send(true);
        Ok(true)
    } else {
        Ok(false)
    }
}

fn history_file(app: &AppHandle, key: &str) -> ApiResult<PathBuf> {
    if key.trim().is_empty() || key.chars().count() > 4096 {
        return Err(ApiError::new("INVALID_REQUEST", "对话记录标识无效。"));
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| ApiError::new("STATE_ERROR", "无法定位应用数据目录。"))?
        .join("chats");
    fs::create_dir_all(&dir)
        .map_err(|e| ApiError::new("WRITE_FAILED", format!("无法创建对话记录目录：{e}")))?;
    let digest = Sha256::digest(key.as_bytes());
    let name: String = digest.iter().map(|byte| format!("{byte:02x}")).collect();
    Ok(dir.join(format!("{name}.json")))
}

#[tauri::command]
pub fn ai_load_chat_history(key: String, app: AppHandle) -> ApiResult<Option<String>> {
    let file = history_file(&app, &key)?;
    match fs::read_to_string(&file) {
        Ok(content) if content.len() <= 8 * 1024 * 1024 => Ok(Some(content)),
        Ok(_) => Ok(None),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(ApiError::new(
            "READ_FAILED",
            format!("无法读取对话记录：{error}"),
        )),
    }
}

#[tauri::command]
pub fn ai_save_chat_history(key: String, content: String, app: AppHandle) -> ApiResult<()> {
    if content.len() > 8 * 1024 * 1024 {
        return Err(ApiError::new(
            "FILE_TOO_LARGE",
            "对话记录超过 8 MB，未保存。",
        ));
    }
    let file = history_file(&app, &key)?;
    let dir = file
        .parent()
        .ok_or_else(|| ApiError::new("STATE_ERROR", "无法定位对话记录目录。"))?;
    let mut temporary = tempfile::NamedTempFile::new_in(dir)
        .map_err(|e| ApiError::new("WRITE_FAILED", format!("无法写入对话记录：{e}")))?;
    temporary
        .write_all(content.as_bytes())
        .and_then(|_| temporary.as_file().sync_all())
        .map_err(|e| ApiError::new("WRITE_FAILED", format!("无法写入对话记录：{e}")))?;
    temporary
        .persist(&file)
        .map_err(|e| ApiError::new("WRITE_FAILED", format!("无法保存对话记录：{e}")))?;
    Ok(())
}

#[tauri::command]
pub fn ai_clear_chat_history(key: String, app: AppHandle) -> ApiResult<()> {
    let file = history_file(&app, &key)?;
    match fs::remove_file(&file) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(ApiError::new(
            "WRITE_FAILED",
            format!("无法清除对话记录：{error}"),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn provider(protocol: &str, base_url: &str) -> ProviderRef {
        ProviderRef {
            id: "test".into(),
            name: "Test".into(),
            protocol: protocol.into(),
            base_url: base_url.into(),
            model: "model".into(),
            max_tokens: Some(100),
            requires_key: false,
        }
    }

    #[test]
    fn endpoints_handle_versioned_and_unversioned_bases() {
        assert_eq!(
            chat_endpoint(&provider("openai", "https://api.openai.com/v1")),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            chat_endpoint(&provider("openai", "https://api.deepseek.com/")),
            "https://api.deepseek.com/v1/chat/completions"
        );
        assert_eq!(
            chat_endpoint(&provider("openai", "https://open.bigmodel.cn/api/paas/v4")),
            "https://open.bigmodel.cn/api/paas/v4/chat/completions"
        );
        assert_eq!(
            chat_endpoint(&provider("anthropic", "https://api.anthropic.com")),
            "https://api.anthropic.com/v1/messages"
        );
        assert_eq!(
            chat_endpoint(&provider("anthropic", "https://api.anthropic.com/v1")),
            "https://api.anthropic.com/v1/messages"
        );
    }

    #[test]
    fn openai_accumulates_streamed_tool_arguments() {
        let mut accumulator = StreamAccumulator::default();
        let mut events = Vec::new();
        handle_openai_chunk(
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"propose_edits","arguments":"{\"summary\":"}}]}}]}"#,
            &mut accumulator,
            &mut |event| events.push(event),
        )
        .unwrap();
        handle_openai_chunk(
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\"ok\",\"edits\":[]}"}}]},"finish_reason":"tool_calls"}]}"#,
            &mut accumulator,
            &mut |event| events.push(event),
        )
        .unwrap();
        let calls = accumulator.tool_events();
        assert_eq!(calls.len(), 1);
        match &calls[0] {
            AiEvent::ToolCall {
                id,
                name,
                arguments,
            } => {
                assert_eq!(id, "call_1");
                assert_eq!(name, "propose_edits");
                assert_eq!(arguments, "{\"summary\":\"ok\",\"edits\":[]}");
            }
            _ => panic!("expected tool call"),
        }
        assert_eq!(
            normalize_stop_reason(accumulator.finish_reason.as_deref(), true),
            "tool_calls"
        );
    }

    #[test]
    fn openai_text_and_reasoning_deltas_are_emitted() {
        let mut accumulator = StreamAccumulator::default();
        let mut events = Vec::new();
        handle_openai_chunk(
            r#"{"choices":[{"delta":{"content":"你好","reasoning_content":"思考"}}]}"#,
            &mut accumulator,
            &mut |event| events.push(event),
        )
        .unwrap();
        assert!(matches!(&events[0], AiEvent::TextDelta { delta } if delta == "你好"));
        assert!(matches!(&events[1], AiEvent::ReasoningDelta { delta } if delta == "思考"));
    }

    #[test]
    fn anthropic_stream_accumulates_tool_input() {
        let mut accumulator = StreamAccumulator::default();
        let mut events = Vec::new();
        handle_anthropic_chunk(
            r#"{"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"propose_edits","input":{}}}"#,
            &mut accumulator,
            &mut |event| events.push(event),
        )
        .unwrap();
        handle_anthropic_chunk(
            r#"{"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\"summary\":\"x\"}"}}"#,
            &mut accumulator,
            &mut |event| events.push(event),
        )
        .unwrap();
        handle_anthropic_chunk(
            r#"{"type":"message_delta","delta":{"stop_reason":"tool_use"}}"#,
            &mut accumulator,
            &mut |event| events.push(event),
        )
        .unwrap();
        let calls = accumulator.tool_events();
        assert!(matches!(&calls[0], AiEvent::ToolCall { name, .. } if name == "propose_edits"));
        assert_eq!(
            normalize_stop_reason(accumulator.finish_reason.as_deref(), true),
            "tool_calls"
        );
    }

    #[test]
    fn anthropic_messages_group_tool_results() {
        let request = AiStreamRequest {
            request_id: "req".into(),
            provider: provider("anthropic", "https://api.anthropic.com"),
            system: "Use Chinese.".into(),
            messages: vec![
                AiMessage {
                    role: "user".into(),
                    content: Some("原文".into()),
                    tool_calls: None,
                    tool_call_id: None,
                },
                AiMessage {
                    role: "assistant".into(),
                    content: Some("我来看看".into()),
                    tool_calls: Some(vec![AiToolCall {
                        id: "toolu_1".into(),
                        name: "propose_edits".into(),
                        arguments: r#"{"summary":"x","edits":[]}"#.into(),
                    }]),
                    tool_call_id: None,
                },
                AiMessage {
                    role: "tool".into(),
                    content: Some("ok".into()),
                    tool_calls: None,
                    tool_call_id: Some("toolu_1".into()),
                },
            ],
            allow_edits: true,
        };
        let messages = anthropic_messages(&request);
        assert_eq!(messages.len(), 3);
        assert_eq!(messages[2]["role"], "user");
        assert_eq!(messages[2]["content"][0]["type"], "tool_result");
        assert_eq!(messages[2]["content"][0]["tool_use_id"], "toolu_1");
    }

    #[test]
    fn models_are_sorted_deduped_and_capped() {
        let value = json!({"data":[{"id":"z"},{"id":"a"},{"id":"a"}]});
        let models = models_from_json(&value);
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].id, "a");
        assert_eq!(models[1].id, "z");
    }

    // --- HTTP/SSE transport against a loopback server -----------------------
    //
    // These tests exercise the real reqwest request, headers, body, status
    // handling and SSE parser rather than calling the chunk handlers directly.

    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    struct LoopbackServer {
        base_url: String,
        captured: Arc<Mutex<String>>,
    }

    fn read_http_request(socket: &mut std::net::TcpStream) -> String {
        socket
            .set_read_timeout(Some(Duration::from_secs(10)))
            .unwrap();
        let mut collected = Vec::new();
        let mut buffer = [0u8; 4096];
        loop {
            let read = socket.read(&mut buffer).expect("read loopback request");
            if read == 0 {
                break;
            }
            collected.extend_from_slice(&buffer[..read]);
            if let Some(position) = collected
                .windows(4)
                .position(|window| window == b"\r\n\r\n")
            {
                let body_start = position + 4;
                let headers = String::from_utf8_lossy(&collected[..position]).to_ascii_lowercase();
                let content_length = headers
                    .lines()
                    .find_map(|line| {
                        let (name, value) = line.split_once(':')?;
                        if name.trim() == "content-length" {
                            value.trim().parse::<usize>().ok()
                        } else {
                            None
                        }
                    })
                    .unwrap_or(0);
                if collected.len() >= body_start + content_length {
                    break;
                }
            }
        }
        String::from_utf8_lossy(&collected).into_owned()
    }

    impl LoopbackServer {
        fn start(status: u16, content_type: &str, body: String) -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback server");
            let address = listener.local_addr().unwrap();
            let captured = Arc::new(Mutex::new(String::new()));
            let sink = Arc::clone(&captured);
            let content_type = content_type.to_string();
            std::thread::spawn(move || {
                let (mut socket, _) = listener.accept().expect("accept loopback client");
                let request = read_http_request(&mut socket);
                *sink.lock().unwrap() = request;
                let reason = match status {
                    200 => "OK",
                    401 => "Unauthorized",
                    _ => "Error",
                };
                let head = format!(
                    "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                socket.write_all(head.as_bytes()).unwrap();
                socket.write_all(body.as_bytes()).unwrap();
                socket.flush().unwrap();
            });
            Self {
                base_url: format!("http://{address}/v1"),
                captured,
            }
        }

        fn request_text(&self) -> String {
            self.captured.lock().unwrap().clone()
        }
    }

    fn read_request_parts(server: &LoopbackServer) -> (String, Value) {
        let captured = server.request_text();
        let (headers, body) = captured
            .split_once("\r\n\r\n")
            .expect("request has headers and body");
        let payload: Value = serde_json::from_str(body).expect("request body is JSON");
        (headers.to_ascii_lowercase(), payload)
    }

    fn stream_request(protocol: &str, base_url: &str) -> AiStreamRequest {
        let mut provider = provider(protocol, base_url);
        provider.requires_key = true;
        AiStreamRequest {
            request_id: "req-http-test".into(),
            provider,
            messages: vec![AiMessage {
                role: "user".into(),
                content: Some("请修改这一段。".into()),
                tool_calls: None,
                tool_call_id: None,
            }],
            system: "system prompt".into(),
            allow_edits: true,
        }
    }

    #[test]
    fn ask_mode_never_sends_edit_tools() {
        let mut request = stream_request("openai", "https://example.test/v1");
        request.allow_edits = false;
        let openai = openai_body(&request);
        assert!(openai.get("tools").is_none());
        assert!(openai.get("tool_choice").is_none());

        request.provider.protocol = "anthropic".into();
        let anthropic = anthropic_body(&request);
        assert!(anthropic.get("tools").is_none());
        assert_eq!(anthropic["system"], "system prompt");
    }

    #[test]
    fn connection_failure_mentions_network_in_plain_language() {
        let request = stream_request("openai", "http://127.0.0.1:9/v1");
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_millis(500))
            .build()
            .unwrap();
        let error = runtime
            .block_on(consume_stream(
                &client,
                &request,
                "sk-test",
                &mut |_event| {},
            ))
            .expect_err("connecting to a closed port must fail");
        assert_eq!(error.code, "PROVIDER_UNAVAILABLE");
        assert!(error.message.contains("无法连接到模型服务"));
    }

    #[tokio::test]
    async fn models_http_request_uses_bearer_auth_and_parses_response() {
        let server = LoopbackServer::start(
            200,
            "application/json",
            r#"{"data":[{"id":"deepseek-reasoner"},{"id":"deepseek-chat"}]}"#.to_string(),
        );
        let provider = provider("openai", &server.base_url);
        let client = reqwest::Client::new();
        let models = fetch_models(&client, &provider, "sk-test").await.unwrap();
        assert_eq!(
            models
                .iter()
                .map(|model| model.id.as_str())
                .collect::<Vec<_>>(),
            vec!["deepseek-chat", "deepseek-reasoner"]
        );
        let captured = server.request_text();
        let headers = captured
            .split_once("\r\n\r\n")
            .unwrap()
            .0
            .to_ascii_lowercase();
        assert!(headers.starts_with("get /v1/models "));
        assert!(headers.contains("\r\nauthorization: bearer sk-test"));
        assert!(headers.contains("\r\naccept: application/json"));
    }

    #[tokio::test]
    async fn models_http_401_maps_to_auth_failed() {
        let server = LoopbackServer::start(
            401,
            "application/json",
            r#"{"error":{"message":"bad key"}}"#.to_string(),
        );
        let provider = provider("openai", &server.base_url);
        let error = fetch_models(&reqwest::Client::new(), &provider, "sk-bad")
            .await
            .expect_err("401 must fail");
        assert_eq!(error.code, "AUTH_FAILED");
        assert!(error.message.contains("HTTP 401"));
        assert!(error.message.contains("bad key"));
    }

    #[tokio::test]
    async fn openai_sse_http_stream_emits_text_reasoning_tool_and_done() {
        let chunks = [
            json!({"choices":[{"delta":{"content":"你好"}}]}),
            json!({"choices":[{"delta":{"reasoning_content":"先看原文"}}]}),
            json!({"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"propose_edits","arguments":"{\"summary\":\"s\","}}]}}]}),
            json!({"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\"edits\":[{\"oldText\":\"a\",\"newText\":\"b\"}]}"}}]}}]}),
            json!({"choices":[{"delta":{},"finish_reason":"tool_calls"}]}),
        ];
        let mut body = chunks
            .iter()
            .map(|chunk| format!("data: {chunk}\n\n"))
            .collect::<String>();
        body.push_str("data: [DONE]\n\n");
        let server = LoopbackServer::start(200, "text/event-stream", body);
        let request = stream_request("openai", &server.base_url);
        let mut events = Vec::new();
        consume_stream(&reqwest::Client::new(), &request, "sk-test", &mut |event| {
            events.push(event)
        })
        .await
        .unwrap();

        assert!(events
            .iter()
            .any(|event| matches!(event, AiEvent::TextDelta { delta } if delta == "你好")));
        assert!(events.iter().any(
            |event| matches!(event, AiEvent::ReasoningDelta { delta } if delta == "先看原文")
        ));
        let tool = events
            .iter()
            .find_map(|event| match event {
                AiEvent::ToolCall {
                    id,
                    name,
                    arguments,
                } => Some((id.as_str(), name.as_str(), arguments.as_str())),
                _ => None,
            })
            .expect("a tool call event");
        assert_eq!(tool.0, "call_1");
        assert_eq!(tool.1, "propose_edits");
        assert_eq!(
            tool.2,
            r#"{"summary":"s","edits":[{"oldText":"a","newText":"b"}]}"#
        );
        assert!(matches!(
            events.last(),
            Some(AiEvent::Done { stop_reason }) if stop_reason == "tool_calls"
        ));

        let (headers, payload) = read_request_parts(&server);
        assert!(headers.starts_with("post /v1/chat/completions "));
        assert!(headers.contains("\r\nauthorization: bearer sk-test"));
        assert_eq!(payload["stream"], true);
        assert_eq!(payload["model"], "model");
        assert_eq!(payload["tools"][0]["function"]["name"], "propose_edits");
        assert_eq!(payload["messages"][0]["role"], "system");
        assert_eq!(payload["messages"][1]["content"], "请修改这一段。");
    }

    #[tokio::test]
    async fn anthropic_sse_http_stream_emits_tool_and_done() {
        let chunks = [
            json!({"type":"message_start","message":{"id":"msg_1"}}),
            json!({"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"可以这样改"}}),
            json!({"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"propose_edits","input":{}}}),
            json!({"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\"summary\":\"改一处\","}}),
            json!({"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\"edits\":[{\"oldText\":\"旧文\",\"newText\":\"新文\"}]}"}}),
            json!({"type":"message_delta","delta":{"stop_reason":"tool_use"}}),
            json!({"type":"message_stop"}),
        ];
        let body = chunks
            .iter()
            .map(|chunk| format!("event: message\ndata: {chunk}\n\n"))
            .collect::<String>();
        let server = LoopbackServer::start(200, "text/event-stream", body);
        let request = stream_request("anthropic", &server.base_url);
        let mut events = Vec::new();
        consume_stream(
            &reqwest::Client::new(),
            &request,
            "sk-ant-test",
            &mut |event| events.push(event),
        )
        .await
        .unwrap();

        assert!(events
            .iter()
            .any(|event| matches!(event, AiEvent::TextDelta { delta } if delta == "可以这样改")));
        let tool = events
            .iter()
            .find_map(|event| match event {
                AiEvent::ToolCall {
                    name, arguments, ..
                } => Some((name.as_str(), arguments.as_str())),
                _ => None,
            })
            .expect("a tool call event");
        assert_eq!(tool.0, "propose_edits");
        assert_eq!(
            tool.1,
            r#"{"summary":"改一处","edits":[{"oldText":"旧文","newText":"新文"}]}"#
        );
        assert!(matches!(
            events.last(),
            Some(AiEvent::Done { stop_reason }) if stop_reason == "tool_calls"
        ));

        let (headers, payload) = read_request_parts(&server);
        assert!(headers.starts_with("post /v1/messages "));
        assert!(headers.contains("\r\nx-api-key: sk-ant-test"));
        assert!(headers.contains("\r\nanthropic-version: 2023-06-01"));
        assert_eq!(payload["system"], "system prompt");
        assert_eq!(payload["stream"], true);
        assert_eq!(payload["tools"][0]["name"], "propose_edits");
        assert_eq!(payload["messages"][0]["role"], "user");
        assert_eq!(payload["messages"][0]["content"][0]["type"], "text");
    }
}
