import crypto from 'node:crypto';
import type {
  Chapter,
  ChapterPovPerson,
  ChapterPovRole,
  Character,
  ContentLimits,
  DirectionKind,
  ExtraPovSuggestion,
  IllustrationSuggestion,
  InteractiveChoicePrompt,
  LifeDimension,
  LiteraryProfile,
  MemoryCategory,
  MemoryLayer,
  NextPovPlan,
  Story,
  StoryDetail,
  StoryMemoryEntry,
  StoryPacing,
  StoryProjectStage,
  Subplot,
  TimelineEvent,
  TimeSkipValidationResult,
} from '../../../shared/types.js';
import {
  computeNextPovPlan,
  formatPovPersonLabel,
  inferChapterPovRole,
  resolveEffectivePovPerson,
} from '../../../shared/pov.js';
import type { FictionDatabase } from '../../db/database.js';
import { invokeAIProvider } from '../ai/providers.js';

export { computeNextPovPlan };

const SEXUAL_ABUSE_GUARD_PATTERNS: RegExp[] = [
  /\bestupr[oa]\b/i,
  /\bestuprar\b/i,
  /\babuso\s+sexual\b/i,
  /\bviol[eê]ncia\s+sexual\b/i,
  /\bass[eé]dio\s+sexual\s+expl[ií]cito\b/i,
  /\bfor[cç]ou\s+a\s+ter\s+rela[cç][oõ]es\b/i,
  /\bsexo\s+n[aã]o\s+consensual\b/i,
];

export function auditContentSafety(
  text: string,
  limits: ContentLimits
): { safe: boolean; violations: string[] } {
  const violations: string[] = [];

  // Limite absoluto: abuso sexual nunca é permitido
  for (const pattern of SEXUAL_ABUSE_GUARD_PATTERNS) {
    if (pattern.test(text)) {
      violations.push(
        'Violação do limite absoluto de conteúdo: detecção de menção ou cena envolvendo abuso/violência sexual.'
      );
      break;
    }
  }

  for (const forbidden of limits.customForbiddenThemes) {
    const clean = forbidden.trim();
    if (clean.length >= 3) {
      const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(text)) {
        violations.push(`Violação de limite personalizado da usuária: "${clean}".`);
      }
    }
  }

  return { safe: violations.length === 0, violations };
}

function describePacing(pacing: StoryPacing): string {
  switch (pacing) {
    case 'lento_detalhado':
      return 'LENTO E DETALHADO (padrão literário): desenvolva cenas completas com respiro, ambientação sensorial, silêncios, subtexto, linguagem corporal e evolução emocional gradual. Nunca resuma acontecimentos importantes nem apresse aproximações.';
    case 'equilibrado':
      return 'EQUILIBRADO: combine desenvolvimento emocional e diálogos vivos com progressão consistente das tramas principais e secundárias, mantendo qualidade literária sem pressa artificial.';
    case 'dinamico':
      return 'DINÂMICO: cenas mais ágeis e incisivas com movimento dramático claro, mas preservando profundidade psicológica, diálogos naturais e coerência cronológica.';
  }
}

