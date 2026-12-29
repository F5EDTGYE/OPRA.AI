// Server only: reads the secret AI key. Never import this from a client component.
import type { LLM } from "./core";
// Works with any provider offering an OpenAI-compatible /chat/completions endpoint with tool calling.
export function getLLM(): LLM | null {
  const { AI_BASE_URL, AI_API_KEY, AI_MODEL } = process.env;
  if (!AI_BASE_URL || !AI_API_KEY || !AI_MODEL) return null;
  // One 25 s budget for the whole request, so errors are recorded before Netlify's 30 s limit.
  const deadline = AbortSignal.timeout(25000);
  return async (messages, tools) => {
    const res = await fetch(`${AI_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${AI_API_KEY}` },
      body: JSON.stringify({ model: AI_MODEL, messages, ...(tools ? { tools } : {}) }),
      signal: deadline,
    });
    if (!res.ok) throw new Error(`AI provider error ${res.status}`);
    const message = (await res.json()).choices?.[0]?.message;
    if (!message) throw new Error("AI provider returned no message");
    return message;
  };
}
