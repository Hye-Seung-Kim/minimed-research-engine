// Provider-neutral structured LLM call. Callers get one JSON object back or a
// normalized error; provider payloads and credentials are never surfaced.
export const AI_PROVIDERS = {
  anthropic: { label: "Anthropic Claude", keyEnv: "ANTHROPIC_API_KEY", modelEnv: "ANTHROPIC_MODEL", defaultModel: "claude-sonnet-5-5" },
  openai: { label: "OpenAI", keyEnv: "OPENAI_API_KEY", modelEnv: "OPENAI_MODEL", defaultModel: null },
};
const fail = (message, status = 502, extra = {}) => Object.assign(new Error(message), { status, ...extra });

// AI_PROVIDER wins; otherwise the first provider with a key, Anthropic preferred.
export function aiConfig(options = {}, env = process.env) {
  const provider = options.provider || env.AI_PROVIDER ||
    (env.ANTHROPIC_API_KEY ? "anthropic" : env.OPENAI_API_KEY ? "openai" : "anthropic");
  const spec = AI_PROVIDERS[provider];
  if (!spec) throw fail(`Unknown AI_PROVIDER "${provider}". Use anthropic or openai.`, 409);
  const key = options.key ?? env[spec.keyEnv];
  const model = options.model ?? (env[spec.modelEnv] || spec.defaultModel);
  return { provider, label: spec.label, key, model, configured: Boolean(key && model),
    missing: !key ? spec.keyEnv : !model ? spec.modelEnv : null };
}

const CODES = ["insufficient_quota", "billing_hard_limit_reached", "rate_limit_exceeded", "overloaded", "authentication"];
function providerCode(provider, status, error) {
  if (provider === "openai") return error?.code;
  const type = error?.type;
  if (type === "rate_limit_error") return "rate_limit_exceeded";
  if (type === "overloaded_error" || status === 529) return "overloaded";
  if (type === "authentication_error" || type === "permission_error") return "authentication";
  if (/credit balance/i.test(error?.message || "")) return "insufficient_quota";
  return null;
}
const REASONS = {
  insufficient_quota: "The API account has insufficient credits or billing allowance. Check billing and project limits.",
  billing_hard_limit_reached: "The API account has insufficient credits or billing allowance. Check billing and project limits.",
  rate_limit_exceeded: "The API rate limit was reached. Wait before making another request.",
  overloaded: "The AI provider is temporarily overloaded. Try again later.",
  authentication: "The AI provider rejected the API key or its permissions.",
};

function request(config, { instructions, input, schema, name, maxTokens }) {
  if (config.provider === "anthropic")
    return {
      url: "https://api.anthropic.com/v1/messages",
      headers: { "x-api-key": config.key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      // Structured outputs constrain the reply to the schema; the caller still validates every field.
      // Forced tool_choice is not accepted by current models, so it is not used.
      body: { model: config.model, max_tokens: maxTokens, system: instructions,
        messages: [{ role: "user", content: input }],
        output_config: { format: { type: "json_schema", schema } } },
    };
  return {
    url: "https://api.openai.com/v1/responses",
    headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
    body: { model: config.model, store: false, max_output_tokens: maxTokens, instructions, input,
      text: { format: { type: "json_schema", name, strict: true, schema } } },
  };
}

function parse(provider, body) {
  if (provider === "anthropic") {
    if (body.stop_reason === "refusal") throw fail("AI declined the request.");
    if (body.stop_reason === "max_tokens") throw fail("AI output was incomplete.");
    let data;
    try { data = JSON.parse((body.content || []).filter((c) => c.type === "text").map((c) => c.text).join("")); }
    catch { throw fail("AI returned unreadable structured output."); }
    if (typeof data !== "object" || data === null) throw fail("AI returned unreadable structured output.");
    return { data, model: body.model, usage: body.usage ? { inputTokens: body.usage.input_tokens, outputTokens: body.usage.output_tokens } : null };
  }
  if (body.status !== "completed") throw fail("AI output was incomplete.");
  const content = body.output?.flatMap((o) => o.content || []) || [];
  if (content.some((c) => c.type === "refusal")) throw fail("AI declined the request.");
  let data;
  try { data = JSON.parse(content.filter((c) => c.type === "output_text").map((c) => c.text).join("")); }
  catch { throw fail("AI returned unreadable structured output."); }
  return { data, model: body.model, usage: body.usage ? { inputTokens: body.usage.input_tokens, outputTokens: body.usage.output_tokens } : null };
}

export async function structuredCompletion(config, call, { fetcher = fetch, timeoutMs = 60000 } = {}) {
  const { url, headers, body } = request(config, call);
  let response;
  try { response = await fetcher(url, { method: "POST", signal: AbortSignal.timeout(timeoutMs), headers, body: JSON.stringify(body) }); }
  catch { throw fail("AI request failed or timed out."); }
  if (!response.ok) {
    let error;
    try { error = (await response.json()).error; } catch { /* Never expose provider payloads or credentials. */ }
    const code = providerCode(config.provider, response.status, error);
    throw fail(REASONS[code] || `AI provider returned HTTP ${response.status}.`, 502,
      { providerStatus: response.status, providerCode: CODES.includes(code) ? code : null });
  }
  const result = parse(config.provider, await response.json());
  return { ...result, provider: config.label, model: result.model || config.model };
}