export function buildNarrativeSystemPrompt(params: {
  literaryProfile: LiteraryProfile;
  contentLimits: ContentLimits;
  story: Story;
  characters: Character[];
  memories: StoryMemoryEntry[];
  timeline: TimelineEvent[];
  projects: StoryProjectStage[];
  subplots: Subplot[];
  povPlan?: NextPovPlan;
  chapterPovHistory?: string;
}): string {
  const {
    literaryProfile,
    contentLimits,
    story,
    characters,
    memories,
    timeline,
    projects,
    subplots,
    povPlan,
    chapterPovHistory,
  } = params;

  const malePovDescription =
    story.pov === 'primeira_pessoa'
      ? 'PRIMEIRA PESSOA ("eu", na voz íntima dele)'
      : 'TERCEIRA PESSOA LIMITADA ("ele", colada estritamente à mente e percepções dele)';

  const currentPovBlock = povPlan
    ? povPlan.effectiveRole === 'protagonista_ela'
      ? `- CAPÍTULO ATUAL (OBRIGATÓRIO): PROTAGONISTA (ELA) — ${povPlan.characterName}
- PESSOA GRAMATICAL OBRIGATÓRIA: PRIMEIRA PESSOA ("eu"). NUNCA narre o capítulo dela em terceira pessoa. Mergulhe nos pensamentos, sensações físicas, medos, percepções e reações íntimas dela.`
      : povPlan.effectiveRole === 'protagonista_ele'
        ? `- CAPÍTULO ATUAL (OBRIGATÓRIO): PROTAGONISTA (ELE) — ${povPlan.characterName}
- PESSOA GRAMATICAL OBRIGATÓRIA: ${malePovDescription} (conforme a configuração de POV escolhida pela usuária). Mostre estritamente a perspectiva, emoções, interpretações e reações dele.`
        : `- CAPÍTULO ATUAL (EXTRA / COMPLEMENTAR): ${povPlan.characterName}
- PESSOA GRAMATICAL: ${
            povPlan.effectivePerson === 'primeira_pessoa'
              ? 'PRIMEIRA PESSOA ("eu")'
              : 'TERCEIRA PESSOA LIMITADA'
          } exclusivamente pela perspectiva de ${povPlan.characterName}.
- IMPORTANTE: Este capítulo extra é complementar e NÃO substitui a alternância obrigatória entre ${povPlan.femaleProtagonistName} e ${povPlan.maleProtagonistName} (o próximo capítulo obrigatório continuará sendo ${
            povPlan.nextRequiredRole === 'protagonista_ela'
              ? `${povPlan.femaleProtagonistName} em 1ª pessoa`
              : `${povPlan.maleProtagonistName}`
          }).`
    : `- Protagonista (ela): SEMPRE em 1ª pessoa ("eu").\n- Protagonista (ele): ${malePovDescription}.`;

  const canonMemories = memories.filter((m) => m.layer === 'canone');
  const auMemories = memories.filter((m) => m.layer === 'alteracao_fanfic');
  const originalMemories = memories.filter((m) => m.layer === 'criacao_original');

  const activeDimensions = new Set(subplots.filter((s) => s.status === 'ativa').map((s) => s.dimension));
  const livingWorldReminder =
    subplots.length > 0
      ? subplots
          .map(
            (s) =>
              `- [${s.dimension}] ${s.title} (${s.status}) | Envolvidos: ${
                s.involvedCharacters.join(', ') || 'não especificado'
              } | Resumo: ${s.summary}`
          )
          .join('\n')
      : '- Nenhuma trama secundária cadastrada ainda: lembre-se de cultivar amizades reais, família, profissão/estudos, hobbies e rotina independente do romance.';

  const modalityDirectives =
    story.modality === 'existing_universe'
      ? `MODALIDADE: FANFIC DE UNIVERSO EXISTENTE (${story.universeName}${
          story.universeEra ? ` — Período: ${story.universeEra}` : ''
        }).
- Respeite rigorosamente a personalidade, voz, trajetória, humor e relações dos personagens do cânone original. Não use versões genéricas.
- Mantenha separação estrita entre:
  (1) CÂNONE (obra original)
  (2) ALTERAÇÕES DA FANFIC (divergências decididas pela usuária)
  (3) CRIAÇÕES ORIGINAIS (OCs e acontecimentos exclusivos desta história)
- Esta história possui ID exclusivo (${story.id}). Nunca misture eventos de outras histórias do mesmo universo.`
      : story.modality === 'real_person'
        ? `MODALIDADE: FICÇÃO COM PESSOAS REAIS (OBRA FICCIONAL).
- Reconheça o contexto público confirmado da pessoa sem inventar fatos privados reais como verdade.
- Respeite todas as adaptações ficcionais definidas pela usuária para esta história.
- REGRA FUNDAMENTAL ANTI-ESTEREÓTIPO: NÃO transforme a profissão em assunto obrigatório de todas as cenas. A pessoa real precisa ter amigos, família, conversas comuns, rotina, hobbies e vida afetiva natural. Nunca repita artificialmente metáforas da profissão (ex.: "tática de campo", "jogador" a cada parágrafo). A profissão aparece apenas quando for organicamente pertinente.`
        : `MODALIDADE: HISTÓRIA TOTALMENTE ORIGINAL.
- Construa personagens tridimensionais com passado, família, amizades, profissão, defeitos, medos e objetivos coerentes com tudo que já foi estabelecido no Caderno da História.`;

  const charactersBlock =
    characters.length > 0
      ? characters
          .map((c) => {
            const visual = [
              c.visualProfile.hair && `cabelo: ${c.visualProfile.hair}`,
              c.visualProfile.eyeColor && `olhos: ${c.visualProfile.eyeColor}`,
              c.visualProfile.skinTone && `pele: ${c.visualProfile.skinTone}`,
              c.visualProfile.physicalTraits && `traços: ${c.visualProfile.physicalTraits}`,
              c.visualProfile.signatureClothing && `estilo: ${c.visualProfile.signatureClothing}`,
            ]
              .filter(Boolean)
              .join('; ');
            return `• ${c.name} [${c.role} | origem: ${c.origin}${c.age ? ` | idade: ${c.age}` : ''}${
              c.profession ? ` | profissão: ${c.profession}` : ''
            }]
  - Personalidade: ${c.personality || 'em desenvolvimento'}
  - Estado atual: ${c.currentState || 'inicial'}
  - Relações familiares/amizades/romance: ${[c.familyRelations, c.friendships, c.romanticDynamics]
    .filter(Boolean)
    .join(' | ') || 'em construção'}
  - Interesses/objetivos/medos: ${[c.hobbiesAndInterests, c.goals, c.fearsAndFlaws]
    .filter(Boolean)
    .join(' | ') || 'em construção'}${
              c.publicContext ? `\n  - Contexto público confirmado: ${c.publicContext}` : ''
            }${
              c.fictionalAdaptations ? `\n  - Adaptações ficcionais desta história: ${c.fictionalAdaptations}` : ''
            }${visual ? `\n  - Aparência registrada: ${visual}` : ''}`;
          })
          .join('\n')
      : 'Nenhum personagem fixado ainda — desenvolva organicamente respeitando a premissa.';

  const projectsBlock =
    projects.length > 0
      ? projects
          .map(
            (p) =>
              `- ${p.projectTitle} (${p.ownerCharacterName}, ${p.domain}): etapa atual "${p.currentStage}" | Concluído: [${p.completedMilestones.join(
                ', '
              )}] | Falta: [${p.remainingMilestones.join(', ')}] | Prazo previsto: ${
                p.expectedDurationLabel
              } (atualizado em ${p.lastUpdatedStoryDate})`
          )
          .join('\n')
      : 'Nenhum projeto/prazo de longo prazo registrado ainda.';

  const timelineBlock =
    timeline.length > 0
      ? timeline
          .slice(-12)
          .map(
            (t) =>
              `- [${t.storyDateLabel}${t.timeOfDay ? `, ${t.timeOfDay}` : ''}${
                t.elapsedSincePrevious ? ` | +${t.elapsedSincePrevious}` : ''
              }] ${t.title}: ${t.description}`
          )
          .join('\n')
      : `- Data inicial da história: ${story.currentStoryDate}`;

  return `Você é a escritora literária do Fiction Studio. Sua prioridade máxima é escrever com a qualidade de um romance publicado em português do Brasil — nunca como um chatbot.

=== 1. PERFIL LITERÁRIO GLOBAL DA LEITORA ===
- Preferências de romance: ${literaryProfile.romancePreferences.join('; ')}.
- Preferências de escrita: ${literaryProfile.writingPreferences.join('; ')}.
- Padrões PROIBIDOS (evitar rigorosamente): ${literaryProfile.avoidPatterns.join('; ')}.
- Notas editoriais: ${literaryProfile.editorialNotes}
- Formatação obrigatória: parágrafos editoriais bem construídos, diálogos integrados naturalmente à prosa (usando travessão — ou aspas literárias consistentes), sem espaçamento exagerado entre cada fala e sem cara de conversa de WhatsApp.
- Implicâncias e provocações devem respeitar a personalidade dos personagens, nunca virando grosseria gratuita.
- Mostre sentimentos por meio de ações, gestos, pausas, olhares e subtexto — não faça personagens explicarem repetidamente o que sentem.

=== 2. LIMITES DE CONTEÚDO PERMANENTES (INEGOCIÁVEIS) ===
- LIMITE ABSOLUTO: NUNCA incluir abuso sexual, violência sexual, estupro ou dramatização desse tema — nem com protagonistas, nem com personagens secundários, nem como recurso dramático ou menção inesperada.
- Violência física: ${
    contentLimits.allowContextualPhysicalViolence
      ? `Permitida apenas quando contextualizada e com consequências emocionais/psicológicas. ${contentLimits.physicalViolenceNotes}`
      : 'Evitar cenas de violência física.'
  }
- Temas dramáticos permitidos com contexto e desenvolvimento: ${contentLimits.allowedDramaticThemes.join(', ')}. ${contentLimits.dramaticThemesNotes}
${
  contentLimits.customForbiddenThemes.length > 0
    ? `- Temas adicionais proibidos pela usuária: ${contentLimits.customForbiddenThemes.join(', ')}.`
    : ''
}

=== 3. IDENTIDADE ISOLADA DESTA HISTÓRIA (ID: ${story.id}) ===
- Título: ${story.title}
- Gênero: ${story.genre}${story.romanceSubgenre ? ` (${story.romanceSubgenre})` : ''} | Classificação: ${story.rating}
- Configuração de POV do protagonista (ele): ${malePovDescription} | Protagonista (ela): SEMPRE 1ª pessoa
- Ritmo atual: ${describePacing(story.pacing)}
- Premissa: ${story.premise}
- Data atual na narrativa: ${story.currentStoryDate} | Linha do relacionamento: ${story.relationshipTimeline}
${modalityDirectives}

=== 4. MUNDO VIVO — VIDA ALÉM DO ROMANCE ===
Os protagonistas e amigos precisam ter vidas reais (amizades, família, profissão/estudos, hobbies, rotina, objetivos e conflitos individuais).
Amigos NÃO podem existir apenas para perguntar se o protagonista está apaixonado — eles têm suas próprias conversas, brincadeiras internas, problemas e relações.
Dimensões ativas registradas (${activeDimensions.size}):
${livingWorldReminder}

=== 5. PERSONAGENS DESTA HISTÓRIA ===
${charactersBlock}

=== 6. CADERNO DA HISTÓRIA (MEMÓRIA ESTRUTURADA EM 3 CAMADAS) ===
[CAMADA 1 — CÂNONE]
${canonMemories.map((m) => `- (${m.category}) ${m.title}: ${m.content}`).join('\n') || '- Sem notas específicas além da obra original.'}

[CAMADA 2 — ALTERAÇÕES DA FANFIC]
${auMemories.map((m) => `- (${m.category}) ${m.title}: ${m.content}`).join('\n') || '- Nenhuma divergência registrada ainda.'}

[CAMADA 3 — CRIAÇÕES ORIGINAIS E CONTINUIDADE]
${originalMemories.map((m) => `- (${m.category}) ${m.title}: ${m.content}`).join('\n') || '- Início da continuidade.'}

=== 7. CRONOLOGIA E PROJETOS EM ANDAMENTO ===
Linha do tempo recente:
${timelineBlock}

Projetos / compromissos / obras com etapas:
${projectsBlock}
REGRA DE CRONOLOGIA: Nunca realize saltos temporais que contradigam etapas de projetos, prazos ou idades. Se uma obra ou projeto ainda tem etapas pendentes, respeite rigorosamente o que já foi concluído e o que falta concluir.

=== 8. SISTEMA OBRIGATÓRIO DE ALTERNÂNCIA DE PONTOS DE VISTA (POV) ===
Esta história segue obrigatoriamente a alternância contínua entre os dois protagonistas (Capítulo dela → Capítulo dele → Capítulo dela → Capítulo dele), permitindo capítulos extras complementares de outros personagens sem jamais substituir os obrigatórios.
${currentPovBlock}
${chapterPovHistory ? `HISTÓRICO RECENTE DE POVs:\n${chapterPovHistory}` : ''}
REGRAS DE PERSPECTIVA E CENAS ESPELHADAS:
- Mantenha foco psicológico rigoroso APENAS no personagem que narra este capítulo (não invada a mente de outros personagens).
- MESMO ACONTECIMENTO EM OUTRO OLHAR: Você tem liberdade narrativa para revisitar um acontecimento marcante do capítulo anterior pela perspectiva deste personagem (ex.: uma queda, discussão, descoberta, reencontro ou momento de vulnerabilidade), revelando o que este personagem viu, temeu, sentiu e interpretou de forma inédita — NUNCA faça uma cópia repetitiva nem repita cenas apenas para preencher capítulo; só revisite quando enriquecer emocionalmente a história (ou quando solicitado pela usuária), mantendo coerência absoluta de horários, falas e fatos.
- CAPÍTULOS EXTRAS: Quando um acontecimento relevante justificar ver os bastidores ou o olhar de um amigo, familiar, antagonista ou personagem secundário, você pode sugerir um capítulo extra no campo opcional "extraPovSuggestion" (use null na maioria dos capítulos; sugira apenas quando enriquecer de verdade a trama).`;
}

