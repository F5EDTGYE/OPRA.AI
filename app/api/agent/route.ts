import { createClient } from "@supabase/supabase-js";
import { agents, route, runAgent, type AgentId } from "@/lib/agents/core";
import { getLLM } from "@/lib/agents/llm";

export const maxDuration = 60;
const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.replace("Bearer ", "");
  if (!token) return fail("Sign in first", 401);

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return fail("Session expired. Sign in again.", 401);

  const body = await req.json().catch(() => null);
  const text = typeof body?.message === "string" ? body.message.trim() : "";
  if (!text || text.length > 2000) return fail("Write a message of up to 2000 characters", 400);

  const { data: member } = await db
    .from("organization_members")
    .select("org_id,role")
    .eq("user_id", user.id)
    .eq("org_id", String(body.orgId))
    .maybeSingle();
  if (!member) return fail("Not allowed", 403);

  const llm = getLLM();
  if (!llm) return fail("NOT CONNECTED — CONFIGURATION REQUIRED. Add the AI variables in Vercel.", 503);

  const since = new Date(Date.now() - 60000).toISOString();
  const { count } = await db
    .from("agent_runs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", since);
  if ((count ?? 0) >= 15) return fail("Too many requests. Wait a minute.", 429);

  const { data: run, error } = await db
    .from("agent_runs")
    .insert({ org_id: member.org_id, user_id: user.id, input: text })
    .select("id")
    .single();
  if (error) return fail(error.message, 500);

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      const log: unknown[] = [];
      let agent: AgentId | null = null;

      try {
        agent = Object.hasOwn(agents, body.agent) ? (body.agent as AgentId) : await route(llm, text);
        send({ type: "meta", agent, runId: run.id });

        const { data: past } = await db
          .from("agent_runs")
          .select("input,output")
          .eq("org_id", member.org_id)
          .eq("user_id", user.id)
          .eq("agent", agent)
          .eq("status", "done")
          .order("created_at", { ascending: false })
          .limit(10);

        const history = (past ?? []).reverse().flatMap(p => [
          { role: "user", content: p.input },
          { role: "assistant", content: p.output },
        ]);

        const reply = await runAgent(
          llm,
          agent,
          text,
          history,
          { db, orgId: member.org_id, userId: user.id, role: member.role },
          log
        );

        // استریم زنده کلمه به کلمه با ریتم طبیعی
        const chunks = reply.match(/\S+\s*/g) ?? [reply];
        for (const chunk of chunks) {
          send({ type: "delta", text: chunk });
          await new Promise(r => setTimeout(r, 18));
        }

        await db
          .from("agent_runs")
          .update({ agent, output: reply, tool_calls: log, status: "done" })
          .eq("id", run.id);

        send({ type: "done", agent, tool_calls: log });
      } catch (e) {
        const message = (e as Error).message;
        await db
          .from("agent_runs")
          .update({ agent, output: message, tool_calls: log, status: "error" })
          .eq("id", run.id);
        send({ type: "error", error: message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
