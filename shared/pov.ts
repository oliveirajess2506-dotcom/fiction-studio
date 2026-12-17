import type {
  Chapter,
  ChapterPovChoice,
  ChapterPovPerson,
  ChapterPovRole,
  Character,
  NextPovPlan,
  PointOfView,
  Story,
} from './types.js';

export function resolveMalePovPerson(storyPov: PointOfView): ChapterPovPerson {
  return storyPov === 'primeira_pessoa' ? 'primeira_pessoa' : 'terceira_pessoa_limitada';
}

export function resolveEffectivePovPerson(
  role: ChapterPovRole,
  storyPov: PointOfView,
  extraPersonOverride?: ChapterPovPerson
): ChapterPovPerson {
  // A protagonista (ela) narra em 1ª pessoa; o protagonista (ele) segue a configuração da história.
  if (role === 'protagonista_ela') {
    return 'primeira_pessoa';
  }
  if (role === 'protagonista_ele') {
    return resolveMalePovPerson(storyPov);
  }
  return extraPersonOverride || resolveMalePovPerson(storyPov);
}

/**
 * Lê o papel de POV salvo em um capítulo SEM modificar retroativamente capítulos antigos
 * que foram escritos antes da existência dos metadados de POV.
 */
export function getStoredChapterPovRole(chapter: Chapter): ChapterPovRole | null {
  const v = chapter.activeVersion;
  if (v.povRole) return v.povRole;
  if (v.isExtraPov) return 'extra';
  return null;
}

export function formatPovPersonLabel(person: ChapterPovPerson): string {
  return person === 'primeira_pessoa' ? '1ª pessoa' : '3ª pessoa';
}

export function formatPovRoleShort(role: ChapterPovRole): string {
  if (role === 'protagonista_ela') return 'Ela';
  if (role === 'protagonista_ele') return 'Ele';
  return 'Extra';
}

/**
 * Calcula o plano flexível de POV para o próximo capítulo:
 * - NÃO impõe sequência rígida (1 dela, 1 dele, 1 dela...) — permite vários capítulos seguidos
 *   do mesmo protagonista conforme a história pedir.
 * - Acompanha se ambos os protagonistas já tiveram capítulos próprios para garantir que os dois
 *   sejam desenvolvidos ao longo da história.
 * - Permite que a usuária escolha manualmente (Ela, Ele ou Extra) OU deixe a IA decidir ('auto').
 */
export function computeNextPovPlan(
  story: Pick<Story, 'pov'>,
  chapters: Chapter[],
  characters: Character[],
  options?: {
    preferredPovRole?: ChapterPovChoice;
    extraPovCharacterName?: string;
    extraPovPerson?: ChapterPovPerson;
  }
): NextPovPlan {
  const ordered = [...chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);

  let femaleProtagonistName = '';
  let maleProtagonistName = '';
  let femaleChapterCount = 0;
  let maleChapterCount = 0;
  let extraChapterCount = 0;
  let lastChapterPovLabel: string | null = null;

  ordered.forEach((ch, idx) => {
    const v = ch.activeVersion;
    const role = getStoredChapterPovRole(ch);
    const name = v.povCharacterName?.trim();

    if (role === 'protagonista_ela') {
      femaleChapterCount++;
      if (name && !femaleProtagonistName) femaleProtagonistName = name;
    } else if (role === 'protagonista_ele') {
      maleChapterCount++;
      if (name && !maleProtagonistName) maleProtagonistName = name;
    } else if (role === 'extra') {
      extraChapterCount++;
    }

    if (idx === ordered.length - 1 && role) {
      lastChapterPovLabel =
        role === 'protagonista_ela'
          ? `Protagonista (Ela${name ? ` — ${name}` : ''})`
          : role === 'protagonista_ele'
            ? `Protagonista (Ele${name ? ` — ${name}` : ''})`
            : `Capítulo Extra (${name || 'Personagem Secundário'})`;
    }
  });

  const protagonists = characters.filter((c) => c.role === 'protagonista');
  const romanticPartners = characters.filter((c) => c.role === 'par_romantico');

  if (!femaleProtagonistName) {
    femaleProtagonistName = protagonists[0]?.name?.trim() || 'Protagonista (Ela)';
  }
  if (!maleProtagonistName) {
    maleProtagonistName =
      romanticPartners[0]?.name?.trim() ||
      protagonists[1]?.name?.trim() ||
      'Protagonista (Ele)';
  }

  // Verifica se algum protagonista ainda não teve nenhum capítulo narrado
  let missingProtagonistRole: 'protagonista_ela' | 'protagonista_ele' | null = null;
  if (femaleChapterCount === 0 && maleChapterCount > 0) {
    missingProtagonistRole = 'protagonista_ela';
  } else if (maleChapterCount === 0 && femaleChapterCount > 0) {
    missingProtagonistRole = 'protagonista_ele';
  } else if (femaleChapterCount === 0 && maleChapterCount === 0 && ordered.length === 0) {
    missingProtagonistRole = 'protagonista_ela';
  }

  // Recomendação suave (não obrigatória): se um dos dois ainda não narrou, sugere ele; senão livre
  const recommendedRole: 'protagonista_ela' | 'protagonista_ele' =
    missingProtagonistRole || 'protagonista_ela';

  const extraName = options?.extraPovCharacterName?.trim();
  const requestedMode: ChapterPovChoice = extraName
    ? 'extra'
    : options?.preferredPovRole || 'auto';

  const isExtraChapter = requestedMode === 'extra';
  const effectiveRole: ChapterPovChoice = requestedMode;

  const effectivePerson: ChapterPovPerson =
    effectiveRole === 'auto'
      ? resolveEffectivePovPerson(recommendedRole, story.pov)
      : resolveEffectivePovPerson(effectiveRole, story.pov, options?.extraPovPerson);

  const characterName =
    effectiveRole === 'extra'
      ? extraName || 'Personagem Secundário'
      : effectiveRole === 'protagonista_ela'
        ? femaleProtagonistName
        : effectiveRole === 'protagonista_ele'
          ? maleProtagonistName
          : 'IA escolhe o melhor POV';

  return {
    selectionMode: requestedMode,
    effectiveRole,
    effectivePerson,
    characterName,
    femaleProtagonistName,
    maleProtagonistName,
    femaleChapterCount,
    maleChapterCount,
    extraChapterCount,
    missingProtagonistRole,
    recommendedRole,
    lastChapterPovLabel,
    isExtraChapter,
  };
}