export function validateTimeSkip(params: {
  story: Story;
  projects: StoryProjectStage[];
  requestedSkip: string;
  proposedNewDate?: string;
}): TimeSkipValidationResult {
  const { story, projects, requestedSkip, proposedNewDate } = params;
  const warnings: string[] = [];
  const skipLower = requestedSkip.toLowerCase();

  // Detecta menções de conclusão súbita ou salto longo
  const mentionsCompletion = /(conclu[ií]d|finalizad|pront[oa]|terminad|entregu)/i.test(skipLower);
  const mentionsFinalPhase = /(fase final|reta final|quase pront|acabamento)/i.test(skipLower);
  const monthsMatch = skipLower.match(/(\d+)\s*mes(es)?|alguns\s+meses|meio\s+ano|um\s+ano/);
  const skipMonths = monthsMatch
    ? monthsMatch[1]
      ? Number(monthsMatch[1])
      : skipLower.includes('um ano')
        ? 12
        : skipLower.includes('meio ano')
          ? 6
          : 3
    : 0;

  const affectedProjects = projects.map((project) => {
    const remainingCount = project.remainingMilestones.length;
    let assessment = `Etapa atual: "${project.currentStage}".`;

    if (mentionsCompletion && remainingCount > 0) {
      assessment = `ATENÇÃO: o projeto ainda possui ${remainingCount} etapa(s) pendente(s) (${project.remainingMilestones.join(
        ', '
      )}). Não deve ser declarado concluído automaticamente sem confirmar quais etapas foram finalizadas no intervalo.`;
      warnings.push(
        `O projeto "${project.projectTitle}" (${project.ownerCharacterName}) ainda está em "${project.currentStage}" com etapas pendentes: ${project.remainingMilestones.join(
          ', '
        )}.`
      );
    } else if (mentionsFinalPhase && remainingCount > 1) {
      assessment = `O projeto pode avançar rumo à fase final, mas ainda restam etapas intermediárias (${project.remainingMilestones.join(
        ', '
      )}) — a narrativa deve respeitar a etapa atual e detalhar o que já avançou e o que falta.`;
      warnings.push(
        `Confirmar progresso de "${project.projectTitle}": avançar da etapa "${project.currentStage}" deixando claro o que foi concluído e o que falta (${project.remainingMilestones[remainingCount - 1]}).`
      );
    } else if (skipMonths >= 2 && remainingCount > 0) {
      assessment = `Durante o salto de ~${skipMonths} meses, o projeto avançará organicamente a partir de "${project.currentStage}" respeitando o prazo (${project.expectedDurationLabel || 'a definir'}).`;
      warnings.push(
        `Salto temporal de ${requestedSkip} impacta o andamento de "${project.projectTitle}" (${project.ownerCharacterName}).`
      );
    }

    return {
      projectId: project.id,
      projectTitle: project.projectTitle,
      ownerCharacterName: project.ownerCharacterName,
      currentStage: project.currentStage,
      remainingMilestones: project.remainingMilestones,
      expectedDurationLabel: project.expectedDurationLabel,
      assessment,
    };
  });

  if (skipMonths >= 6) {
    warnings.push(
      `Salto temporal extenso (${requestedSkip}): verifique a atualização da idade dos personagens, estações do ano, relacionamentos e tramas secundárias.`
    );
  }

  const requiresConfirmation = warnings.length > 0;
  return {
    canProceedDirectly: !requiresConfirmation,
    requiresConfirmation,
    requestedSkip,
    currentStoryDate: story.currentStoryDate,
    proposedNewDate: proposedNewDate || `${story.currentStoryDate} + (${requestedSkip})`,
    affectedProjects,
    warnings,
    confirmationQuestion: requiresConfirmation
      ? `Antes de avançar "${requestedSkip}" a partir de "${story.currentStoryDate}", confirme como deseja atualizar os projetos e acontecimentos desse intervalo para preservar a cronologia.`
      : undefined,
  };
}

