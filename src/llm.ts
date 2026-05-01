/**
 * LLM Service: Ollama primary, DeepSeek fallback.
 * Standalone — no NestJS dependency.
 */

import { ChatOllama } from '@langchain/ollama';

export class LLMService {
  private ollama: ChatOllama;
  private model: string;

  constructor(model?: string) {
    this.model = model || process.env.OLLAMA_MODEL || 'qwen3:14b';
    const host = process.env.OLLAMA_HOST || 'http://localhost:11434';

    this.ollama = new ChatOllama({
      baseUrl: host,
      model: this.model,
      temperature: 0.7,
    });

    console.log(`[LLM] Initialized: ${this.model} @ ${host}`);
  }

  async invoke(prompt: string, _task?: string): Promise<string> {
    try {
      const response = await this.ollama.invoke(prompt);
      return typeof response.content === 'string'
        ? response.content
        : JSON.stringify(response.content);
    } catch (err: any) {
      console.error(`[LLM] Ollama failed: ${err.message}`);
      throw err;
    }
  }
}
