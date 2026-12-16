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
  gemini: 'gemini-3.8-flash',
  openai: 'gpt-4.1',
  anthropic: 'claude-sonnet-4-20250514',
  custom: 'gpt-4o-mini',
};

const DEFAULT_IMAGE_MODELS: Record<ImageProviderType, string> = {
  gemini: 'gemini-nano-banana-3',
  openai: 'gpt-image-1',
  custom: 'custom-image',
};

function normalizeGeminiTextModel(model: string): string {
  const clean = model.trim();
  if (!clean || clean === 'gemini-2.5-pro' || clean === 'gemini-1.5-pro' || clean === 'gemini-1.5-flash') {
    return 'gemini-3.8-flash';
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
        ? stored.geminiModel || process.env.GEMINI_MODEL || DEFAULT_MODELS.gemini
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

const GEMINI_OVERLOAD_FALLBACKS = ['gemini-2.5-flash', 'gemini-3.8-flash-lite', 'gemini-2.5-flash-lite'];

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

async function callGeminiOnce(
  apiKey: string,
  model: string,
  req: AICompletionRequest
): Promise<
  | { ok: true; response: AICompletionResponse }
  | { ok: false; status: number; errText: string }
> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const isGemini3OrNewer = /^gemini-[34]/i.test(model);
  const safeMaxTokens = isGemini3OrNewer
    ? Math.max(req.maxTokens ?? 8192, 16384)
    : Math.max(req.maxTokens ?? 4096, 8192);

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
    generationConfig: {
      ...(isGemini3OrNewer
        ? { thinkingConfig: { thinkingLevel: 'LOW' } }
        : { temperature: req.temperature ?? 0.85 }),
      maxOutputTokens: safeMaxTokens,
      ...(req.expectJson ? { responseMimeType: 'application/json' } : {}),
    },
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    return { ok: false, status: res.status, errText };
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      totalTokenCount?: number;
    };
  };

  const text =
    data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || '')
      .join('')
      .trim() || '';

  if (!text) {
    return { ok: false, status: 502, errText: 'A API do Gemini retornou uma resposta vazia.' };
  }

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
}

async function callGemini(
  creds: ResolvedProviderCredentials,
  req: AICompletionRequest
): Promise<AICompletionResponse> {
  // 1. Tenta o modelo principal (com até 2 tentativas rápidas se houver pico 503/5xx)
  let lastStatus = 500;
  let lastErrText = '';

  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await callGeminiOnce(creds.apiKey, creds.model, req);
    if (result.ok) return result.response;

    lastStatus = result.status;
    lastErrText = result.errText;

    const isRetryable = [429, 500, 502, 503, 504].includes(result.status);
    if (!isRetryable) {
      throw new Error(formatFriendlyGeminiError(result.status, result.errText));
    }
    if (attempt === 0) {
      await sleep(1600);
    }
  }

  // 2. Se o modelo principal continuar sobrecarregado (503/429/5xx), tenta modelos reservas do Gemini
  for (const fallbackModel of GEMINI_OVERLOAD_FALLBACKS) {
    if (fallbackModel === creds.model) continue;
    const result = await callGeminiOnce(creds.apiKey, fallbackModel, req);
    if (result.ok) {
      console.log(`[Gemini] Fallback automático bem-sucedido usando ${fallbackModel} após erro ${lastStatus}.`);
      return result.response;
    }
    // Se um fallback não existir (404), simplesmente pula para o próximo
    if (result.status !== 404) {
      lastStatus = result.status;
      lastErrText = result.errText;
    }
  }

  throw new Error(formatFriendlyGeminiError(lastStatus, lastErrText));
}

async function callOpenAICompatible(
  baseUrl: string,
  creds: ResolvedProviderCredentials,
  req: AICompletionRequest
): Promise<AICompletionResponse> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const endpoint = `${cleanBase}/chat/completions`;

  const body: Record<string, unknown> = {
    model: creds.model,
    temperature: req.temperature ?? 0.85,
    max_tokens: req.maxTokens ?? 4096,
    messages: [
      { role: 'system', content: req.systemPrompt },
      { role: 'user', content: req.userPrompt },
    ],
    ...(req.expectJson ? { response_format: { type: 'json_object' } } : {}),
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${creds.apiKey}`,
    },
    body: JSON.stringify(body),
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
}

async function callAnthropic(
  creds: ResolvedProviderCredentials,
  req: AICompletionRequest
): Promise<AICompletionResponse> {
  const endpoint = 'https://api.anthropic.com/v1/messages';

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
}
