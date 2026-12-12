/**
 * Thin LLM client. Supports Groq (OpenAI-compatible) and Gemini. If LLM_PROVIDER=none / no key,
 * every call returns null and the chatbot falls back to the deterministic rule parser + templates.
 * The LLM NEVER calculates anything: it (1) turns language into JSON, (2) words verified results.
 */
export interface LlmConfig { provider: 'groq' | 'gemini' | 'none'; apiKey: string; model: string }

export function llmFromEnv(): LlmConfig {
  const provider = (process.env.LLM_PROVIDER || 'none').toLowerCase() as LlmConfig['provider'];
  const apiKey = process.env.LLM_API_KEY || '';
  const model = process.env.LLM_MODEL || (provider === 'groq' ? 'llama-3.3-70b-versatile' : 'gemini-2.0-flash');
  return provider === 'none' || !apiKey ? { provider: 'none', apiKey: '', model } : { provider, apiKey, model };
}

export async function llmComplete(cfg: LlmConfig, system: string, user: string, json: boolean): Promise<string | null> {
  if (cfg.provider === 'none') return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    if (cfg.provider === 'groq') {
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST', signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({
          model: cfg.model, temperature: 0,
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
          ...(json ? { response_format: { type: 'json_object' } } : {}),
        }),
      });
      if (!r.ok) return null;
      const j: any = await r.json();
      return j.choices?.[0]?.message?.content ?? null;
    }
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${cfg.model}:generateContent?key=${cfg.apiKey}`,
      {
        method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { temperature: 0, ...(json ? { responseMimeType: 'application/json' } : {}) },
        }),
      },
    );
    if (!r.ok) return null;
    const j: any = await r.json();
    return j.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
