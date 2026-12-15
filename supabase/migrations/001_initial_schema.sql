-- ==============================================================================
-- FICTION STUDIO — MIGRAÇÃO INICIAL SUPABASE (PostgreSQL + RLS + Storage)
-- Execute no SQL Editor do seu projeto Supabase para ativar persistência em nuvem.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Perfis de usuária (vinculados ao auth.users do Supabase)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT 'Autora',
  theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
  font_scale REAL NOT NULL DEFAULT 1.0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Meu Perfil Literário (global por usuária, nunca mistura enredos)
CREATE TABLE IF NOT EXISTS public.literary_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  romance_preferences JSONB NOT NULL DEFAULT '[]'::jsonb,
  writing_preferences JSONB NOT NULL DEFAULT '[]'::jsonb,
  avoid_patterns JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_pacing TEXT NOT NULL DEFAULT 'lento_detalhado',
  default_pov TEXT NOT NULL DEFAULT 'terceira_pessoa_limitada',
  editorial_notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Limites de Conteúdo (global permanente)
CREATE TABLE IF NOT EXISTS public.content_limits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  block_sexual_abuse BOOLEAN NOT NULL DEFAULT TRUE CHECK (block_sexual_abuse = TRUE),
  allow_contextual_physical_violence BOOLEAN NOT NULL DEFAULT TRUE,
  physical_violence_notes TEXT NOT NULL DEFAULT '',
  allowed_dramatic_themes JSONB NOT NULL DEFAULT '[]'::jsonb,
  dramatic_themes_notes TEXT NOT NULL DEFAULT '',
  custom_forbidden_themes JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Histórias / Fanfics (cada registro possui memória 100% isolada pelo story_id)
CREATE TABLE IF NOT EXISTS public.stories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subtitle TEXT DEFAULT '',
  author_name TEXT DEFAULT '',
  modality TEXT NOT NULL CHECK (modality IN ('existing_universe', 'real_person', 'original')),
  universe_name TEXT NOT NULL DEFAULT 'Universo Original',
  universe_era TEXT DEFAULT '',
  genre TEXT NOT NULL DEFAULT 'Romance',
  romance_subgenre TEXT DEFAULT 'Slow burn',
  premise TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'em_desenvolvimento' CHECK (status IN ('em_desenvolvimento', 'em_pausa', 'concluida', 'arquivada')),
  pacing TEXT NOT NULL DEFAULT 'lento_detalhado' CHECK (pacing IN ('lento_detalhado', 'equilibrado', 'dinamico')),
  pov TEXT NOT NULL DEFAULT 'terceira_pessoa_limitada',
  rating TEXT NOT NULL DEFAULT '16+',
  illustrations_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_fiction_disclaimer BOOLEAN NOT NULL DEFAULT FALSE,
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  cover_url TEXT,
  visual_style_reference_url TEXT,
  visual_style_notes TEXT NOT NULL DEFAULT '',
  current_story_date TEXT NOT NULL DEFAULT 'Dia 1',
  relationship_timeline TEXT NOT NULL DEFAULT 'Início',
  progress_percent INTEGER NOT NULL DEFAULT 0,
  last_read_at TIMESTAMPTZ,
  last_chapter_number INTEGER DEFAULT 0,
  dedication TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Personagens (isolados por story_id, com ficha de consistência visual)
CREATE TABLE IF NOT EXISTS public.characters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'secundario',
  origin TEXT NOT NULL DEFAULT 'original',
  age TEXT DEFAULT '',
  profession TEXT DEFAULT '',
  universe_source TEXT DEFAULT '',
  public_context TEXT DEFAULT '',
  fictional_adaptations TEXT DEFAULT '',
  personality TEXT NOT NULL DEFAULT '',
  backstory TEXT NOT NULL DEFAULT '',
  family_relations TEXT NOT NULL DEFAULT '',
  friendships TEXT NOT NULL DEFAULT '',
  romantic_dynamics TEXT NOT NULL DEFAULT '',
  hobbies_and_interests TEXT NOT NULL DEFAULT '',
  goals TEXT NOT NULL DEFAULT '',
  fears_and_flaws TEXT NOT NULL DEFAULT '',
  current_state TEXT NOT NULL DEFAULT '',
  visual_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  portrait_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Capítulos e Versões (reescrita segura sem duplicação nem perda de histórico)
CREATE TABLE IF NOT EXISTS public.chapters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  chapter_number INTEGER NOT NULL,
  active_version_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(story_id, chapter_number)
);

CREATE TABLE IF NOT EXISTS public.chapter_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chapter_id UUID NOT NULL REFERENCES public.chapters(id) ON DELETE CASCADE,
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  word_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'em_revisao', 'aprovado')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  rewrite_instruction TEXT,
  direction_kind TEXT,
  choice_prompt JSONB,
  illustration_suggestion JSONB,
  timeline_label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(chapter_id, version_number)
);

