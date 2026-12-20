'use strict';

// One call to the Claude CLI: text in, an object that fits a JSON schema out.
// The model gets no tool, no settings and no session, so text in a prompt
// can't make it do anything (design section 9.6).

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const running = new Set();
let closed = false; // killAll was called: the script is on its way out
const fail = (kind, message) => Object.assign(new Error(String(message).replace(/\s+/g, ' ').trim().slice(0, 300) || 'no answer'), { kind });

// The words of a limit on the writer's plan, or of a busy service: both pass with time.
const RATE = /\b(?:hit|reached|exceeded)\b.{0,40}\blimit\b|\blimit\b.{0,20}\b(?:hit|reached|resets?)\b|rate.?limit|too many requests|overloaded/i;

// what the CLI printed -> { output, costUsd }, or an error with its kind
function parseAnswer(stdout, stderr) {
  let r;
  try { r = JSON.parse(stdout); } catch { throw fail(RATE.test(stdout + stderr) ? 'rate' : 'other', stderr || stdout); }
  if (r.structured_output && !r.is_error) return { output: r.structured_output, costUsd: Number(r.total_cost_usd) || 0 };
  const said = [r.subtype, r.result, ...(Array.isArray(r.errors) ? r.errors : []), stderr].filter((s) => typeof s === 'string' && s).join(': ');
  if (/budget/.test(r.subtype)) throw fail('other', said);
  if ([429, 503, 529].includes(Number(r.api_error_status)) || (r.is_error && RATE.test(said))) throw fail('rate', said);
  throw fail(!r.is_error || /structured_output/.test(r.subtype) ? 'schema' : 'other', said);
}

async function runClaude({ system, prompt, schema, model, maxBudgetUsd, cwd, timeoutMs = 300000, bin = 'claude' }) {
  if (closed) return new Promise(() => {});
  const args = ['-p', '--model', model, '--tools', '', '--strict-mcp-config', '--safe-mode', '--disable-slash-commands',
    '--no-session-persistence', '--permission-prompts', 'none', '--output-format', 'json',
    '--max-budget-usd', String(maxBudgetUsd), '--system-prompt', system, '--json-schema', JSON.stringify(schema)];
  const dir = cwd || fs.mkdtempSync(path.join(os.tmpdir(), 'neo-bible-call-'));
  const started = Date.now();
  try {
    return await new Promise((resolve, reject) => {
      // a .js bin runs in Node: Windows can't start one by itself
      const child = /\.[cm]?js$/.test(bin) ? spawn(process.execPath, [bin, ...args], { cwd: dir, windowsHide: true }) : spawn(bin, args, { cwd: dir, windowsHide: true });
      running.add(child);
      const out = [];
      const err = [];
      child.stdout.on('data', (d) => out.push(d));
      child.stderr.on('data', (d) => err.push(d));
      child.stdin.on('error', () => {}); // it ended before it read the prompt; 'close' says why
      const timer = setTimeout(() => { child.kill(); reject(fail('timeout', `no answer in ${timeoutMs / 1000} seconds`)); }, timeoutMs);
      child.on('error', (e) => { clearTimeout(timer); running.delete(child); reject(fail('other', e.code === 'ENOENT' ? `"${bin}" is not on the PATH` : e.message)); });
      child.on('close', () => {
        clearTimeout(timer);
        running.delete(child);
        if (closed) return; // no answer at all, so nothing counts a cut-off call as a failure
        try { resolve({ ...parseAnswer(Buffer.concat(out).toString('utf8'), Buffer.concat(err).toString('utf8')), ms: Date.now() - started }); } catch (e) { reject(e); }
      });
      child.stdin.end(prompt);
    });
  } finally {
    if (!cwd) fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }
}

// ends every call, for good
const killAll = () => { closed = true; for (const child of running) child.kill(); };

module.exports = { runClaude, parseAnswer, killAll };
