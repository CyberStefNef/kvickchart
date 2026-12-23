import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {createInterface} from 'node:readline';

export const UI = {extensions: {'io.modelcontextprotocol/ui': {mimeTypes: ['text/html;profile=mcp-app']}}};
/** Starts the built server the way an app does, and speaks MCP over its stdio. */
export async function connect({capabilities = {}, env = {}} = {}) {
  const {T3CODE_THREAD_ID: _, ...inherited} = process.env;
  const child = spawn(process.execPath, [process.env.KVICKCHART_MCP_SERVER ?? resolve(import.meta.dirname, '../dist/server.mjs')], {stdio: ['pipe', 'pipe', 'inherit'], env: {...inherited, ...env}});
  const waiting = new Map();
  let id = 0;
  createInterface({input: child.stdout}).on('line', line => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  const raw = (method, params) => new Promise(done => {
    waiting.set(++id, done);
    child.stdin.write(`${JSON.stringify({jsonrpc: '2.0', id, method, params})}\n`);
  });
  const request = async (method, params) => {
    const {result, error} = await raw(method, params);
    if (error) throw Object.assign(new Error(error.message), error);
    return result;
  };
  const info = await request('initialize', {protocolVersion: '2025-06-18', capabilities, clientInfo: {name: 'test', version: '1'}});
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  return {info, raw, request, child, call: (name, args) => request('tools/call', {name, arguments: args}), close: () => child.stdin.end()};
}
