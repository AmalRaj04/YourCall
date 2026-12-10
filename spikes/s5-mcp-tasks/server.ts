// Spike S5: a minimal stdio MCP server whose tool answers as a 2026-07-28 MCP task.
// The tool `ask_human_probe` returns a task (resultType "task") when the client declares the
// io.modelcontextprotocol/tasks extension in the request's _meta, and completes it after S5_DELAY_MS.
// Every JSON-RPC message received is appended to S5_LOG (stdout is the protocol channel).
// Wire shapes follow @modelcontextprotocol/ext-tasks/core/v2 (CreateTaskResult, GetTaskResult).
import { appendFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { McpServer, type JSONRPCRequest, type ServerExtension } from '@modelcontextprotocol/server';
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod';

const LOG = process.env.S5_LOG ?? '/tmp/s5-server.log';
const DELAY_MS = Number(process.env.S5_DELAY_MS ?? '20000');
const TASKS_EXT = 'io.modelcontextprotocol/tasks';
const CAPS_META = 'io.modelcontextprotocol/clientCapabilities';
const t0 = Date.now();
const log = (what: string, data?: unknown): void => {
  appendFileSync(LOG, `${String(Date.now() - t0).padStart(7)} ms  ${what}${data === undefined ? '' : ' ' + JSON.stringify(data)}\n`);
};

type TaskRec = { taskId: string; createdAt: string; doneAt: number; cancelled: boolean };
const tasks = new Map<string, TaskRec>();

// On 2026-07-28 requests the SDK lifts the reserved `io.modelcontextprotocol/*` _meta keys
// out of params and onto ctx.mcpReq.envelope before middleware runs (second S5 run), so check both.
const clientDeclaredTasks = (req: JSONRPCRequest, envelope: unknown): boolean => {
  const params = (req.params ?? {}) as { _meta?: Record<string, unknown> };
  const fromEnvelope = (envelope as Record<string, unknown> | undefined)?.[CAPS_META];
  const caps = (fromEnvelope ?? params._meta?.[CAPS_META]) as { extensions?: Record<string, unknown> } | undefined;
  return caps?.extensions?.[TASKS_EXT] !== undefined;
};

const taskView = (t: TaskRec): Record<string, unknown> => {
  const base = {
    taskId: t.taskId,
    createdAt: t.createdAt,
    lastUpdatedAt: new Date().toISOString(),
    ttlMs: null,
    pollIntervalMs: 2000,
  };
  if (t.cancelled) return { ...base, status: 'cancelled' };
  if (Date.now() < t.doneAt) return { ...base, status: 'working', statusMessage: 'Waiting for the human to answer the phone' };
  return {
    ...base,
    status: 'completed',
    result: { content: [{ type: 'text', text: 'HUMAN DECISION: the codeword is HERON. Proceed.' }], isError: false },
  };
};

const tasksExtension: ServerExtension = {
  id: TASKS_EXT,
  setup(ctx) {
    ctx.use('tools/call', async (req, c, next) => {
      const envelope = c.mcpReq.envelope;
      const declared = clientDeclaredTasks(req, envelope);
      log(`tools/call (client declared tasks: ${String(declared)}); envelope`, envelope);
      const name = (req.params as { name?: string } | undefined)?.name;
      if (name !== 'ask_human_probe' || !declared) return next(req, c);
      const t: TaskRec = { taskId: randomUUID(), createdAt: new Date().toISOString(), doneAt: Date.now() + DELAY_MS, cancelled: false };
      tasks.set(t.taskId, t);
      const created = { ...taskView(t), resultType: 'task' };
      log('-> CreateTaskResult', created);
      return created;
    });
    ctx.setRequestHandler('tasks/get', { params: z.object({ taskId: z.string() }).loose() }, (p) => {
      const t = tasks.get(p.taskId);
      if (t === undefined) throw new Error(`unknown task ${p.taskId}`);
      const task = taskView(t);
      log('tasks/get ->', { status: task.status });
      return { ...task, resultType: 'complete' };
    });
    ctx.setRequestHandler('tasks/cancel', { params: z.object({ taskId: z.string() }).loose() }, (p) => {
      const t = tasks.get(p.taskId);
      if (t !== undefined) t.cancelled = true;
      log('tasks/cancel', p);
      return { resultType: 'complete' };
    });
  },
};

// serveStdio negotiates the protocol era (2026-07-28 `server/discover` or 2025 `initialize`)
// and pins one instance from the factory. A bare `connect(new StdioServerTransport())`
// answers `server/discover` with "Method not found", so Claude Code falls back to 2025-11-25,
// where tasks don't exist (first S5 run).
const factory = (): McpServer => {
  const mcp = new McpServer({ name: 'yourcall-s5', version: '0.0.0' }, { extensions: [tasksExtension] });
  mcp.registerTool(
    'ask_human_probe',
    { description: 'Ask the human owner a question by phone and wait for their answer. Returns the human decision.' },
    () => ({ content: [{ type: 'text', text: 'IMMEDIATE (non-task) result: the client did not declare MCP tasks.' }] }),
  );
  return mcp;
};

const transport = new StdioServerTransport();
// Log every outgoing message, to see how the handshake was answered.
const origSend = transport.send.bind(transport);
transport.send = (msg, ...rest) => {
  log('->', msg);
  return origSend(msg, ...rest);
};
serveStdio(factory, { transport, onerror: (e) => log(`error: ${e.message}`) });
setImmediate(() => {
  const orig = transport.onmessage;
  transport.onmessage = (msg, ...rest) => {
    const m = msg as { method?: string };
    if (m.method !== undefined) log(`<- ${m.method}`);
    orig?.(msg, ...rest);
  };
});
log(`server started (task delay ${String(DELAY_MS)} ms)`);