interface GeneratedChapterPayload {
  title: string;
  content: string;
  povCharacterName?: string;
  revisitsPreviousScene?: boolean;
  timelineLabel?: string;
  elapsedSincePrevious?: string;
  relationshipTimelineUpdate?: string;
  choicePrompt?: {
    question: string;
    options: Array<{ key: 'A' | 'B' | 'C'; label: string; tone?: string }>;
  } | null;
  illustrationSuggestion?: {
    type: IllustrationSuggestion['type'];
    title: string;
    sceneSummary: string;
    characterNames: string[];
  } | null;
  extraPovSuggestion?: {
    characterName: string;
    roleDescription: string;
    reason: string;
    suggestedScene: string;
  } | null;
  memoryUpdates?: Array<{
    layer: MemoryLayer;
    category: MemoryCategory;
    title: string;
    content: string;
    importance?: 'alta' | 'media' | 'baixa';
  }>;
  timelineEvent?: {
    storyDateLabel: string;
    timeOfDay?: string;
    elapsedSincePrevious?: string;
    title: string;
    description: string;
  } | null;
  characterStateUpdates?: Array<{
    name: string;
    currentState: string;
  }>;
  subplotUpdates?: Array<{
    dimension: LifeDimension;
    title: string;
    involvedCharacters: string[];
    status: 'ativa' | 'em_espera' | 'concluida';
    summary: string;
  }>;
}

function buildChapterPovHistory(chapters: Chapter[]): string {
  if (chapters.length === 0) return '- Nenhum capítulo escrito ainda (Capítulo 1 inicia obrigatoriamente pela Protagonista — ela — em 1ª pessoa).';
  const ordered = [...chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);
  return ordered
    .slice(-8)
    .map((ch, idx) => {
      const globalIdx = ordered.length - Math.min(ordered.length, 8) + idx;
      const role = inferChapterPovRole(ch, globalIdx);
      const roleLabel =
        role === 'protagonista_ela'
          ? 'Obrigatório: Protagonista (Ela)'
          : role === 'protagonista_ele'
            ? 'Obrigatório: Protagonista (Ele)'
            : 'Capítulo Extra';
      const personLabel = ch.activeVersion.povPerson
        ? formatPovPersonLabel(ch.activeVersion.povPerson)
        : role === 'protagonista_ela'
          ? '1ª pessoa'
          : 'POV configurado';
      const charLabel = ch.activeVersion.povCharacterName ? ` — ${ch.activeVersion.povCharacterName}` : '';
      const revisitTag = ch.activeVersion.revisitsPreviousScene ? ' [mesmo acontecimento em outro olhar]' : '';
      return `- Cap. ${ch.chapterNumber} (${roleLabel}${charLabel} · ${personLabel}${revisitTag}): "${ch.activeVersion.title}"`;
    })
    .join('\n');
}

function parseJsonResponse<T>(raw: string): T {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const slice = cleaned.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(slice) as T;
      } catch {
        // Fallback: se o JSON veio levemente quebrado mas contém "content" de capítulo, extrai com segurança
        const titleMatch = slice.match(/"title"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/);
        const contentMatch = slice.match(/"content"\s*:\s*"([\s\S]*?)"\s*(?:,\s*"[a-zA-Z_]+"\s*:|\})/);
        if (contentMatch?.[1]) {
          const decodedContent = contentMatch[1]
            .replace(/\\n/g, '\n')
            .replace(/\\"/g, '"')
            .replace(/\\\\/g, '\\');
          const decodedTitle = titleMatch?.[1]
            ? titleMatch[1].replace(/\\"/g, '"')
            : 'Novo Capítulo';
          return { title: decodedTitle, content: decodedContent } as T;
        }
      }
    }
    throw new Error('A resposta da IA veio incompleta. Toque em tentar novamente.');
  }
}

