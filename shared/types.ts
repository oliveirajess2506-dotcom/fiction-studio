export type StoryModality = 'existing_universe' | 'real_person' | 'original';
export type StoryStatus = 'em_desenvolvimento' | 'em_pausa' | 'concluida' | 'arquivada';
export type StoryPacing = 'lento_detalhado' | 'equilibrado' | 'dinamico';
export type PointOfView =
  | 'primeira_pessoa'
  | 'terceira_pessoa_limitada'
  | 'terceira_pessoa_onisciente'
  | 'alternado';
export type DirectionKind = 'direcao' | 'acontecimento' | 'correcao';
export type MemoryLayer = 'canone' | 'alteracao_fanfic' | 'criacao_original';
export type MemoryCategory =
  | 'acontecimento'
  | 'segredo'
  | 'revelacao'
  | 'conflito'
  | 'relacionamento'
  | 'decisao_usuaria'
  | 'estado_atual'
  | 'regra_universo';
export type LifeDimension =
  | 'vida_amorosa'
  | 'amizades'
  | 'familia'
  | 'profissao'
  | 'estudos'
  | 'hobbies'
  | 'objetivos'
  | 'problemas_pessoais'
  | 'rotina';
export type CharacterRole =
  | 'protagonista'
  | 'par_romantico'
  | 'amigo'
  | 'familia'
  | 'colega'
  | 'antagonista'
  | 'secundario';
export type CharacterOrigin = 'canone' | 'pessoa_real' | 'original';
export type ChapterReviewStatus = 'rascunho' | 'em_revisao' | 'aprovado';
export type IllustrationType =
  | 'capa'
  | 'retrato'
  | 'cena_romantica'
  | 'primeiro_beijo'
  | 'reencontro'
  | 'descoberta'
  | 'momento_dramatico'
  | 'cena_importante';
export type AIProviderType = 'gemini' | 'openai' | 'anthropic' | 'custom';
export type ImageProviderType = 'gemini' | 'openai' | 'custom';

export interface User {
  id: string;
  email: string;
  displayName: string;
  theme: 'light' | 'dark';
  fontScale: number;
  createdAt: string;
}

export interface LiteraryProfile {
  id: string;
  userId: string;
  romancePreferences: string[];
  writingPreferences: string[];
  avoidPatterns: string[];
  defaultPacing: StoryPacing;
  defaultPov: PointOfView;
  editorialNotes: string;
  updatedAt: string;
}

export interface ContentLimits {
  id: string;
  userId: string;
  /** Limite absoluto — sempre bloqueado */
  blockSexualAbuse: true;
  allowContextualPhysicalViolence: boolean;
  physicalViolenceNotes: string;
  allowedDramaticThemes: string[];
  dramaticThemesNotes: string;
  customForbiddenThemes: string[];
  updatedAt: string;
}

export interface CharacterVisualProfile {
  hair: string;
  eyeColor: string;
  skinTone: string;
  faceShape: string;
  physicalTraits: string;
  signatureClothing: string;
  distinctiveElements: string;
  referenceNotes?: string;
}

