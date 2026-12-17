import type {
  Chapter,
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
  // Regra inquebrável: a protagonista (ela) narra SEMPRE em primeira pessoa.
  if (role === 'protagonista_ela') {
    return 'primeira_pessoa';
  }
  if (role === 'protagonista_ele') {
    return resolveMalePovPerson(storyPov);
  }
  return extraPersonOverride || resolveMalePovPerson(storyPov);
}

/**
 * Infere o papel de POV de um capítulo existente (incluindo capítulos antigos salvos
 * antes desta atualização, mantendo compatibilidade retroativa perfeita).
 */
export function inferChapterPovRole(chapter: Chapter, indexInOrderedList: number): ChapterPovRole {
  const v = chapter.activeVersion;
  if (v.povRole) return v.povRole;
  if (v.isExtraPov) return 'extra';
  return indexInOrderedList % 2 === 0 ? 'protagonista_ela' : 'protagonista_ele';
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
 * Calcula deterministicamente o próximo ponto de vista obrigatório da história,
 * garantindo que capítulos extras NUNCA substituam nem pulem a alternância
 * Protagonista (Ela) <-> Protagonista (Ele).
 */
export function computeNextPovPlan(
  story: Pick<Story, 'pov'>,
  chapters: Chapter[],
  characters: Character[],
  options?: {
    extraPovCharacterName?: string;
    extraPovPerson?: ChapterPovPerson;
  }
): NextPovPlan {
  const ordered = [...chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);

  // Descobre os nomes dos protagonistas a partir de capítulos anteriores ou fichas de personagens
  let femaleProtagonistName = '';
  let maleProtagonistName = '';

  for (const ch of ordered) {
    const v = ch.activeVersion;
    if (v.povRole === 'protagonista_ela' && v.povCharacterName?.trim() && !femaleProtagonistName) {
      femaleProtagonistName = v.povCharacterName.trim();
    }
    if (v.povRole === 'protagonista_ele' && v.povCharacterName?.trim() && !maleProtagonistName) {
      maleProtagonistName = v.povCharacterName.trim();
    }
  }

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

  // Encontra o ÚLTIMO capítulo obrigatório (ignorando capítulos extras!)
  let lastRequiredRole: 'protagonista_ela' | 'protagonista_ele' | null = null;
  let lastChapterPovLabel: string | null = null;

  ordered.forEach((ch, idx) => {
    const role = inferChapterPovRole(ch, idx);
    const name = ch.activeVersion.povCharacterName?.trim();
    if (role === 'protagonista_ela' || role === 'protagonista_ele') {
      lastRequiredRole = role;
    }
    if (idx === ordered.length - 1) {
      lastChapterPovLabel =
        role === 'protagonista_ela'
          ? `Protagonista (Ela${name ? ` — ${name}` : ''})`
          : role === 'protagonista_ele'
            ? `Protagonista (Ele${name ? ` — ${name}` : ''})`
            : `Capítulo Extra (${name || 'Personagem Secundário'})`;
    }
  });

  const nextRequiredRole: 'protagonista_ela' | 'protagonista_ele' =
    lastRequiredRole === 'protagonista_ela' ? 'protagonista_ele' : 'protagonista_ela';

  const extraName = options?.extraPovCharacterName?.trim();
  const isExtraChapter = Boolean(extraName);
  const effectiveRole: ChapterPovRole = isExtraChapter ? 'extra' : nextRequiredRole;
  const effectivePerson = resolveEffectivePovPerson(
    effectiveRole,
    story.pov,
    options?.extraPovPerson
  );
  const characterName = isExtraChapter
    ? extraName!
    : nextRequiredRole === 'protagonista_ela'
      ? femaleProtagonistName
      : maleProtagonistName;

  return {
    nextRequiredRole,
    effectiveRole,
    effectivePerson,
    characterName,
    femaleProtagonistName,
    maleProtagonistName,
    lastRequiredRole,
    lastChapterPovLabel,
    isExtraChapter,
  };
}
