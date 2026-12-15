import type { ContentLimits, LiteraryProfile } from './types.js';

export const DEFAULT_ROMANCE_PREFERENCES: string[] = [
  'Romance',
  'Slow burn',
  'Segunda chance',
  'Friends to lovers',
  'Ele se apaixona primeiro',
  'Sentimentos guardados por muito tempo',
  'Construção gradual de relacionamentos',
  'Implicâncias naturais (sem grosseria gratuita)',
  'Provocações leves',
  'Cumplicidade',
  'Ciúmes contextualizados',
  'Momentos de intimidade emocional e física construídos',
  'Dramas emocionais',
];

export const DEFAULT_WRITING_PREFERENCES: string[] = [
  'Narrativa literária de romance publicado',
  'Capítulos longos e bem desenvolvidos',
  'Diálogos naturais integrados à narrativa',
  'Descrições sensoriais de ambientes',
  'Expressões faciais e linguagem corporal',
  'Desenvolvimento psicológico profundo',
  'Construção emocional gradual',
  'Subtexto e camadas implícitas',
  'Ritmo gradual sem pressa artificial',
  'Cenas vividas em vez de resumos',
];

export const DEFAULT_AVOID_PATTERNS: string[] = [
  'Texto com aparência de chatbot',
  'Diálogos artificiais ou estilo WhatsApp',
  'Frases prontas repetitivas e clichês',
  'Metáforas previsíveis',
  'Explicações excessivas sobre o que o personagem sente',
  'Repetição de sentimentos ou fatos já conhecidos pelo leitor',
  'Acontecimentos acelerados sem preparação',
  'Resumos no lugar de cenas desenvolvidas',
  'Espaçamento exagerado entre cada fala',
  'Reduzir personagens reais à profissão em todas as cenas',
];

export const DEFAULT_ALLOWED_DRAMATIC_THEMES: string[] = [
  'Luto',
  'Sofrimento psicológico',
  'Perdas',
  'Conflitos familiares',
  'Doenças',
  'Medo',
  'Culpa',
  'Reconstrução emocional',
];

export function createDefaultLiteraryProfile(userId: string): Omit<LiteraryProfile, 'id' | 'updatedAt'> {
  return {
    userId,
    romancePreferences: [...DEFAULT_ROMANCE_PREFERENCES],
    writingPreferences: [...DEFAULT_WRITING_PREFERENCES],
    avoidPatterns: [...DEFAULT_AVOID_PATTERNS],
    defaultPacing: 'lento_detalhado',
    defaultPov: 'terceira_pessoa_limitada',
    editorialNotes:
      'Escrever em português do Brasil fluente, com parágrafos editoriais bem construídos, diálogos naturais integrados à prosa e personagens tridimensionais com vida própria além do romance.',
  };
}

export function createDefaultContentLimits(userId: string): Omit<ContentLimits, 'id' | 'updatedAt'> {
  return {
    userId,
    blockSexualAbuse: true,
    allowContextualPhysicalViolence: true,
    physicalViolenceNotes:
      'Permitida apenas quando fizer sentido narrativo (ex.: maus-tratos familiares ou violência contextualizada com consequências emocionais e psicológicas). Nunca gratuita.',
    allowedDramaticThemes: [...DEFAULT_ALLOWED_DRAMATIC_THEMES],
    dramaticThemesNotes:
      'Tratar temas intensos com profundidade, contexto e humanidade — sem suavizar conflitos artificialmente, nem transformar toda a história em sofrimento contínuo.',
    customForbiddenThemes: [],
  };
}

export const DEFAULT_VISUAL_STYLE_GUIDE =
  'Ilustração digital 2D semi-realista editorial no estilo de romances ilustrados e webtoons sofisticados. Personagens humanos desenhados e estilizados com rostos expressivos, traços delicados e naturais, proporções levemente idealizadas, pintura digital refinada, luz e sombras suaves, paleta harmoniosa e cenários detalhados. PROIBIDO: fotografias, fotorrealismo, rostos com aparência fotografada, estilo 3D, cartoon infantil.';