export interface Character {
  id: string;
  storyId: string;
  name: string;
  role: CharacterRole;
  origin: CharacterOrigin;
  age?: string;
  profession?: string;
  universeSource?: string;
  publicContext?: string;
  fictionalAdaptations?: string;
  personality: string;
  backstory: string;
  familyRelations: string;
  friendships: string;
  romanticDynamics: string;
  hobbiesAndInterests: string;
  goals: string;
  fearsAndFlaws: string;
  currentState: string;
  visualProfile: CharacterVisualProfile;
  portraitUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InteractiveChoiceOption {
  key: 'A' | 'B' | 'C';
  label: string;
  tone?: string;
}

export interface InteractiveChoicePrompt {
  question: string;
  options: InteractiveChoiceOption[];
  allowFreeWrite: true;
  selectedKey?: 'A' | 'B' | 'C' | 'D';
  selectedText?: string;
}

export interface IllustrationSuggestion {
  id: string;
  type: IllustrationType;
  title: string;
  sceneSummary: string;
  characterNames: string[];
  status: 'pending' | 'accepted' | 'dismissed' | 'generated';
  illustrationId?: string;
}

export type ChapterPovRole = 'protagonista_ela' | 'protagonista_ele' | 'extra';
export type ChapterPovChoice = 'auto' | ChapterPovRole;
export type ChapterPovPerson = 'primeira_pessoa' | 'terceira_pessoa_limitada';

export interface ExtraPovSuggestion {
  id: string;
  characterName: string;
  roleDescription: string;
  reason: string;
  suggestedScene: string;
  status: 'pending' | 'accepted' | 'dismissed';
}

export interface NextPovPlan {
  /** Escolha feita pela usuária ou 'auto' (IA escolhe o melhor POV sem sequência rígida) */
  selectionMode: ChapterPovChoice;
  /** Papel efetivo para este capítulo ('auto' deixa a IA decidir livremente entre os protagonistas) */
  effectiveRole: ChapterPovChoice;
  /** Pessoa gramatical quando o papel está fixado (para 'auto', Ela = 1ª e Ele = story.pov) */
  effectivePerson: ChapterPovPerson;
  /** Nome detectado do narrador (ou rótulo descritivo) */
  characterName: string;
  /** Nomes detectados dos dois protagonistas */
  femaleProtagonistName: string;
  maleProtagonistName: string;
  /** Contagens atuais para garantir que ambos os protagonistas sejam desenvolvidos (sem ordem rígida) */
  femaleChapterCount: number;
  maleChapterCount: number;
  extraChapterCount: number;
  /** Indica se algum dos protagonistas ainda não teve nenhum capítulo narrado */
  missingProtagonistRole: 'protagonista_ela' | 'protagonista_ele' | null;
  /** Sugestão suave (não obrigatória) quando em modo automático */
  recommendedRole: 'protagonista_ela' | 'protagonista_ele';
  /** Último POV exibido (para referência) */
  lastChapterPovLabel: string | null;
  isExtraChapter: boolean;
}

export interface ChapterVersion {
  id: string;
  chapterId: string;
  storyId: string;
  versionNumber: number;
  title: string;
  content: string;
  wordCount: number;
  status: ChapterReviewStatus;
  isActive: boolean;
  rewriteInstruction?: string;
  directionKind?: DirectionKind;
  choicePrompt?: InteractiveChoicePrompt | null;
  illustrationSuggestion?: IllustrationSuggestion | null;
  timelineLabel?: string;
  povRole?: ChapterPovRole;
  povCharacterName?: string;
  povPerson?: ChapterPovPerson;
  isExtraPov?: boolean;
  revisitsPreviousScene?: boolean;
  extraPovSuggestion?: ExtraPovSuggestion | null;
  createdAt: string;
  updatedAt: string;
}

export interface Chapter {
  id: string;
  storyId: string;
  chapterNumber: number;
  activeVersionId: string;
  activeVersion: ChapterVersion;
  versionCount: number;
  versions?: ChapterVersion[];
  createdAt: string;
  updatedAt: string;
}

export interface StoryMemoryEntry {
  id: string;
  storyId: string;
  layer: MemoryLayer;
  category: MemoryCategory;
  title: string;
  content: string;
  importance: 'alta' | 'media' | 'baixa';
  sourceChapterVersionId?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TimelineEvent {
  id: string;
  storyId: string;
  orderIndex: number;
  storyDateLabel: string;
  timeOfDay?: string;
  elapsedSincePrevious?: string;
  title: string;
  description: string;
  characterAgesSnapshot?: string;
  sourceChapterVersionId?: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface StoryProjectStage {
  id: string;
  storyId: string;
  ownerCharacterName: string;
  projectTitle: string;
  domain: string;
  currentStage: string;
  completedMilestones: string[];
  remainingMilestones: string[];
  expectedDurationLabel: string;
  lastUpdatedStoryDate: string;
  updatedAt: string;
}

export interface Subplot {
  id: string;
  storyId: string;
  dimension: LifeDimension;
  title: string;
  involvedCharacters: string[];
  status: 'ativa' | 'em_espera' | 'concluida';
  summary: string;
  lastMentionedChapter?: number;
  updatedAt: string;
}

export interface Illustration {
  id: string;
  storyId: string;
  chapterId?: string | null;
  characterId?: string | null;
  type: IllustrationType;
  title: string;
  promptUsed: string;
  styleProfile: string;
  characterVisualSnapshot: string;
  imageUrl: string;
  isCover: boolean;
  createdAt: string;
}

export interface Story {
  id: string;
  userId: string;
  title: string;
  subtitle?: string;
  authorName?: string;
  modality: StoryModality;
  universeName: string;
  universeEra?: string;
  genre: string;
  romanceSubgenre?: string;
  premise: string;
  status: StoryStatus;
  pacing: StoryPacing;
  pov: PointOfView;
  rating: string;
  illustrationsEnabled: boolean;
  isFictionDisclaimer: boolean;
  isFavorite: boolean;
  coverUrl?: string;
  visualStyleReferenceUrl?: string;
  visualStyleNotes: string;
  currentStoryDate: string;
  relationshipTimeline: string;
  progressPercent: number;
  chapterCount: number;
  lastReadAt?: string | null;
  lastChapterNumber?: number;
  dedication?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoryDetail extends Story {
  chapters: Chapter[];
  characters: Character[];
  memories: StoryMemoryEntry[];
  timeline: TimelineEvent[];
  projects: StoryProjectStage[];
  subplots: Subplot[];
  illustrations: Illustration[];
}

export interface PublicFigureCandidate {
  id: string;
  name: string;
  summary: string;
  profession: string;
  publicContext: string;
  knownRelations: string;
  sourceUrl: string;
  sourceName: string;
  confidence: 'alta' | 'media' | 'baixa';
}

export interface PublicFigureResearchResult {
  query: string;
  ambiguous: boolean;
  candidates: PublicFigureCandidate[];
  sourcesUsed: string[];
  warning?: string;
}

export interface AIProviderStatus {
  activeProvider: AIProviderType;
  activeModel: string;
  configuredProviders: Record<
    AIProviderType,
    {
      configured: boolean;
      model: string;
      source: 'env' | 'database' | 'none';
      baseUrl?: string;
    }
  >;
  activeImageProvider: ImageProviderType;
  activeImageModel: string;
  configuredImageProviders: Record<
    ImageProviderType,
    {
      configured: boolean;
      model: string;
      source: 'env' | 'database' | 'none';
    }
  >;
  research: {
    wikipediaEnabled: boolean;
    tavilyConfigured: boolean;
    serperConfigured: boolean;
  };
  storage: {
    mode: 'supabase' | 'sqlite_local';
    supabaseConfigured: boolean;
  };
}

export interface AIUsageSummary {
  totalCalls: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  recentLogs: Array<{
    id: string;
    storyId?: string | null;
    provider: string;
    model: string;
    operation: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    status: string;
    createdAt: string;
  }>;
}

export type ChapterGenerationMode = 'full_chapter' | 'quick_scene';

export interface GenerationProgressPayload {
  stage: 'queued' | 'preparing' | 'writing' | 'saving' | 'completed' | 'failed';
  stageLabel: string;
  partialTitle?: string;
  partialText: string;
  wordCount: number;
  mode?: ChapterGenerationMode | 'rewrite';
  model?: string;
  elapsedMs?: number;
}

export interface GenerationJob {
  id: string;
  storyId: string;
  storyTitle?: string | null;
  chapterId?: string | null;
  resultChapterId?: string | null;
  resultChapterNumber?: number | null;
  operation: string;
  status: 'queued' | 'running' | 'completed' | 'interrupted' | 'failed';
  promptSummary: string;
  inputPayload?: string | null;
  idempotencyKey?: string | null;
  partialOutput?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BookExportConfig {
  title: string;
  subtitle?: string;
  authorName: string;
  dedication?: string;
  coverUrl?: string;
  chapterIds: string[];
  format: 'pdf' | 'epub';
}

export interface TimeSkipValidationResult {
  canProceedDirectly: boolean;
  requiresConfirmation: boolean;
  requestedSkip: string;
  currentStoryDate: string;
  proposedNewDate: string;
  affectedProjects: Array<{
    projectId: string;
    projectTitle: string;
    ownerCharacterName: string;
    currentStage: string;
    remainingMilestones: string[];
    expectedDurationLabel: string;
    assessment: string;
  }>;
  warnings: string[];
  confirmationQuestion?: string;
}
