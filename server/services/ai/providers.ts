import type {
  AIProviderStatus,
  AIProviderType,
  ImageProviderType,
} from '../../../shared/types.js';
import type { FictionDatabase, StoredProviderConfig } from '../../db/database.js';
import { isSupabaseConfigured } from '../../db/supabase.js';

export class AINotConfiguredError extends Error {
  public readonly code = 'AI_NOT_CONFIGURED';
  public readonly provider: AIProviderType;

  constructor(provider: AIProviderType) {
    super(
      `Nenhuma chave de API configurada para o provedor "${provider}". Vá em Configurações → Provedor de IA (ou preencha o arquivo .env no servidor) para ativar a escrita literária real.`
    );
    this.name = 'AINotConfiguredError';
    this.provider = provider;
  }
}

export interface AICompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  expectJson?: boolean;
  providerOverride?: AIProviderType;
  modelOverride?: string;
  /** Quando true (cenas rápidas, flashbacks, chat inicial), prioriza modelo Gemini ultra-responsivo com thinking MINIMAL */
  fastMode?: boolean;
  /** Callback de streaming progressivo em tempo real */
  onTextChunk?: (delta: string, accumulated: string) => void;
  /** Callback de status (ex.: fallback automático ou troca de modelo) */
  onStatus?: (message: string) => void;
  /** Tempo máximo (ms) aguardando o primeiro byte da IA antes de falhar/fazer fallback */
  firstByteTimeoutMs?: number;
  /** Tempo máximo (ms) de silêncio entre pacotes durante o streaming */
  idleTimeoutMs?: number;
  /** Tempo total máximo (ms) da chamada */
  totalTimeoutMs?: number;
}