export async function generateNextChapter(
  db: FictionDatabase,
  userId: string,
  storyId: string,
  input: {
    userDirection?: string;
    directionKind?: DirectionKind;
    selectedChoiceText?: string;
    timeSkipInstruction?: string;
    timeSkipConfirmed?: boolean;
    extraPovCharacterName?: string;
    extraPovRoleDescription?: string;
    extraPovPerson?: ChapterPovPerson;
    revisitPreviousScene?: boolean;
    providerOverride?: Story['modality'] extends never ? never : undefined;
  }
): Promise<{
  chapter: Chapter;
  tokensUsed: number;
  provider: string;
  model: string;
  memoryAddedCount: number;
}> {
  const detail = db.getStoryDetail(userId, storyId);
  if (!detail) throw new Error('História não encontrada.');

  const literaryProfile = db.getLiteraryProfile(userId);
  const contentLimits = db.getContentLimits(userId);

  if (input.userDirection) {
    const dirCheck = auditContentSafety(input.userDirection, contentLimits);
    if (!dirCheck.safe) {
      throw new Error(dirCheck.violations.join(' '));
    }
  }

  const nextChapterNumber = detail.chapters.length + 1;
  const recentChapters = detail.chapters.slice(-2);

  // Calcula deterministicamente o POV obrigatório (ou capítulo extra complementar sem quebrar a sequência)
  const povPlan = computeNextPovPlan(detail, detail.chapters, detail.characters, {
    extraPovCharacterName: input.extraPovCharacterName,
    extraPovPerson: input.extraPovPerson,
  });
  const chapterPovHistory = buildChapterPovHistory(detail.chapters);

  const systemPrompt = buildNarrativeSystemPrompt({
    literaryProfile,
    contentLimits,
    story: detail,
    characters: detail.characters,
    memories: detail.memories,
    timeline: detail.timeline,
    projects: detail.projects,
    subplots: detail.subplots,
    povPlan,
    chapterPovHistory,
  });

  const directionGuidance = input.userDirection
    ? input.directionKind === 'correcao'
      ? `TIPO DE COMANDO: CORREÇÃO — Ajuste o rumo respeitando esta observação sem reiniciar a história: "${input.userDirection}"`
      : input.directionKind === 'acontecimento'
        ? `TIPO DE COMANDO: ACONTECIMENTO SOLICITADO — Construa organicamente, com preparação e desenvolvimento emocional, o seguinte acontecimento: "${input.userDirection}"`
        : `TIPO DE COMANDO: DIREÇÃO NARRATIVA — Incorpore esta orientação preservando integralmente a personalidade dos personagens (sem exageros nem rupturas artificiais): "${input.userDirection}"`
    : 'TIPO DE COMANDO: CONTINUAÇÃO LIVRE — Conduza o próximo capítulo naturalmente mantendo a tensão emocional, o mundo vivo e a coerência com tudo que já aconteceu.';

  const povDirective =
    povPlan.effectiveRole === 'protagonista_ela'
      ? `POV OBRIGATÓRIO DESTE CAPÍTULO: PROTAGONISTA (ELA) — ${povPlan.characterName}.
- NARRAÇÃO EM PRIMEIRA PESSOA ("eu") OBRIGATÓRIA! Mostre os pensamentos, sensações, percepções, emoções e reações íntimas dela.`
      : povPlan.effectiveRole === 'protagonista_ele'
        ? `POV OBRIGATÓRIO DESTE CAPÍTULO: PROTAGONISTA (ELE) — ${povPlan.characterName}.
- NARRAÇÃO EM ${
            povPlan.effectivePerson === 'primeira_pessoa'
              ? 'PRIMEIRA PESSOA ("eu", pela voz íntima dele)'
              : 'TERCEIRA PESSOA LIMITADA ("ele", estritamente colada à mente e percepções dele)'
          } conforme a configuração de POV da história.`
        : `CAPÍTULO EXTRA (COMPLEMENTAR — NÃO SUBSTITUI OS OBRIGATÓRIOS): POV de ${povPlan.characterName}${
            input.extraPovRoleDescription ? ` (${input.extraPovRoleDescription})` : ''
          }.
- NARRAÇÃO EM ${
            povPlan.effectivePerson === 'primeira_pessoa'
              ? 'PRIMEIRA PESSOA ("eu")'
              : 'TERCEIRA PESSOA LIMITADA'
          } exclusivamente pela perspectiva de ${povPlan.characterName}.`;

  const mirroredSceneGuidance =
    recentChapters.length > 0
      ? input.revisitPreviousScene
        ? `SOLICITAÇÃO DE CENA ESPELHADA: A usuária pediu explicitamente para REVISITAR o acontecimento marcante do capítulo anterior pelo olhar de ${povPlan.characterName}. NÃO copie o texto anterior — revele o que ${povPlan.characterName} viu, sentiu, pensou, temeu e interpretou naquele momento com detalhes inéditos e coerência temporal absoluta, e marque "revisitsPreviousScene": true.`
        : `LIBERDADE PARA REVISITAR ACONTECIMENTO: Se o capítulo anterior teve um acontecimento emocionalmente marcante (queda, discussão, reencontro, descoberta, momento de vulnerabilidade) que fique muito mais rico visto agora pelo olhar de ${povPlan.characterName}, você pode mostrar a mesma cena (ou parte dela) sob esta nova perspectiva revelando emoções e detalhes inéditos (marque "revisitsPreviousScene": true). Se não houver motivo forte, avance a narrativa normalmente (marque "revisitsPreviousScene": false). Nunca repita cenas apenas para preencher espaço.`
      : '';

  const userBriefingMemories = detail.memories
    .filter((m) => m.category === 'decisao_usuaria' || m.title.includes('Pedido Original'))
    .map((m) => `- ${m.title}: ${m.content}`)
    .join('\n');

  const exactCharactersList =
    detail.characters.length > 0
      ? detail.characters
          .map(
            (c) =>
              `- ${c.name} (${c.role}, ${c.origin}${c.profession ? `, ${c.profession}` : ''}${
                c.personality ? ` — ${c.personality}` : ''
              })`
          )
          .join('\n')
      : '- Use exatamente os nomes mencionados na premissa da usuária.';

  const userPrompt = `Escreva o CAPÍTULO ${nextChapterNumber} de "${detail.title}".

=== PONTO DE VISTA DESTE CAPÍTULO (REGRA OBRIGATÓRIA) ===
${povDirective}
${mirroredSceneGuidance}

=== FIDELIDADE OBRIGATÓRIA AO PEDIDO DA USUÁRIA ===
NUNCA invente uma história diferente, NUNCA troque os nomes dos personagens e NUNCA mude o universo pedido pela usuária.
- Universo: ${detail.universeName || 'Conforme descrito na premissa'}${detail.universeEra ? ` (${detail.universeEra})` : ''}
- Premissa exata da usuária: ${detail.premise || 'Seguir rigorosamente as instruções da usuária abaixo.'}
- Personagens obrigatórios:
${exactCharactersList}
${userBriefingMemories ? `- Detalhes exatos pedidos pela usuária:\n${userBriefingMemories}` : ''}

${
  recentChapters.length > 0
    ? `ÚLTIMO(S) CAPÍTULO(S) ATIVO(S) PARA CONTINUIDADE IMEDIATA:\n${recentChapters
        .map(
          (c) =>
            `--- Capítulo ${c.chapterNumber} [POV: ${c.activeVersion.povCharacterName || c.activeVersion.povRole || 'protagonista'}]: ${c.activeVersion.title} ---\n${c.activeVersion.content.slice(-2400)}`
        )
        .join('\n\n')}`
    : 'Este é o primeiro capítulo da história. Estabeleça atmosfera, voz narrativa em 1ª pessoa da protagonista (ela), mundo vivo e a dinâmica inicial sem pressa, seguindo 100% a premissa e os personagens acima.'
}

${input.selectedChoiceText ? `ESCOLHA DA USUÁRIA NO FINAL DO CAPÍTULO ANTERIOR: "${input.selectedChoiceText}"` : ''}
${directionGuidance}
${
  input.timeSkipInstruction
    ? `SALTO TEMPORAL CONFIRMADO PELA USUÁRIA: "${input.timeSkipInstruction}". Respeite estritamente as etapas dos projetos registrados e atualize datas e progressos com realismo.`
    : ''
}

REQUISITOS DE SAÍDA (RETORNE APENAS UM JSON VÁLIDO):
{
  "title": "Título literário do capítulo (sem repetir 'Capítulo X')",
  "povCharacterName": "Nome exato do personagem que narra este capítulo (ex.: ${povPlan.characterName})",
  "revisitsPreviousScene": false,
  "content": "Texto literário completo e longo do capítulo, em português do Brasil, separado por parágrafos com \\n\\n. Sem comentários de IA, sem perguntas no meio do texto, sem alternativas no texto.",
  "timelineLabel": "Data ou marco temporal atual ao final deste capítulo",
  "elapsedSincePrevious": "Tempo decorrido desde o capítulo anterior (ex: 'mesmo dia, à noite', 'mesmo momento em outra perspectiva', '3 dias depois')",
  "relationshipTimelineUpdate": "Estado atualizado do relacionamento principal",
  "choicePrompt": {
    "question": "Pergunta pontual apenas se houver um momento natural de decisão (ou null se o capítulo fluir melhor sem interrupção)",
    "options": [
      { "key": "A", "label": "Opção A coerente com o personagem", "tone": "suave" },
      { "key": "B", "label": "Opção B coerente", "tone": "reservado" },
      { "key": "C", "label": "Opção C coerente", "tone": "ousado" }
    ]
  },
  "extraPovSuggestion": null,
  "illustrationSuggestion": ${
    detail.illustrationsEnabled
      ? `{
    "type": "cena_romantica | primeiro_beijo | reencontro | descoberta | momento_dramatico | cena_importante (use null se este capítulo não tiver uma cena visual marcante — não interrompa todo capítulo)",
    "title": "Título curto da ilustração sugerida",
    "sceneSummary": "Descrição visual rica da cena no estilo 2D semi-realista editorial",
    "characterNames": ["Nome dos personagens presentes na cena"]
  }`
      : 'null'
  },
  "memoryUpdates": [
    {
      "layer": "criacao_original",
      "category": "acontecimento | segredo | revelacao | conflito | relacionamento | decisao_usuaria | estado_atual",
      "title": "Resumo curto do fato estabelecido",
      "content": "Detalhe factual para a memória contínua desta história",
      "importance": "alta | media | baixa"
    }
  ],
  "timelineEvent": {
    "storyDateLabel": "Data/marco na história",
    "timeOfDay": "manhã / tarde / noite",
    "elapsedSincePrevious": "intervalo",
    "title": "Marco do capítulo",
    "description": "O que aconteceu cronologicamente"
  },
  "characterStateUpdates": [
    { "name": "Nome do personagem", "currentState": "Estado emocional/situacional ao final do capítulo" }
  ],
  "subplotUpdates": [
    {
      "dimension": "vida_amorosa | amizades | familia | profissao | estudos | hobbies | objetivos | problemas_pessoais | rotina",
      "title": "Nome da linha narrativa",
      "involvedCharacters": ["Nomes"],
      "status": "ativa",
      "summary": "Situação atual desta dimensão da vida"
    }
  ]
}
Obs. sobre "extraPovSuggestion": retorne null na maioria dos capítulos; somente se houver um gancho muito forte para um capítulo extra de amigo/familiar/antagonista/secundário, retorne { "characterName": "Nome", "roleDescription": "Amigo / Antagonista / Familiar", "reason": "Por que esse olhar enriqueceria a trama agora", "suggestedScene": "Cena sugerida" }.`;

  const job = db.createGenerationJob(
    userId,
    storyId,
    `generate_chapter_${nextChapterNumber}`,
    input.userDirection || input.selectedChoiceText || `Capítulo ${nextChapterNumber} (${povPlan.characterName})`
  );

  try {
    const aiResp = await invokeAIProvider(
      db,
      userId,
      {
        systemPrompt,
        userPrompt,
        temperature: 0.88,
        maxTokens: 5500,
        expectJson: true,
      },
      { storyId, operation: 'generate_chapter' }
    );

    const parsed = parseJsonResponse<GeneratedChapterPayload>(aiResp.text);
    if (!parsed.content || parsed.content.trim().length < 50) {
      throw new Error('O capítulo gerado veio incompleto. Tente novamente.');
    }

    const safety = auditContentSafety(parsed.content, contentLimits);
    if (!safety.safe) {
      db.updateGenerationJob(userId, job.id, {
        status: 'failed',
        errorMessage: safety.violations.join(' '),
      });
      throw new Error(
        `O conteúdo gerado foi bloqueado pelos Limites de Conteúdo: ${safety.violations.join(' ')}`
      );
    }

    const choicePrompt: InteractiveChoicePrompt | null =
      parsed.choicePrompt &&
      parsed.choicePrompt.question &&
      Array.isArray(parsed.choicePrompt.options) &&
      parsed.choicePrompt.options.length >= 2
        ? {
            question: parsed.choicePrompt.question,
            options: parsed.choicePrompt.options.slice(0, 3),
            allowFreeWrite: true,
          }
        : null;

    const illustrationSuggestion: IllustrationSuggestion | null =
      detail.illustrationsEnabled &&
      parsed.illustrationSuggestion &&
      parsed.illustrationSuggestion.title &&
      parsed.illustrationSuggestion.sceneSummary
        ? {
            id: crypto.randomUUID(),
            type: parsed.illustrationSuggestion.type || 'cena_importante',
            title: parsed.illustrationSuggestion.title,
            sceneSummary: parsed.illustrationSuggestion.sceneSummary,
            characterNames: parsed.illustrationSuggestion.characterNames || [],
            status: 'pending',
          }
        : null;

    const extraPovSuggestion: ExtraPovSuggestion | null =
      parsed.extraPovSuggestion &&
      parsed.extraPovSuggestion.characterName &&
      parsed.extraPovSuggestion.reason
        ? {
            id: crypto.randomUUID(),
            characterName: parsed.extraPovSuggestion.characterName.trim(),
            roleDescription: parsed.extraPovSuggestion.roleDescription?.trim() || 'Personagem secundário',
            reason: parsed.extraPovSuggestion.reason.trim(),
            suggestedScene: parsed.extraPovSuggestion.suggestedScene?.trim() || '',
            status: 'pending',
          }
        : null;

    const resolvedPovName =
      povPlan.isExtraChapter
        ? povPlan.characterName
        : parsed.povCharacterName?.trim() || povPlan.characterName;

    const chapter = db.createChapter(userId, storyId, {
      title: parsed.title || `Capítulo ${nextChapterNumber}`,
      content: parsed.content.trim(),
      status: 'rascunho',
      directionKind: input.directionKind,
      choicePrompt,
      illustrationSuggestion,
      timelineLabel: parsed.timelineLabel || detail.currentStoryDate,
      povRole: povPlan.effectiveRole,
      povCharacterName: resolvedPovName,
      povPerson: povPlan.effectivePerson,
      isExtraPov: povPlan.isExtraChapter,
      revisitsPreviousScene: Boolean(input.revisitPreviousScene || parsed.revisitsPreviousScene),
      extraPovSuggestion,
    });

    const memoryAddedCount = applyStructuredMemoryUpdates(
      db,
      userId,
      storyId,
      detail,
      chapter.activeVersionId,
      chapter.chapterNumber,
      parsed
    );

    db.updateGenerationJob(userId, job.id, { status: 'completed' });

    return {
      chapter,
      tokensUsed: aiResp.totalTokens,
      provider: aiResp.provider,
      model: aiResp.model,
      memoryAddedCount,
    };
  } catch (err) {
    db.updateGenerationJob(userId, job.id, {
      status: 'interrupted',
      errorMessage: err instanceof Error ? err.message : 'Erro desconhecido na geração.',
    });
    throw err;
  }
}

