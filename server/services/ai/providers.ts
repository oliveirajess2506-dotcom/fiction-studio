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

async function callGemini(
  creds: ResolvedProviderCredentials,
  req: AICompletionRequest
): Promise<AICompletionResponse> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    creds.model
  )}:generateContent`;

  const isGemini3OrNewer = /^gemini-[34]/i.test(creds.model);
  const safeMaxTokens = isGemini3OrNewer
    ? Math.max(req.maxTokens ?? 8192, 16384)
    : req.maxTokens ?? 4096;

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
      'x-goog-api-key': creds.apiKey,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Erro na API do Gemini (${res.status}): ${errText.slice(0, 400)}`);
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
    throw new Error('A API do Gemini retornou uma resposta vazia.');
  }

  return {
    text,
    provider: 'gemini',
    model: creds.model,
    promptTokens: data.usageMetadata?.promptTokenCount ?? 0,
    completionTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
    totalTokens: data.usageMetadata?.totalTokenCount ?? 0,
  };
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