export interface AICompletionResponse {
  text: string;
  provider: AIProviderType;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface ResolvedProviderCredentials {
  provider: AIProviderType;
  apiKey: string;
  model: string;
  baseUrl?: string;
}

const DEFAULT_MODELS: Record<AIProviderType, string> = {
  gemini: 'gemini-3.6-flash',
  openai: 'gpt-4.1',
  anthropic: 'claude-sonnet-4-20250514',
  custom: 'gpt-4o-mini',
};

const DEFAULT_IMAGE_MODELS: Record<ImageProviderType, string> = {
  gemini: 'gemini-nano-banana-3',
  openai: 'gpt-image-1',
  custom: 'custom-image',
};

export function normalizeGeminiTextModel(model: string): string {
  const clean = model.trim();
  if (
    !clean ||
    clean === 'gemini-2.5-pro' ||
    clean === 'gemini-1.5-pro' ||
    clean === 'gemini-1.5-flash' ||
    clean === 'gemini-3.5-flash'
  ) {
    return 'gemini-3.6-flash';
  }
  if (
    clean === 'gemini-2.5-flash' ||
    clean === 'gemini-2.5-flash-lite' ||
    clean === 'gemini-3.8-flash-lite'
  ) {
    return 'gemini-3.5-flash-lite';
  }
  return clean;
}

export function resolveProviderCredentials(
  stored: StoredProviderConfig,
  providerOverride?: AIProviderType,
  modelOverride?: string
): ResolvedProviderCredentials | null {
  const target = providerOverride || stored.activeProvider || 'gemini';

  const getKey = (p: AIProviderType): { key: string; model: string; baseUrl?: string } => {
    switch (p) {
      case 'gemini':
        return {
          key: stored.geminiApiKey?.trim() || process.env.GEMINI_API_KEY?.trim() || '',
          model: normalizeGeminiTextModel(
            modelOverride ||
              (target === stored.activeProvider ? stored.activeModel : '') ||
              stored.geminiModel ||
              process.env.GEMINI_MODEL ||
              DEFAULT_MODELS.gemini
          ),
        };
      case 'openai':
        return {
          key: stored.openaiApiKey?.trim() || process.env.OPENAI_API_KEY?.trim() || '',
          model:
            modelOverride ||
            (target === stored.activeProvider ? stored.activeModel : '') ||
            stored.openaiModel ||
            process.env.OPENAI_MODEL ||
            DEFAULT_MODELS.openai,
        };
      case 'anthropic':
        return {
          key: stored.anthropicApiKey?.trim() || process.env.ANTHROPIC_API_KEY?.trim() || '',
          model:
            modelOverride ||
            (target === stored.activeProvider ? stored.activeModel : '') ||
            stored.anthropicModel ||
            process.env.ANTHROPIC_MODEL ||
            DEFAULT_MODELS.anthropic,
        };
      case 'custom':
        return {
          key: stored.customApiKey?.trim() || process.env.CUSTOM_AI_API_KEY?.trim() || '',
          model:
            modelOverride ||
            stored.customModel ||
            process.env.CUSTOM_AI_MODEL ||
            DEFAULT_MODELS.custom,
          baseUrl: stored.customBaseUrl?.trim() || process.env.CUSTOM_AI_BASE_URL?.trim() || '',
        };
    }
  };

  const chosen = getKey(target);
  if (chosen.key && (target !== 'custom' || chosen.baseUrl)) {
    return {
      provider: target,
      apiKey: chosen.key,
      model: chosen.model,
      baseUrl: chosen.baseUrl,
    };
  }

  // Se o provedor explícito não estiver configurado, não silenciosamente fingir — apenas retornar null
  return null;
}

export function getAIProviderStatus(db: FictionDatabase, userId: string): AIProviderStatus {
  const stored = db.getProviderSettings(userId);

  const checkText = (p: AIProviderType) => {
    const dbKey =
      p === 'gemini'
        ? stored.geminiApiKey
        : p === 'openai'
          ? stored.openaiApiKey
          : p === 'anthropic'
            ? stored.anthropicApiKey
            : stored.customApiKey;
    const envKey =
      p === 'gemini'
        ? process.env.GEMINI_API_KEY
        : p === 'openai'
          ? process.env.OPENAI_API_KEY
          : p === 'anthropic'
            ? process.env.ANTHROPIC_API_KEY
            : process.env.CUSTOM_AI_API_KEY;
    const model =
      p === 'gemini'
        ? normalizeGeminiTextModel(stored.geminiModel || process.env.GEMINI_MODEL || DEFAULT_MODELS.gemini)
        : p === 'openai'
          ? stored.openaiModel || process.env.OPENAI_MODEL || DEFAULT_MODELS.openai
          : p === 'anthropic'
            ? stored.anthropicModel || process.env.ANTHROPIC_MODEL || DEFAULT_MODELS.anthropic
            : stored.customModel || process.env.CUSTOM_AI_MODEL || DEFAULT_MODELS.custom;
    const baseUrl =
      p === 'custom'
        ? stored.customBaseUrl || process.env.CUSTOM_AI_BASE_URL || undefined
        : undefined;

    if (dbKey?.trim()) {
      return { configured: p !== 'custom' || Boolean(baseUrl), model, source: 'database' as const, baseUrl };
    }
    if (envKey?.trim()) {
      return { configured: p !== 'custom' || Boolean(baseUrl), model, source: 'env' as const, baseUrl };
    }
    return { configured: false, model, source: 'none' as const, baseUrl };
  };

  const checkImage = (p: ImageProviderType) => {
    if (p === 'gemini') {
      const dbK = stored.geminiApiKey?.trim();
      const envK = process.env.GEMINI_API_KEY?.trim();
      return {
        configured: Boolean(dbK || envK),
        model: process.env.GEMINI_IMAGE_MODEL || DEFAULT_IMAGE_MODELS.gemini,
        source: dbK ? ('database' as const) : envK ? ('env' as const) : ('none' as const),
      };
    }
    if (p === 'openai') {
      const dbK = stored.openaiApiKey?.trim();
      const envK = process.env.OPENAI_API_KEY?.trim();
      return {
        configured: Boolean(dbK || envK),
        model: process.env.OPENAI_IMAGE_MODEL || DEFAULT_IMAGE_MODELS.openai,
        source: dbK ? ('database' as const) : envK ? ('env' as const) : ('none' as const),
      };
    }
    const dbK = stored.customImageApiKey?.trim();
    const envK = process.env.CUSTOM_IMAGE_API_KEY?.trim();
    const url = stored.customImageApiUrl?.trim() || process.env.CUSTOM_IMAGE_API_URL?.trim();
    return {
      configured: Boolean((dbK || envK) && url),
      model: DEFAULT_IMAGE_MODELS.custom,
      source: dbK ? ('database' as const) : envK ? ('env' as const) : ('none' as const),
    };
  };

  const resolvedActiveModel =
    stored.activeProvider === 'gemini'
      ? normalizeGeminiTextModel(stored.activeModel || DEFAULT_MODELS.gemini)
      : stored.activeModel || DEFAULT_MODELS[stored.activeProvider];
  const resolvedImageModel =
    stored.activeImageProvider === 'gemini' &&
    (stored.activeImageModel || '').startsWith('imagen-')
      ? DEFAULT_IMAGE_MODELS.gemini
      : stored.activeImageModel || DEFAULT_IMAGE_MODELS[stored.activeImageProvider];

  return {
    activeProvider: stored.activeProvider,
    activeModel: resolvedActiveModel,
    configuredProviders: {
      gemini: checkText('gemini'),
      openai: checkText('openai'),
      anthropic: checkText('anthropic'),
      custom: checkText('custom'),
    },
    activeImageProvider: stored.activeImageProvider,
    activeImageModel: resolvedImageModel,
    configuredImageProviders: {
      gemini: checkImage('gemini'),
      openai: checkImage('openai'),
      custom: checkImage('custom'),
    },
    research: {
      wikipediaEnabled: true,
      tavilyConfigured: Boolean(stored.tavilyApiKey?.trim() || process.env.TAVILY_API_KEY?.trim()),
      serperConfigured: Boolean(stored.serperApiKey?.trim() || process.env.SERPER_API_KEY?.trim()),
    },
    storage: {
      mode: isSupabaseConfigured() ? 'supabase' : 'sqlite_local',
      supabaseConfigured: isSupabaseConfigured(),
    },
  };
}

export async function invokeAIProvider(
  db: FictionDatabase,
  userId: string,
  req: AICompletionRequest,
  meta: { storyId?: string | null; operation: string }
): Promise<AICompletionResponse> {
  const stored = db.getProviderSettings(userId);
  const targetProvider = req.providerOverride || stored.activeProvider || 'gemini';
  const creds = resolveProviderCredentials(stored, targetProvider, req.modelOverride);

  if (!creds) {
    throw new AINotConfiguredError(targetProvider);
  }

  let response: AICompletionResponse;
  try {
    switch (creds.provider) {
      case 'gemini':
        response = await callGemini(creds, req);
        break;
      case 'openai':
        response = await callOpenAICompatible('https://api.openai.com/v1', creds, req);
        break;
      case 'anthropic':
        response = await callAnthropic(creds, req);
        break;
      case 'custom':
        response = await callOpenAICompatible(creds.baseUrl!, creds, req);
        break;
    }

    db.logAIUsage(userId, {
      storyId: meta.storyId,
      provider: response.provider,
      model: response.model,
      operation: meta.operation,
      promptTokens: response.promptTokens,
      completionTokens: response.completionTokens,
      totalTokens: response.totalTokens,
      status: 'success',
    });

    return response;
  } catch (err) {
    db.logAIUsage(userId, {
      storyId: meta.storyId,
      provider: creds.provider,
      model: creds.model,
      operation: meta.operation,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      status: 'error',
    });
    throw err;
  }
}

/** Modelos ativos e verificados do Google Gemini (tier gratuito e pago) em ordem de velocidade + qualidade */
export const GEMINI_OVERLOAD_FALLBACKS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
] as const;