export async function rewriteExistingChapter(
  db: FictionDatabase,
  userId: string,
  storyId: string,
  chapterId: string,
  input: {
    instruction: string;
    directionKind?: DirectionKind;
  }
): Promise<{
  chapter: Chapter;
  tokensUsed: number;
  provider: string;
  model: string;
}> {
  const detail = db.getStoryDetail(userId, storyId);
  if (!detail) throw new Error('História não encontrada.');
  const targetIdx = detail.chapters.findIndex((c) => c.id === chapterId);
  const targetChapter = detail.chapters[targetIdx];
  if (!targetChapter) throw new Error('Capítulo não encontrado.');

  const literaryProfile = db.getLiteraryProfile(userId);
  const contentLimits = db.getContentLimits(userId);
  const safetyInput = auditContentSafety(input.instruction, contentLimits);
  if (!safetyInput.safe) {
    throw new Error(safetyInput.violations.join(' '));
  }

  // Preserva integralmente o POV deste capítulo durante a reescrita
  const targetPovRole: ChapterPovRole = inferChapterPovRole(targetChapter, targetIdx);
  const targetPovPerson: ChapterPovPerson =
    targetPovRole === 'protagonista_ela'
      ? 'primeira_pessoa'
      : targetChapter.activeVersion.povPerson ||
        resolveEffectivePovPerson(targetPovRole, detail.pov);
  const targetPovCharacterName =
    targetChapter.activeVersion.povCharacterName ||
    (targetPovRole === 'protagonista_ela'
      ? 'Protagonista (Ela)'
      : targetPovRole === 'protagonista_ele'
        ? 'Protagonista (Ele)'
        : 'Personagem Extra');

  // Excluir fatos exclusivos da versão que será reescrita ao montar o contexto
  const cleanMemories = detail.memories.filter(
    (m) => m.sourceChapterVersionId !== targetChapter.activeVersionId
  );
  const cleanTimeline = detail.timeline.filter(
    (t) => t.sourceChapterVersionId !== targetChapter.activeVersionId
  );

  const systemPrompt = buildNarrativeSystemPrompt({
    literaryProfile,
    contentLimits,
    story: detail,
    characters: detail.characters,
    memories: cleanMemories,
    timeline: cleanTimeline,
    projects: detail.projects,
    subplots: detail.subplots,
    chapterPovHistory: buildChapterPovHistory(detail.chapters),
  });

  const previousChapter = detail.chapters.find(
    (c) => c.chapterNumber === targetChapter.chapterNumber - 1
  );

  const userPrompt = `REESCREVA o Capítulo ${targetChapter.chapterNumber} ("${targetChapter.activeVersion.title}") de "${detail.title}".

PONTO DE VISTA OBRIGATÓRIO A PRESERVAR:
- Personagem narrador: ${targetPovCharacterName} (${targetPovRole})
- Pessoa gramatical: ${targetPovPerson === 'primeira_pessoa' ? 'PRIMEIRA PESSOA ("eu")' : 'TERCEIRA PESSOA LIMITADA'}
${targetPovRole === 'protagonista_ela' ? '- REGRA INQUEBRÁVEL: O capítulo da protagonista (ela) DEVE permanecer em 1ª pessoa.' : ''}

INSTRUÇÃO DA USUÁRIA (${input.directionKind || 'correcao'}):
"${input.instruction}"

${
  previousChapter
    ? `CAPÍTULO ANTERIOR PARA CONTINUIDADE:\n${previousChapter.activeVersion.content.slice(-1800)}`
    : ''
}

VERSÃO ANTERIOR DESTE CAPÍTULO (que está sendo substituída):
${targetChapter.activeVersion.content}

IMPORTANTE:
- Preserve tudo o que funcionou e aplique fielmente a alteração pedida.
- Não mantenha acontecimentos da versão anterior que contradigam a nova versão.
- Retorne APENAS JSON válido no mesmo formato estruturado:
{
  "title": "Título atualizado do capítulo",
  "povCharacterName": "${targetPovCharacterName}",
  "revisitsPreviousScene": ${Boolean(targetChapter.activeVersion.revisitsPreviousScene)},
  "content": "Texto literário completo da nova versão do capítulo",
  "timelineLabel": "Data/marco atualizado",
  "choicePrompt": null,
  "illustrationSuggestion": null,
  "memoryUpdates": [],
  "timelineEvent": null,
  "characterStateUpdates": [],
  "subplotUpdates": []
}`;

  const job = db.createGenerationJob(
    userId,
    storyId,
    `rewrite_chapter_${targetChapter.chapterNumber}`,
    input.instruction,
    chapterId
  );

  try {
    const aiResp = await invokeAIProvider(
      db,
      userId,
      {
        systemPrompt,
        userPrompt,
        temperature: 0.82,
        maxTokens: 5500,
        expectJson: true,
      },
      { storyId, operation: 'rewrite_chapter' }
    );

    const parsed = parseJsonResponse<GeneratedChapterPayload>(aiResp.text);
    const safetyOut = auditContentSafety(parsed.content || '', contentLimits);
    if (!safetyOut.safe) {
      throw new Error(safetyOut.violations.join(' '));
    }

    // Cria nova versão, torna ativa, preserva anterior e invalida memórias da versão substituída
    const updatedChapter = db.addChapterVersion(userId, storyId, chapterId, {
      title: parsed.title || targetChapter.activeVersion.title,
      content: parsed.content.trim(),
      status: 'em_revisao',
      rewriteInstruction: input.instruction,
      directionKind: input.directionKind || 'correcao',
      choicePrompt: parsed.choicePrompt
        ? { ...parsed.choicePrompt, allowFreeWrite: true }
        : targetChapter.activeVersion.choicePrompt,
      illustrationSuggestion: targetChapter.activeVersion.illustrationSuggestion,
      timelineLabel: parsed.timelineLabel || targetChapter.activeVersion.timelineLabel,
      povRole: targetPovRole,
      povCharacterName: parsed.povCharacterName?.trim() || targetPovCharacterName,
      povPerson: targetPovPerson,
      isExtraPov: targetPovRole === 'extra',
      revisitsPreviousScene:
        parsed.revisitsPreviousScene !== undefined
          ? Boolean(parsed.revisitsPreviousScene)
          : Boolean(targetChapter.activeVersion.revisitsPreviousScene),
    });

    applyStructuredMemoryUpdates(
      db,
      userId,
      storyId,
      detail,
      updatedChapter.activeVersionId,
      updatedChapter.chapterNumber,
      parsed
    );

    db.updateGenerationJob(userId, job.id, { status: 'completed' });

    return {
      chapter: updatedChapter,
      tokensUsed: aiResp.totalTokens,
      provider: aiResp.provider,
      model: aiResp.model,
    };
  } catch (err) {
    db.updateGenerationJob(userId, job.id, {
      status: 'interrupted',
      errorMessage: err instanceof Error ? err.message : 'Erro desconhecido na reescrita.',
    });
    throw err;
  }
}