-- 7. Caderno da História — Memória Estruturada (com separação Cânone / Alterações / Originais)
CREATE TABLE IF NOT EXISTS public.story_memory_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  layer TEXT NOT NULL CHECK (layer IN ('canone', 'alteracao_fanfic', 'criacao_original')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  importance TEXT NOT NULL DEFAULT 'media',
  source_chapter_version_id UUID REFERENCES public.chapter_versions(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Cronologia e Linha do Tempo
CREATE TABLE IF NOT EXISTS public.timeline_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  order_index INTEGER NOT NULL DEFAULT 0,
  story_date_label TEXT NOT NULL,
  time_of_day TEXT DEFAULT '',
  elapsed_since_previous TEXT DEFAULT '',
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  character_ages_snapshot TEXT DEFAULT '',
  source_chapter_version_id UUID REFERENCES public.chapter_versions(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Projetos e Etapas Profissionais/Pessoais (para validação de saltos temporais)
CREATE TABLE IF NOT EXISTS public.story_project_stages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  owner_character_name TEXT NOT NULL,
  project_title TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT 'profissao',
  current_stage TEXT NOT NULL,
  completed_milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
  remaining_milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
  expected_duration_label TEXT NOT NULL DEFAULT '',
  last_updated_story_date TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Mundo Vivo — Tramas Secundárias e Dimensões de Vida
CREATE TABLE IF NOT EXISTS public.subplots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  dimension TEXT NOT NULL,
  title TEXT NOT NULL,
  involved_characters JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa', 'em_espera', 'concluida')),
  summary TEXT NOT NULL DEFAULT '',
  last_mentioned_chapter INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Galeria de Ilustrações e Capas
CREATE TABLE IF NOT EXISTS public.illustrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  chapter_id UUID REFERENCES public.chapters(id) ON DELETE SET NULL,
  character_id UUID REFERENCES public.characters(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  prompt_used TEXT NOT NULL DEFAULT '',
  style_profile TEXT NOT NULL DEFAULT '',
  character_visual_snapshot TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL,
  is_cover BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Registro de Consumo de Tokens e Jobs de Geração
CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  story_id UUID REFERENCES public.stories(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  operation TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'success',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.generation_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  chapter_id UUID REFERENCES public.chapters(id) ON DELETE SET NULL,
  operation TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'interrupted', 'failed')),
  prompt_summary TEXT NOT NULL DEFAULT '',
  partial_output TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==============================================================================
-- ROW LEVEL SECURITY (Isolamento rigoroso por usuária)
-- ==============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.literary_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.characters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chapter_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_memory_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timeline_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_project_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subplots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.illustrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generation_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users_own_profile" ON public.profiles FOR ALL USING (auth.uid() = id);
CREATE POLICY "users_own_literary_profile" ON public.literary_profiles FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "users_own_content_limits" ON public.content_limits FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "users_own_stories" ON public.stories FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "users_own_characters" ON public.characters FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "users_own_chapters" ON public.chapters FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "users_own_chapter_versions" ON public.chapter_versions FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "users_own_memories" ON public.story_memory_entries FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "users_own_timeline" ON public.timeline_events FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "users_own_projects" ON public.story_project_stages FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "users_own_subplots" ON public.subplots FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "users_own_illustrations" ON public.illustrations FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "users_own_usage" ON public.ai_usage_logs FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "users_own_jobs" ON public.generation_jobs FOR ALL USING (auth.uid() = user_id);

-- Índices de isolamento e performance
CREATE INDEX IF NOT EXISTS idx_stories_user_updated ON public.stories(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_characters_story ON public.characters(story_id);
CREATE INDEX IF NOT EXISTS idx_chapters_story_num ON public.chapters(story_id, chapter_number);
CREATE INDEX IF NOT EXISTS idx_versions_chapter_active ON public.chapter_versions(chapter_id, is_active);
CREATE INDEX IF NOT EXISTS idx_memories_story_active ON public.story_memory_entries(story_id, is_active);
CREATE INDEX IF NOT EXISTS idx_timeline_story_order ON public.timeline_events(story_id, order_index);
CREATE INDEX IF NOT EXISTS idx_subplots_story ON public.subplots(story_id);
CREATE INDEX IF NOT EXISTS idx_illustrations_story ON public.illustrations(story_id);

-- Storage bucket para capas, retratos e referências visuais
INSERT INTO storage.buckets (id, name, public)
VALUES ('fiction-studio-media', 'fiction-studio-media', false)
ON CONFLICT (id) DO NOTHING;
