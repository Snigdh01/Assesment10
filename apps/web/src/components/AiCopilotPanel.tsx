'use client';

import { useState } from 'react';
import { Bot, CheckCircle2, Send, ShieldAlert, Sparkles, ThumbsDown, ThumbsUp, XCircle } from 'lucide-react';
import { apiFetch, UserRole } from '@/lib/api';

interface Citation {
  sourceRef: string;
  sourceType: string;
  snippet: string;
}

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  status?: string;
  citations?: Citation[];
  correlationId?: string;
}

interface AgentRun {
  runId: string;
  state: 'AWAITING_APPROVAL' | 'COMPLETED' | 'REJECTED';
  proposedAction: string;
  approvedBy: string | null;
}

export function AiCopilotPanel({ token, userRole }: { token: string; userRole: UserRole }) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatItem[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'RouteSphere AI Copilot ready. Ask about delayed shipments, fleet capacity, or trigger a bounded dispatch workflow.',
      status: 'SUCCESS',
    },
  ]);
  const [agentRun, setAgentRun] = useState<AgentRun | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, boolean>>({});

  async function sendQuery(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || loading) return;
    const q = input.trim();
    setInput('');
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: q }]);
    setLoading(true);
    try {
      const res = await apiFetch<{
        correlationId: string;
        status: string;
        answer: string;
        citations: Citation[];
      }>('/ai/chat', { method: 'POST', body: JSON.stringify({ message: q }) }, token);

      setMessages((prev) => [
        ...prev,
        {
          id: res.correlationId,
          role: 'assistant',
          text: res.answer,
          status: res.status,
          citations: res.citations,
          correlationId: res.correlationId,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: `err-${Date.now()}`, role: 'assistant', text: (err as Error).message, status: 'ERROR' },
      ]);
    } finally {
      setLoading(false);
    }
  }

  async function triggerAgentWorkflow() {
    try {
      const run = await apiFetch<AgentRun>(
        '/ai/agent/run',
        {
          method: 'POST',
          body: JSON.stringify({
            goal: 'Reassign delayed shipment shp-1002 to backup vehicle',
            shipmentId: 'shp-1002',
          }),
        },
        token
      );
      setAgentRun(run);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: `ag-err-${Date.now()}`, role: 'assistant', text: (err as Error).message, status: 'REFUSED' },
      ]);
    }
  }

  async function handleApproval(approved: boolean) {
    if (!agentRun) return;
    const updated = await apiFetch<AgentRun>(
      '/ai/agent/approve',
      { method: 'POST', body: JSON.stringify({ runId: agentRun.runId, approved }) },
      token
    );
    setAgentRun(updated);
  }

  async function sendFeedback(correlationId: string, rating: 'up' | 'down') {
    await apiFetch('/ai/feedback', { method: 'POST', body: JSON.stringify({ correlationId, rating }) }, token);
    setFeedbackSent((prev) => ({ ...prev, [correlationId]: true }));
  }

  return (
    <div className="glass-panel rounded-2xl p-4 flex flex-col h-full">
      <div className="flex items-center justify-between pb-3 border-b border-slate-800/80">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-cyan-500/20 text-cyan-300">
            <Bot className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-100">AI Logistics Copilot</h3>
            <p className="text-[11px] text-slate-400">Role-scoped RAG • Prompt-injection guarded</p>
          </div>
        </div>
        {(userRole === 'dispatcher' || userRole === 'fleet_administrator') && (
          <button
            onClick={triggerAgentWorkflow}
            className="text-xs px-2.5 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-500/30 transition flex items-center gap-1"
          >
            <Sparkles className="w-3.5 h-3.5" /> Agentic Triage
          </button>
        )}
      </div>

      {agentRun && (
        <div className="mt-3 p-3 rounded-xl bg-violet-950/40 border border-violet-500/30 text-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-violet-200">Agent Run {agentRun.runId}</span>
            <span className="px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-200 font-mono">
              {agentRun.state}
            </span>
          </div>
          <p className="text-slate-300">{agentRun.proposedAction}</p>
          {agentRun.state === 'AWAITING_APPROVAL' && (
            <div className="flex gap-2 pt-1">
              <button
                onClick={() => handleApproval(true)}
                className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Approve Action
              </button>
              <button
                onClick={() => handleApproval(false)}
                className="px-2.5 py-1 rounded-md bg-rose-600/80 hover:bg-rose-500 text-white flex items-center gap-1"
              >
                <XCircle className="w-3.5 h-3.5" /> Reject
              </button>
            </div>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto space-y-3 my-3 pr-1 max-h-80">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`p-3 rounded-xl text-xs leading-relaxed ${
              m.role === 'user'
                ? 'bg-cyan-500/15 border border-cyan-500/30 text-cyan-100 ml-6'
                : m.status === 'REFUSED'
                ? 'bg-rose-950/50 border border-rose-500/40 text-rose-200 mr-4'
                : 'bg-slate-900/80 border border-slate-800 text-slate-200 mr-4'
            }`}
          >
            {m.status === 'REFUSED' && (
              <div className="flex items-center gap-1 text-rose-300 font-semibold mb-1">
                <ShieldAlert className="w-3.5 h-3.5" /> Security Policy Refusal
              </div>
            )}
            <p>{m.text}</p>
            {m.citations && m.citations.length > 0 && (
              <div className="mt-2 pt-2 border-t border-slate-800/80 space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">Sources:</span>
                {m.citations.map((c) => (
                  <div key={c.sourceRef} className="text-[11px] text-cyan-300/90 font-mono">
                    [{c.sourceRef}] {c.snippet}
                  </div>
                ))}
              </div>
            )}
            {m.correlationId && !feedbackSent[m.correlationId] && (
              <div className="flex items-center gap-2 mt-2 text-slate-400">
                <button
                  onClick={() => sendFeedback(m.correlationId!, 'up')}
                  className="hover:text-emerald-400 transition"
                  title="Helpful"
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => sendFeedback(m.correlationId!, 'down')}
                  className="hover:text-rose-400 transition"
                  title="Needs correction"
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        ))}
        {loading && <div className="text-xs text-cyan-400 animate-pulse px-2">Analyzing authorized telemetry...</div>}
      </div>

      <form onSubmit={sendQuery} className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about delays, fleet, or policies..."
          className="flex-1 bg-slate-900/90 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
        />
        <button
          type="submit"
          disabled={loading}
          className="px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white transition"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