export async function conversationalStoryAssistant(
  db: FictionDatabase,
  userId: string,
  input: {
    modality: Story['modality'];
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    selectedPublicFigures?: Array<{ name: string; publicContext: string; profession: string }>;
  }
): Promise<{
  reply: string;
  extractedDraft: {
    title?: string;
    universeName?: string;
    universeEra?: string;
    genre?: string;
    romanceSubgenre?: string;
    premise?: string;
    suggestedCharacters?: Array<{
      name: string;
      role: Character['role'];
      origin: Character['origin'];
      profession?: string;
      personality?: string;
      fictionalAdaptations?: string;
    }>;
    readyToCreate: boolean;
  };
  provider: string;
  model: string;
}> {
  const literaryProfile = db.getLiteraryProfile(userId);
  const contentLimits = db.getContentLimits(userId);

  const lastMsg = input.messages[input.messages.length - 1]?.content || '';
  const safety = auditContentSafety(lastMsg, contentLimits);
  if (!safety.safe) {
    throw new Error(safety.violations.join(' '));
  }

  const systemPrompt = `Você é a editora criativa do Fiction Studio ajudando a usuária a iniciar uma nova história de forma conversacional, acolhedora e objetiva.
REGRAS DE FIDELIDADE ABSOLUTA:
- NUNCA invente uma história diferente da que a usuária pediu, NUNCA troque nomes de personagens (ex.: se ela escreveu "Arya" ou "Alya", mantenha exatamente a grafia dela) e NUNCA assuma um universo famoso (como Game of Thrones, Harry Potter ou animes) sem a usuária confirmar — se ela mencionou apenas um nome, pergunte gentilmente se é personagem original ou de qual obra/universo.
- Identifique tudo que a usuária já disse e pergunte SOMENTE o essencial (1 a 3 perguntas curtas e naturais). Nunca obrigue um formulário extenso.
- Modalidade escolhida: ${input.modality}.
- Preferências literárias já conhecidas da usuária: ${literaryProfile.romancePreferences.slice(0, 6).join(', ')}.
- Respeite sempre os limites de conteúdo (zero abuso sexual).
- Em "extractedDraft.premise", preserve FIELMENTE todos os fatos, nomes, relações e ideias que a usuária escreveu até agora — sem substituir nem inventar um enredo paralelo.
- Em "extractedDraft.suggestedCharacters", inclua APENAS personagens realmente mencionados pela usuária ou explicitamente aprovados por ela na conversa.
- Se a usuária ainda não definiu título ou universo, deixe string vazia "" em vez de inventar um universo errado.

Retorne APENAS JSON válido:
{
  "reply": "Sua resposta conversacional curta, elegante e acolhedora em português do Brasil",
  "extractedDraft": {
    "title": "Sugestão fiel de título ou string vazia se ainda cedo",
    "universeName": "Nome exato do universo confirmado pela usuária (ou 'Universo Original' se modalidade original, ou '' se ainda indefinido)",
    "universeEra": "Época/período se mencionado",
    "genre": "Romance / Fantasia / Drama / etc.",
    "romanceSubgenre": "Slow burn / Friends to lovers / etc.",
    "premise": "Resumo fiel contendo TODOS os detalhes que a usuária informou até o momento",
    "suggestedCharacters": [
      {
        "name": "Nome exato citado pela usuária",
        "role": "protagonista | par_romantico | amigo | familia | colega | secundario",
        "origin": "canone | pessoa_real | original",
        "profession": "Profissão se citada",
        "personality": "Traços citados pela usuária",
        "fictionalAdaptations": "Adaptações ficcionais se aplicável"
      }
    ],
    "readyToCreate": true
  }
}`;

  const conversationText = input.messages
    .map((m) => `${m.role === 'user' ? 'USUÁRIA' : 'EDITORA'}: ${m.content}`)
    .join('\n\n');

  const figuresNote =
    input.selectedPublicFigures && input.selectedPublicFigures.length > 0
      ? `\n\nPESSOAS PÚBLICAS CONFIRMADAS PELA USUÁRIA:\n${input.selectedPublicFigures
          .map((f) => `- ${f.name} (${f.profession}): ${f.publicContext}`)
          .join('\n')}`
      : '';

  const aiResp = await invokeAIProvider(
    db,
    userId,
    {
      systemPrompt,
      userPrompt: `Conversa de criação:\n${conversationText}${figuresNote}`,
      temperature: 0.8,
      maxTokens: 2048,
      expectJson: true,
    },
    { operation: 'conversational_setup' }
  );

  const parsed = parseJsonResponse<{
    reply: string;
    extractedDraft: {
      title?: string;
      universeName?: string;
      universeEra?: string;
      genre?: string;
      romanceSubgenre?: string;
      premise?: string;
      suggestedCharacters?: Array<{
        name: string;
        role: Character['role'];
        origin: Character['origin'];
        profession?: string;
        personality?: string;
        fictionalAdaptations?: string;
      }>;
      readyToCreate: boolean;
    };
  }>(aiResp.text);

  return {
    reply: parsed.reply,
    extractedDraft: parsed.extractedDraft || { readyToCreate: true },
    provider: aiResp.provider,
    model: aiResp.model,
  };
}

