import type {
  PublicFigureCandidate,
  PublicFigureResearchResult,
} from '../../../shared/types.js';
import type { FictionDatabase } from '../../db/database.js';

interface WikiSearchResponse {
  query?: {
    search?: Array<{
      pageid: number;
      title: string;
      snippet: string;
    }>;
  };
}

interface WikiSummaryResponse {
  title?: string;
  description?: string;
  extract?: string;
  content_urls?: { desktop?: { page?: string } };
}

function stripHtml(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .trim();
}

async function searchWikipedia(
  lang: 'pt' | 'en',
  query: string
): Promise<PublicFigureCandidate[]> {
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    query
  )}&srlimit=5&format=json&origin=*`;

  const res = await fetch(url, {
    headers: { 'User-Agent': 'FictionStudio/1.0 (https://fictionstudio.local)' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as WikiSearchResponse;
  const hits = data.query?.search || [];

  const candidates: PublicFigureCandidate[] = [];
  for (const hit of hits.slice(0, 4)) {
    let summary = stripHtml(hit.snippet);
    let profession = '';
    let pageUrl = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`;

    try {
      const sumRes = await fetch(
        `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title)}`,
        {
          headers: { 'User-Agent': 'FictionStudio/1.0 (https://fictionstudio.local)' },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (sumRes.ok) {
        const sumData = (await sumRes.json()) as WikiSummaryResponse;
        if (sumData.extract) summary = sumData.extract.slice(0, 450);
        if (sumData.description) profession = sumData.description;
        if (sumData.content_urls?.desktop?.page) pageUrl = sumData.content_urls.desktop.page;
      }
    } catch {
      // fallback para snippet da busca
    }

    candidates.push({
      id: `wiki-${lang}-${hit.pageid}`,
      name: hit.title,
      summary,
      profession: profession || 'Personalidade pública / referência localizada',
      publicContext: summary,
      knownRelations: '',
      sourceUrl: pageUrl,
      sourceName: lang === 'pt' ? 'Wikipedia (PT)' : 'Wikipedia (EN)',
      confidence: hit.title.toLowerCase().includes(query.toLowerCase().split(',')[0].trim())
        ? 'alta'
        : 'media',
    });
  }
  return candidates;
}

async function searchTavily(apiKey: string, query: string): Promise<PublicFigureCandidate[]> {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      search_depth: 'basic',
      max_results: 4,
      include_answer: false,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    results?: Array<{ title: string; url: string; content: string }>;
  };
  return (data.results || []).map((r, idx) => ({
    id: `tavily-${idx}-${Date.now()}`,
    name: r.title.split(/[|\-–]/)[0].trim() || query,
    summary: r.content.slice(0, 420),
    profession: 'Fonte pública da web',
    publicContext: r.content.slice(0, 420),
    knownRelations: '',
    sourceUrl: r.url,
    sourceName: 'Pesquisa Web (Tavily)',
    confidence: 'media',
  }));
}

async function searchSerper(apiKey: string, query: string): Promise<PublicFigureCandidate[]> {
  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': apiKey,
    },
    body: JSON.stringify({ q: query, gl: 'br', hl: 'pt-br', num: 5 }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    knowledgeGraph?: { title?: string; type?: string; description?: string; descriptionLink?: string };
    organic?: Array<{ title: string; link: string; snippet: string }>;
  };

  const results: PublicFigureCandidate[] = [];
  if (data.knowledgeGraph?.title) {
    results.push({
      id: `serper-kg-${Date.now()}`,
      name: data.knowledgeGraph.title,
      summary: data.knowledgeGraph.description || '',
      profession: data.knowledgeGraph.type || 'Personalidade pública',
      publicContext: data.knowledgeGraph.description || '',
      knownRelations: '',
      sourceUrl: data.knowledgeGraph.descriptionLink || '',
      sourceName: 'Google Knowledge Graph (Serper)',
      confidence: 'alta',
    });
  }
  for (const [idx, item] of (data.organic || []).slice(0, 3).entries()) {
    results.push({
      id: `serper-${idx}-${Date.now()}`,
      name: item.title.split(/[|\-–]/)[0].trim() || query,
      summary: item.snippet,
      profession: 'Resultado de busca pública',
      publicContext: item.snippet,
      knownRelations: '',
      sourceUrl: item.link,
      sourceName: 'Pesquisa Web (Serper)',
      confidence: 'media',
    });
  }
  return results;
}