const DEFAULT_FIRST_BYTE_TIMEOUT_MS = 45_000;
const DEFAULT_IDLE_TIMEOUT_MS = 35_000;
const DEFAULT_TOTAL_TIMEOUT_MS = 160_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatFriendlyGeminiError(status: number, rawBody: string): string {
  let detail = '';
  try {
    const parsed = JSON.parse(rawBody) as { error?: { message?: string; status?: string } };
    detail = parsed.error?.message || '';
  } catch {
    detail = rawBody.slice(0, 200);
  }

  if (status === 408 || /timeout|aborted|demorou/i.test(detail)) {
    return 'O servidor do Google Gemini demorou mais do que o normal neste instante. Toque em Tentar novamente.';
  }
  if (status === 503 || status === 502 || status === 504 || /high demand|unavailable|overloaded/i.test(detail)) {
    return 'O servidor do Google Gemini está com muita procura neste momento (pico temporário). Aguarde alguns segundos e tente novamente.';
  }
  if (status === 429 || /quota|rate limit|resource_exhausted/i.test(detail)) {
    return 'O limite temporário de uso da sua chave do Google Gemini foi atingido. Aguarde cerca de 1 minuto e tente novamente.';
  }
  if (status === 401 || status === 403 || /api key/i.test(detail)) {
    return 'A chave da API do Google Gemini está inválida ou sem permissão. Verifique em Configurações → Provedor de IA.';
  }
  return `O Google Gemini retornou um erro temporário (${status}): ${detail || 'tente novamente em instantes.'}`;
}