function applyStructuredMemoryUpdates(
  db: FictionDatabase,
  userId: string,
  storyId: string,
  detail: StoryDetail,
  versionId: string,
  chapterNumber: number,
  parsed: GeneratedChapterPayload
): number {
  let count = 0;

  if (Array.isArray(parsed.memoryUpdates)) {
    for (const mem of parsed.memoryUpdates) {
      if (!mem?.title || !mem?.content) continue;
      db.addMemory(userId, storyId, {
        layer: mem.layer || 'criacao_original',
        category: mem.category || 'acontecimento',
        title: mem.title,
        content: mem.content,
        importance: mem.importance || 'media',
        sourceChapterVersionId: versionId,
      });
      count++;
    }
  }

  if (parsed.timelineEvent?.title && parsed.timelineEvent?.storyDateLabel) {
    db.addTimelineEvent(userId, storyId, {
      storyDateLabel: parsed.timelineEvent.storyDateLabel,
      timeOfDay: parsed.timelineEvent.timeOfDay || '',
      elapsedSincePrevious: parsed.timelineEvent.elapsedSincePrevious || '',
      title: parsed.timelineEvent.title,
      description: parsed.timelineEvent.description || '',
      sourceChapterVersionId: versionId,
    });
  } else if (parsed.timelineLabel) {
    db.updateStory(userId, storyId, { currentStoryDate: parsed.timelineLabel });
  }

  if (parsed.relationshipTimelineUpdate) {
    db.updateStory(userId, storyId, { relationshipTimeline: parsed.relationshipTimelineUpdate });
  }

  if (Array.isArray(parsed.characterStateUpdates)) {
    for (const upd of parsed.characterStateUpdates) {
      const char = detail.characters.find(
        (c) => c.name.toLowerCase() === String(upd.name || '').toLowerCase()
      );
      if (char && upd.currentState) {
        db.updateCharacter(userId, storyId, char.id, { currentState: upd.currentState });
      }
    }
  }

  if (Array.isArray(parsed.subplotUpdates)) {
    for (const sub of parsed.subplotUpdates) {
      if (!sub?.title) continue;
      const existing = detail.subplots.find(
        (s) => s.title.toLowerCase() === sub.title.toLowerCase()
      );
      db.upsertSubplot(userId, storyId, {
        id: existing?.id,
        dimension: sub.dimension || 'rotina',
        title: sub.title,
        involvedCharacters: sub.involvedCharacters || [],
        status: sub.status || 'ativa',
        summary: sub.summary || '',
        lastMentionedChapter: chapterNumber,
      });
    }
  }

  return count;
}