export async function researchPublicFigure(
  db: FictionDatabase,
  userId: string,
  name: string,
  contextHint?: string
): Promise<PublicFigureResearchResult> {
  const cleanName = name.trim();
  const fullQuery = contextHint?.trim() ? `${cleanName} ${contextHint.trim()}` : cleanName;
  const stored = db.getProviderSettings(userId);
  const tavilyKey = stored.tavilyApiKey?.trim() || process.env.TAVILY_API_KEY?.trim();
  const serperKey = stored.serperApiKey?.trim() || process.env.SERPER_API_KEY?.trim();

  const sourcesUsed: string[] = [];
  const candidates: PublicFigureCandidate[] = [];
  const errors: string[] = [];

  // 1. Fontes web aprofundadas (ótimas para criadores de conteúdo menos conhecidos como "Marcel, da Netolab")
  if (serperKey) {
    try {
      const res = await searchSerper(serperKey, fullQuery);
      sourcesUsed.push('Serper (Google Search)');
      candidates.push(...res);
    } catch (e) {
      errors.push(`Serper indisponível: ${e instanceof Error ? e.message : 'erro'}`);
    }
  }

  if (tavilyKey) {
    try {
      const res = await searchTavily(tavilyKey, fullQuery);
      sourcesUsed.push('Tavily Web Search');
      candidates.push(...res);
    } catch (e) {
      errors.push(`Tavily indisponível: ${e instanceof Error ? e.message : 'erro'}`);
    }
  }

  // 2. Wikipedia PT e EN (gratuitas, sem necessidade de chave)
  try {
    const ptHits = await searchWikipedia('pt', fullQuery);
    sourcesUsed.push('Wikipedia (PT)');
    candidates.push(...ptHits);
  } catch (e) {
    errors.push(`Wikipedia PT indisponível no ambiente atual: ${e instanceof Error ? e.message : 'erro'}`);
  }

  if (candidates.length < 2) {
    try {
      const enHits = await searchWikipedia('en', fullQuery);
      sourcesUsed.push('Wikipedia (EN)');
      candidates.push(...enHits);
    } catch (e) {
      errors.push(`Wikipedia EN indisponível: ${e instanceof Error ? e.message : 'erro'}`);
    }
  }

  // Deduplicar por nome normalizado
  const seen = new Set<string>();
  const deduped = candidates.filter((c) => {
    const key = `${c.name.toLowerCase()}::${c.sourceName}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Detectar ambiguidade / homônimos (vários nomes distintos ou múltiplas correspondências)
  const distinctNames = new Set(deduped.map((c) => c.name.toLowerCase()));
  const ambiguous = deduped.length > 1 && distinctNames.size > 1;

  let warning: string | undefined;
  if (deduped.length === 0) {
    warning =
      errors.length > 0
        ? `Não foi possível consultar fontes externas agora (${errors[0]}). Você pode informar ou complementar o contexto público manualmente abaixo — ele será tratado separadamente das adaptações ficcionais.`
        : `Nenhum verbete direto foi encontrado para "${fullQuery}" na Wikipedia. Para criadores de conteúdo ou personalidades menos documentadas na Wikipedia, você pode configurar Tavily/Serper em Configurações ou preencher/complementar o contexto conhecido manualmente abaixo.`;
  } else if (ambiguous) {
    warning =
      'Foram encontradas múltiplas correspondências ou homônimos. Selecione exatamente quem você deseja incluir antes de confirmar — nunca assumimos uma identidade sem sua confirmação.';
  }

  return {
    query: fullQuery,
    ambiguous,
    candidates: deduped.slice(0, 6),
    sourcesUsed,
    warning,
  };
}
