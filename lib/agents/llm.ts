import type { LLM } from "./core";

export function getLLM(): LLM | null {
  const { AI_BASE_URL, AI_API_KEY, AI_MODEL } = process.env;
  if (!AI_BASE_URL || !AI_API_KEY || !AI_MODEL) return null;
  const deadline = AbortSignal.timeout(25000);
  return async (messages, tools) => {
    const res = await fetch(`${AI_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${AI_API_KEY}` },
      body: JSON.stringify({ model: AI_MODEL, messages, ...(tools ? { tools } : {}) }),
      signal: deadline,
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`AI ${res.status}: ${errText}`);
    }
    const message = (await res.json()).choices?.[0]?.message;
    if (!message) throw new Error("AI provider returned no message");
    return message;
  };
}