/**
 * Helper genérico para ler streams SSE (Server-Sent Events) com timeouts independentes:
 * - firstByteTimeoutMs: evita travamentos silenciosos de 3+ minutos esperando o servidor começar
 * - idleTimeoutMs: detecta conexões travadas no meio da resposta
 * - totalTimeoutMs: teto máximo absoluto da chamada
 */
async function fetchAndReadSSE(
  endpoint: string,
  init: Omit<RequestInit, 'signal'>,
  timeouts: { firstByteMs: number; idleMs: number; totalMs: number },
  onDataLine: (dataPayload: string) => void
): Promise<{ ok: true } | { ok: false; status: number; errText: string; timedOut?: boolean }> {
  const controller = new AbortController();
  let abortReason: 'first_byte' | 'idle' | 'total' | null = null;
  let receivedFirstChunk = false;

  const totalTimer = setTimeout(() => {
    abortReason = 'total';
    controller.abort();
  }, timeouts.totalMs);

  let phaseTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    abortReason = 'first_byte';
    controller.abort();
  }, timeouts.firstByteMs);

  const resetIdleTimer = () => {
    if (phaseTimer) clearTimeout(phaseTimer);
    phaseTimer = setTimeout(() => {
      abortReason = 'idle';
      controller.abort();
    }, timeouts.idleMs);
  };

  try {
    const res = await fetch(endpoint, { ...init, signal: controller.signal });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { ok: false, status: res.status, errText };
    }

    if (!res.body) {
      const fullText = await res.text();
      for (const line of fullText.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.startsWith('data:')) {
          const payload = trimmed.slice(5).trim();
          if (payload && payload !== '[DONE]') onDataLine(payload);
        }
      }
      return { ok: true };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let lineBuffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!receivedFirstChunk) {
        receivedFirstChunk = true;
      }
      resetIdleTimer();

      lineBuffer += decoder.decode(value, { stream: true });
      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed || trimmed.startsWith(':')) continue;
        if (trimmed.startsWith('data:')) {
          const payload = trimmed.slice(5).trim();
          if (payload && payload !== '[DONE]') {
            onDataLine(payload);
          }
        }
      }
    }

    const tail = (lineBuffer + decoder.decode()).trim();
    if (tail.startsWith('data:')) {
      const payload = tail.slice(5).trim();
      if (payload && payload !== '[DONE]') {
        onDataLine(payload);
      }
    }

    return { ok: true };
  } catch (err) {
    if (abortReason) {
      const reasonMsg =
        abortReason === 'first_byte'
          ? 'Tempo limite excedido aguardando o início da resposta (first-byte timeout).'
          : abortReason === 'idle'
            ? 'A conexão com a IA parou de enviar texto no meio da escrita (idle timeout).'
            : 'Tempo máximo de geração excedido (total timeout).';
      return { ok: false, status: 408, errText: reasonMsg, timedOut: true };
    }
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, status: 503, errText: msg };
  } finally {
    clearTimeout(totalTimer);
    if (phaseTimer) clearTimeout(phaseTimer);
  }
}

/**
 * Monta o generationConfig compatível com cada família Gemini (verificado na documentação oficial):
 * - gemini-3.6-flash / gemini-3.5-flash-lite / gemini-3.1-flash-lite: suportam thinkingLevel 'MINIMAL' (~1-3s TTFT!)
 * - gemini-3.8-flash / gemini-4-*: exigem thinkingLevel 'LOW' (rejeitam 'MINIMAL' e 'temperature')
 */
