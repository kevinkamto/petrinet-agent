/**
 * Tool registry with stage-gated execution.
 * Tools are organized by category and gated by workflow stage.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as childProcess from 'child_process';

// ── Stage-gated tool access ───────────────────────────

export const STAGE_TOOLS: Record<string, string[]> = {
  plan: [],
  research: ['web_search', 'scrape_web_page'],
  execute: ['write_file', 'create_file', 'execute_code'],
  verify: ['read_file'],
};

// ── Tool implementations ──────────────────────────────

const tools: Record<string, (args: any) => Promise<any>> = {
  read_file: async (args: { filePath: string }) => {
    const content = fs.readFileSync(args.filePath, 'utf-8');
    return { content, length: content.length };
  },

  write_file: async (args: { filePath: string; content: string }) => {
    const dir = path.dirname(args.filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(args.filePath, args.content, 'utf-8');
    return { success: true, path: args.filePath };
  },

  create_file: async (args: { filePath: string; content: string }) => {
    return tools.write_file(args);
  },

  list_directory: async (args: { directoryPath: string }) => {
    const entries = fs.readdirSync(args.directoryPath, { withFileTypes: true });
    return entries.map(e => ({
      name: e.name,
      type: e.isDirectory() ? 'directory' : 'file',
    }));
  },

  execute_code: async (args: { language: string; code: string }) => {
    const lang = args.language?.toLowerCase() || 'bash';
    let cmd: string;

    switch (lang) {
      case 'javascript':
      case 'js':
        cmd = `node -e "${args.code.replace(/"/g, '\\"')}"`;
        break;
      case 'python':
        cmd = `python3 -c "${args.code.replace(/"/g, '\\"')}"`;
        break;
      default:
        cmd = args.code;
    }

    try {
      const result = childProcess.execSync(cmd, {
        timeout: 30000,
        encoding: 'utf-8',
      });
      return { stdout: result, exitCode: 0 };
    } catch (err: any) {
      return { stdout: err.stdout || '', stderr: err.stderr || '', exitCode: err.status || 1 };
    }
  },

  web_search: async (args: { query: string }) => {
    try {
      const { search } = await import('duck-duck-scrape');
      const results = await search(args.query, { safeSearch: 0 });
      return results.results.slice(0, 5).map((r: any) => ({
        title: r.title,
        url: r.url,
        snippet: r.description,
      }));
    } catch (err: any) {
      return { error: `Search failed: ${err.message}` };
    }
  },

  scrape_web_page: async (args: { url: string }) => {
    try {
      const axios = (await import('axios')).default;
      const cheerio = await import('cheerio');
      const { data } = await axios.get(args.url, { timeout: 10000 });
      const $ = cheerio.load(data);
      $('script, style, nav, footer, header').remove();
      const text = $('body').text().replace(/\s+/g, ' ').trim().substring(0, 5000);
      return { content: text, url: args.url };
    } catch (err: any) {
      return { error: `Scrape failed: ${err.message}` };
    }
  },
};

// ── Public API ─────────────────────────────────────────

export function getAvailableTools(): string[] {
  return Object.keys(tools);
}

export async function executeTool(name: string, args: any): Promise<any> {
  const tool = tools[name];
  if (!tool) return { error: `Unknown tool: ${name}` };
  return tool(args);
}

export async function runToolChain(
  stage: string,
  toolCalls: Array<{ tool: string; args: Record<string, any> }>,
): Promise<any[]> {
  const allowed = STAGE_TOOLS[stage] || [];
  const results: any[] = [];

  for (const call of toolCalls) {
    if (!allowed.includes(call.tool)) {
      results.push({ error: `Tool '${call.tool}' not allowed in ${stage} stage` });
      continue;
    }
    const result = await executeTool(call.tool, call.args);
    results.push(result);
  }

  return results;
}