function buildGeminiGenerationConfig(model: string, req: AICompletionRequest): Record<string, unknown> {
  const isGemini3OrNewer = /^gemini-[34]/i.test(model);
  const supportsMinimalThinking = /^gemini-3\.(6-flash|5-flash-lite|1-flash-lite)/i.test(model);

  const requestedMax = req.maxTokens ?? 6000;
  const safeMaxTokens = isGemini3OrNewer
    ? Math.max(requestedMax + 2048, 4096)
    : Math.max(requestedMax, 2048);

  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: safeMaxTokens,
    ...(req.expectJson ? { responseMimeType: 'application/json' } : {}),
  };

  if (supportsMinimalThinking) {
    // Escrita criativa não precisa de raciocínio oculto pesado: MINIMAL inicia streaming em ~1.5-3s mantendo toda a qualidade literária!
    generationConfig.thinkingConfig = { thinkingLevel: 'MINIMAL' };
  } else if (isGemini3OrNewer) {
    // Gemini 3.8 Flash e Gemini 4 exigem pelo menos LOW (rejeitam MINIMAL e sampling overrides)
    generationConfig.thinkingConfig = { thinkingLevel: 'LOW' };
  } else {
    generationConfig.temperature = req.temperature ?? 0.85;
  }

  return generationConfig;
}

async function callGeminiOnce(
  apiKey: string,
  model: string,
  req: AICompletionRequest
): Promise<
  | { ok: true; response: AICompletionResponse }
  | { ok: false; status: number; errText: string; timedOut?: boolean; emittedChars: number }
> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:streamGenerateContent?alt=sse`;

  const body: Record<string, unknown> = {
    systemInstruction: {
      parts: [{ text: req.systemPrompt }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: req.userPrompt }],
      },
    ],
    generationConfig: buildGeminiGenerationConfig(model, req),
  };

  let accumulated = '';
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;

  const streamResult = await fetchAndReadSSE(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
    },
    {
      firstByteMs: req.firstByteTimeoutMs ?? DEFAULT_FIRST_BYTE_TIMEOUT_MS,
      idleMs: req.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS,
      totalMs: req.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS,
    },
    (payload) => {
      try {
        const chunk = JSON.parse(payload) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
          usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
          };
        };

        if (chunk.usageMetadata) {
          promptTokens = chunk.usageMetadata.promptTokenCount ?? promptTokens;
          completionTokens = chunk.usageMetadata.candidatesTokenCount ?? completionTokens;
          totalTokens = chunk.usageMetadata.totalTokenCount ?? totalTokens;
        }

        const parts = chunk.candidates?.[0]?.content?.parts;
        if (Array.isArray(parts)) {
          let delta = '';
          for (const part of parts) {
            if (part.thought) continue;
            if (part.text) delta += part.text;
          }
          if (delta) {
            accumulated += delta;
            req.onTextChunk?.(delta, accumulated);
          }
        }
      } catch {
        // Ignora pacotes SSE malformados isolados
      }
    }
  );

  if (!streamResult.ok) {
    console.warn(
      `[Gemini] Falha em ${model} (status ${streamResult.status}): ${streamResult.errText.slice(0, 220)}`
    );
    return {
      ok: false,
      status: streamResult.status,
      errText: streamResult.errText,
      timedOut: streamResult.timedOut,
      emittedChars: accumulated.length,
    };
  }

  const text = accumulated.trim();
  if (!text) {
    return {
      ok: false,
      status: 502,
      errText: 'A API do Gemini retornou uma resposta vazia.',
      emittedChars: 0,
    };
  }

  return {
    ok: true,
    response: {
      text,
      provider: 'gemini',
      model,
      promptTokens,
      completionTokens,
      totalTokens: totalTokens || promptTokens + completionTokens,
    },
  };
}

/** Safety-net sem streaming caso algum proxy/rede intermediária derrube conexões SSE */
async function callGeminiNonStreamFallback(
  apiKey: string,
  model: string,
  req: AICompletionRequest
): Promise<{ ok: true; response: AICompletionResponse } | { ok: false; status: number; errText: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
        generationConfig: buildGeminiGenerationConfig(model, req),
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { ok: false, status: res.status, errText };
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };
    const text =
      data.candidates?.[0]?.content?.parts
        ?.filter((p) => !p.thought)
        .map((p) => p.text || '')
        .join('')
        .trim() || '';
    if (!text) {
      return { ok: false, status: 502, errText: 'Resposta vazia da API do Gemini.' };
    }
    req.onTextChunk?.(text, text);
    return {
      ok: true,
      response: {
        text,
        provider: 'gemini',
        model,
        promptTokens: data.usageMetadata?.promptTokenCount ?? 0,
        completionTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
        totalTokens: data.usageMetadata?.totalTokenCount ?? 0,
      },
    };
  } catch (err) {
    return {
      ok: false,
      status: 408,
      errText: err instanceof Error ? err.message : 'Timeout na chamada de segurança do Gemini.',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(
  creds: ResolvedProviderCredentials,
  req: AICompletionRequest
): Promise<AICompletionResponse> {
  // Em modo rápido (cenas curtas / flashbacks / chat inicial), prioriza gemini-3.6-flash (thinking MINIMAL ~1-3s)
  // mesmo que o banco antigo ainda tenha salvo o default anterior gemini-3.8-flash!
  const primaryModel =
    req.fastMode && creds.model === 'gemini-3.8-flash' ? 'gemini-3.6-flash' : creds.model;

  const orderedModels = Array.from(new Set([primaryModel, ...GEMINI_OVERLOAD_FALLBACKS]));

  let lastStatus = 500;
  let lastErrText = '';

  for (let i = 0; i < orderedModels.length; i++) {
    const model = orderedModels[i];
    if (i > 0) {
      req.onStatus?.(`Alternando para rota mais rápida (${model})...`);
    }

    const result = await callGeminiOnce(creds.apiKey, model, req);
    if (result.ok) {
      if (i > 0) {
        console.log(`[Gemini] Fallback bem-sucedido usando ${model} após status ${lastStatus}.`);
      }
      return result.response;
    }

    // Erro de autenticação da chave (401/403): interrompe imediatamente
    if (result.status === 401 || result.status === 403) {
      throw new Error(formatFriendlyGeminiError(result.status, result.errText));
    }

    if (result.status !== 404) {
      lastStatus = result.status;
      lastErrText = result.errText;
    }

    // No primeiro modelo, se deu pico momentâneo 500/502/503 (não timeout), dá 1 pequeno fôlego antes de trocar
    if (i === 0 && [500, 502, 503].includes(result.status) && !result.timedOut) {
      await sleep(500);
    }
  }

  // Rede de segurança final sem streaming (caso SSE tenha falhado por rede intermediária)
  req.onStatus?.('Tentando conexão alternativa direta...');
  const safeRes = await callGeminiNonStreamFallback(creds.apiKey, 'gemini-3.5-flash-lite', req);
  if (safeRes.ok) {
    console.log('[Gemini] Rede de segurança direta (gemini-3.5-flash-lite) bem-sucedida.');
    return safeRes.response;
  }

  throw new Error(formatFriendlyGeminiError(lastStatus || safeRes.status, lastErrText || safeRes.errText));
}

async function callOpenAICompatible(
  baseUrl: string,
  creds: ResolvedProviderCredentials,
  req: AICompletionRequest
): Promise<AICompletionResponse> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const endpoint = `${cleanBase}/chat/completions`;
  const useStream = Boolean(req.onTextChunk) && !req.expectJson;

  const body: Record<string, unknown> = {
    model: creds.model,
    temperature: req.temperature ?? 0.85,
    max_tokens: req.maxTokens ?? 4096,
    messages: [
      { role: 'system', content: req.systemPrompt },
      { role: 'user', content: req.userPrompt },
    ],
    ...(req.expectJson ? { response_format: { type: 'json_object' } } : {}),
    ...(useStream ? { stream: true, stream_options: { include_usage: true } } : {}),
  };

  if (useStream) {
    let accumulated = '';
    let promptTokens = 0;
    let completionTokens = 0;
    let totalTokens = 0;

    const streamRes = await fetchAndReadSSE(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${creds.apiKey}`,
        },
        body: JSON.stringify(body),
      },
      {
        firstByteMs: req.firstByteTimeoutMs ?? DEFAULT_FIRST_BYTE_TIMEOUT_MS,
        idleMs: req.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS,
        totalMs: req.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS,
      },
      (payload) => {
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
          };
          if (parsed.usage) {
            promptTokens = parsed.usage.prompt_tokens ?? promptTokens;
            completionTokens = parsed.usage.completion_tokens ?? completionTokens;
            totalTokens = parsed.usage.total_tokens ?? totalTokens;
          }
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            accumulated += delta;
            req.onTextChunk?.(delta, accumulated);
          }
        } catch {
          // Ignora pacotes parciais
        }
      }
    );

    if (!streamRes.ok) {
      throw new Error(`Erro na API (${creds.provider}, ${streamRes.status}): ${streamRes.errText.slice(0, 400)}`);
    }

    const text = accumulated.trim();
    if (!text) {
      throw new Error(`A API (${creds.provider}) retornou uma resposta vazia.`);
    }

    return {
      text,
      provider: creds.provider,
      model: creds.model,
      promptTokens,
      completionTokens,
      totalTokens: totalTokens || promptTokens + completionTokens,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${creds.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Erro na API (${creds.provider}, ${res.status}): ${errText.slice(0, 400)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };

    const text = data.choices?.[0]?.message?.content?.trim() || '';
    if (!text) {
      throw new Error(`A API (${creds.provider}) retornou uma resposta vazia.`);
    }

    return {
      text,
      provider: creds.provider,
      model: creds.model,
      promptTokens: data.usage?.prompt_tokens ?? 0,
      completionTokens: data.usage?.completion_tokens ?? 0,
      totalTokens: data.usage?.total_tokens ?? 0,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callAnthropic(
  creds: ResolvedProviderCredentials,
  req: AICompletionRequest
): Promise<AICompletionResponse> {
  const endpoint = 'https://api.anthropic.com/v1/messages';
  const useStream = Boolean(req.onTextChunk) && !req.expectJson;

  if (useStream) {
    let accumulated = '';
    let promptTokens = 0;
    let completionTokens = 0;

    const streamRes = await fetchAndReadSSE(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': creds.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: creds.model,
          max_tokens: req.maxTokens ?? 4096,
          temperature: req.temperature ?? 0.85,
          system: req.systemPrompt,
          messages: [{ role: 'user', content: req.userPrompt }],
          stream: true,
        }),
      },
      {
        firstByteMs: req.firstByteTimeoutMs ?? DEFAULT_FIRST_BYTE_TIMEOUT_MS,
        idleMs: req.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS,
        totalMs: req.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS,
      },
      (payload) => {
        try {
          const ev = JSON.parse(payload) as {
            type?: string;
            message?: { usage?: { input_tokens?: number } };
            usage?: { output_tokens?: number };
            delta?: { type?: string; text?: string };
          };
          if (ev.type === 'message_start' && ev.message?.usage?.input_tokens) {
            promptTokens = ev.message.usage.input_tokens;
          }
          if (ev.type === 'message_delta' && ev.usage?.output_tokens) {
            completionTokens = ev.usage.output_tokens;
          }
          if (ev.type === 'content_block_delta' && ev.delta?.text) {
            accumulated += ev.delta.text;
            req.onTextChunk?.(ev.delta.text, accumulated);
          }
        } catch {
          // Ignora pacotes parciais
        }
      }
    );

    if (!streamRes.ok) {
      throw new Error(`Erro na API da Anthropic (${streamRes.status}): ${streamRes.errText.slice(0, 400)}`);
    }

    const text = accumulated.trim();
    if (!text) {
      throw new Error('A API da Anthropic retornou uma resposta vazia.');
    }

    return {
      text,
      provider: 'anthropic',
      model: creds.model,
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': creds.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: creds.model,
        max_tokens: req.maxTokens ?? 4096,
        temperature: req.temperature ?? 0.85,
        system: req.systemPrompt,
        messages: [{ role: 'user', content: req.userPrompt }],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Erro na API da Anthropic (${res.status}): ${errText.slice(0, 400)}`);
    }

    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    const text =
      data.content
        ?.filter((c) => c.type === 'text')
        .map((c) => c.text || '')
        .join('')
        .trim() || '';

    if (!text) {
      throw new Error('A API da Anthropic retornou uma resposta vazia.');
    }

    const pt = data.usage?.input_tokens ?? 0;
    const ct = data.usage?.output_tokens ?? 0;
    return {
      text,
      provider: 'anthropic',
      model: creds.model,
      promptTokens: pt,
      completionTokens: ct,
      totalTokens: pt + ct,
    };
  } finally {
    clearTimeout(timer);
  }
}
