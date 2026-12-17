import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AIProviderType,
  AIUsageSummary,
  Chapter,
  ChapterPovPerson,
  ChapterPovRole,
  ChapterReviewStatus,
  ChapterVersion,
  Character,
  CharacterVisualProfile,
  ContentLimits,
  DirectionKind,
  ExtraPovSuggestion,
  GenerationJob,
  Illustration,
  IllustrationSuggestion,
  ImageProviderType,
  InteractiveChoicePrompt,
  LiteraryProfile,
  MemoryCategory,
  MemoryLayer,
  Story,
  StoryDetail,
  StoryMemoryEntry,
  StoryProjectStage,
  Subplot,
  TimelineEvent,
  User,
} from '../../shared/types.js';
import {
  createDefaultContentLimits,
  createDefaultLiteraryProfile,
  DEFAULT_VISUAL_STYLE_GUIDE,
} from '../../shared/defaults.js';
import { decryptSecret, encryptSecret, hashPassword, verifyPassword } from './crypto.js';

export interface StoredProviderConfig {
  activeProvider: AIProviderType;
  activeModel: string;
  geminiApiKey?: string;
  geminiModel?: string;
  openaiApiKey?: string;
  openaiModel?: string;
  anthropicApiKey?: string;
  anthropicModel?: string;
  customBaseUrl?: string;
  customApiKey?: string;
  customModel?: string;
  activeImageProvider: ImageProviderType;
  activeImageModel: string;
  customImageApiUrl?: string;
  customImageApiKey?: string;
  tavilyApiKey?: string;
  serperApiKey?: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function uid(): string {
  return crypto.randomUUID();
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export class FictionDatabase {
  private db: DatabaseSync;
  public readonly dbPath: string;

  constructor(dbPath?: string) {
    this.dbPath = dbPath || process.env.SQLITE_DB_PATH || path.resolve(process.cwd(), 'data/fiction-studio.db');
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  public close(): void {
    this.db.close();
  }

  public checkpointAndReadSnapshot(): Buffer | null {
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      if (!fs.existsSync(this.dbPath)) return null;
      return fs.readFileSync(this.dbPath);
    } catch {
      return null;
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        display_name TEXT NOT NULL DEFAULT 'Autora',
        theme TEXT NOT NULL DEFAULT 'light',
        font_scale REAL NOT NULL DEFAULT 1.0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS literary_profiles (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        romance_preferences TEXT NOT NULL DEFAULT '[]',
        writing_preferences TEXT NOT NULL DEFAULT '[]',
        avoid_patterns TEXT NOT NULL DEFAULT '[]',
        default_pacing TEXT NOT NULL DEFAULT 'lento_detalhado',
        default_pov TEXT NOT NULL DEFAULT 'terceira_pessoa_limitada',
        editorial_notes TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS content_limits (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        block_sexual_abuse INTEGER NOT NULL DEFAULT 1 CHECK (block_sexual_abuse = 1),
        allow_contextual_physical_violence INTEGER NOT NULL DEFAULT 1,
        physical_violence_notes TEXT NOT NULL DEFAULT '',
        allowed_dramatic_themes TEXT NOT NULL DEFAULT '[]',
        dramatic_themes_notes TEXT NOT NULL DEFAULT '',
        custom_forbidden_themes TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_provider_settings (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        encrypted_config TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS stories (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL DEFAULT '',
        author_name TEXT NOT NULL DEFAULT '',
        modality TEXT NOT NULL,
        universe_name TEXT NOT NULL DEFAULT 'Universo Original',
        universe_era TEXT NOT NULL DEFAULT '',
        genre TEXT NOT NULL DEFAULT 'Romance',
        romance_subgenre TEXT NOT NULL DEFAULT 'Slow burn',
        premise TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'em_desenvolvimento',
        pacing TEXT NOT NULL DEFAULT 'lento_detalhado',
        pov TEXT NOT NULL DEFAULT 'terceira_pessoa_limitada',
        rating TEXT NOT NULL DEFAULT '16+',
        illustrations_enabled INTEGER NOT NULL DEFAULT 1,
        is_fiction_disclaimer INTEGER NOT NULL DEFAULT 0,
        is_favorite INTEGER NOT NULL DEFAULT 0,
        cover_url TEXT,
        visual_style_reference_url TEXT,
        visual_style_notes TEXT NOT NULL DEFAULT '',
        current_story_date TEXT NOT NULL DEFAULT 'Dia 1',
        relationship_timeline TEXT NOT NULL DEFAULT 'Início',
        progress_percent INTEGER NOT NULL DEFAULT 0,
        last_read_at TEXT,
        last_chapter_number INTEGER NOT NULL DEFAULT 0,
        dedication TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS characters (
        id TEXT PRIMARY KEY,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'secundario',
        origin TEXT NOT NULL DEFAULT 'original',
        age TEXT NOT NULL DEFAULT '',
        profession TEXT NOT NULL DEFAULT '',
        universe_source TEXT NOT NULL DEFAULT '',
        public_context TEXT NOT NULL DEFAULT '',
        fictional_adaptations TEXT NOT NULL DEFAULT '',
        personality TEXT NOT NULL DEFAULT '',
        backstory TEXT NOT NULL DEFAULT '',
        family_relations TEXT NOT NULL DEFAULT '',
        friendships TEXT NOT NULL DEFAULT '',
        romantic_dynamics TEXT NOT NULL DEFAULT '',
        hobbies_and_interests TEXT NOT NULL DEFAULT '',
        goals TEXT NOT NULL DEFAULT '',
        fears_and_flaws TEXT NOT NULL DEFAULT '',
        current_state TEXT NOT NULL DEFAULT '',
        visual_profile TEXT NOT NULL DEFAULT '{}',
        portrait_url TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chapters (
        id TEXT PRIMARY KEY,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        chapter_number INTEGER NOT NULL,
        active_version_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(story_id, chapter_number)
      );

      CREATE TABLE IF NOT EXISTS chapter_versions (
        id TEXT PRIMARY KEY,
        chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        version_number INTEGER NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        word_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'rascunho',
        is_active INTEGER NOT NULL DEFAULT 1,
        rewrite_instruction TEXT,
        direction_kind TEXT,
        choice_prompt TEXT,
        illustration_suggestion TEXT,
        timeline_label TEXT,
        pov_role TEXT,
        pov_character_name TEXT,
        pov_person TEXT,
        is_extra_pov INTEGER NOT NULL DEFAULT 0,
        revisits_previous_scene INTEGER NOT NULL DEFAULT 0,
        extra_pov_suggestion TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(chapter_id, version_number)
      );

      CREATE TABLE IF NOT EXISTS story_memory_entries (
        id TEXT PRIMARY KEY,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        layer TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        importance TEXT NOT NULL DEFAULT 'media',
        source_chapter_version_id TEXT REFERENCES chapter_versions(id) ON DELETE SET NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS timeline_events (
        id TEXT PRIMARY KEY,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        order_index INTEGER NOT NULL DEFAULT 0,
        story_date_label TEXT NOT NULL,
        time_of_day TEXT NOT NULL DEFAULT '',
        elapsed_since_previous TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        character_ages_snapshot TEXT NOT NULL DEFAULT '',
        source_chapter_version_id TEXT REFERENCES chapter_versions(id) ON DELETE SET NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS story_project_stages (
        id TEXT PRIMARY KEY,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        owner_character_name TEXT NOT NULL,
        project_title TEXT NOT NULL,
        domain TEXT NOT NULL DEFAULT 'profissao',
        current_stage TEXT NOT NULL,
        completed_milestones TEXT NOT NULL DEFAULT '[]',
        remaining_milestones TEXT NOT NULL DEFAULT '[]',
        expected_duration_label TEXT NOT NULL DEFAULT '',
        last_updated_story_date TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS subplots (
        id TEXT PRIMARY KEY,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        dimension TEXT NOT NULL,
        title TEXT NOT NULL,
        involved_characters TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'ativa',
        summary TEXT NOT NULL DEFAULT '',
        last_mentioned_chapter INTEGER,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS illustrations (
        id TEXT PRIMARY KEY,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        chapter_id TEXT REFERENCES chapters(id) ON DELETE SET NULL,
        character_id TEXT REFERENCES characters(id) ON DELETE SET NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        prompt_used TEXT NOT NULL DEFAULT '',
        style_profile TEXT NOT NULL DEFAULT '',
        character_visual_snapshot TEXT NOT NULL DEFAULT '',
        image_url TEXT NOT NULL,
        is_cover INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ai_usage_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        story_id TEXT REFERENCES stories(id) ON DELETE SET NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        operation TEXT NOT NULL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'success',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS generation_jobs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
        chapter_id TEXT REFERENCES chapters(id) ON DELETE SET NULL,
        operation TEXT NOT NULL,
        status TEXT NOT NULL,
        prompt_summary TEXT NOT NULL DEFAULT '',
        partial_output TEXT,
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_stories_user ON stories(user_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_characters_story ON characters(story_id);
      CREATE INDEX IF NOT EXISTS idx_chapters_story ON chapters(story_id, chapter_number);
      CREATE INDEX IF NOT EXISTS idx_versions_chapter ON chapter_versions(chapter_id, version_number);
      CREATE INDEX IF NOT EXISTS idx_memories_story ON story_memory_entries(story_id, is_active);
      CREATE INDEX IF NOT EXISTS idx_timeline_story ON timeline_events(story_id, order_index);
      CREATE INDEX IF NOT EXISTS idx_subplots_story ON subplots(story_id);
      CREATE INDEX IF NOT EXISTS idx_illustrations_story ON illustrations(story_id);
    `);

    // Migrações seguras e não-destrutivas para bancos SQLite já existentes
    const safeMigrations = [
      'ALTER TABLE chapter_versions ADD COLUMN pov_role TEXT',
      'ALTER TABLE chapter_versions ADD COLUMN pov_character_name TEXT',
      'ALTER TABLE chapter_versions ADD COLUMN pov_person TEXT',
      'ALTER TABLE chapter_versions ADD COLUMN is_extra_pov INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE chapter_versions ADD COLUMN revisits_previous_scene INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE chapter_versions ADD COLUMN extra_pov_suggestion TEXT',
      'ALTER TABLE generation_jobs ADD COLUMN input_payload TEXT',
      'ALTER TABLE generation_jobs ADD COLUMN result_chapter_id TEXT',
      'ALTER TABLE generation_jobs ADD COLUMN result_chapter_number INTEGER',
      'ALTER TABLE generation_jobs ADD COLUMN story_title TEXT',
      'ALTER TABLE generation_jobs ADD COLUMN idempotency_key TEXT',
    ];
    for (const sql of safeMigrations) {
      try {
        this.db.exec(sql);
      } catch {
        // Coluna já existe
      }
    }
  }

  // ===========================================================================
  // USERS & AUTH
  // ===========================================================================

  public createUser(email: string, password: string, displayName: string): User {
    const normalizedEmail = email.trim().toLowerCase();
    const existing = this.db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      throw new Error('Já existe uma conta cadastrada com este e-mail.');
    }
    const id = uid();
    const ts = nowIso();
    const passwordHash = hashPassword(password);
    this.db
      .prepare(
        'INSERT INTO users (id, email, password_hash, display_name, theme, font_scale, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(id, normalizedEmail, passwordHash, displayName.trim() || 'Autora', 'light', 1.0, ts, ts);

    this.ensureUserDefaults(id);
    return this.getUserById(id)!;
  }

  public authenticateUser(email: string, password: string): User | null {
    const normalizedEmail = email.trim().toLowerCase();
    const row = this.db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(normalizedEmail) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (!verifyPassword(password, String(row.password_hash))) return null;
    return this.mapUser(row);
  }

  public getOrCreateLocalDefaultUser(): User {
    const email = 'biblioteca@fictionstudio.local';
    const row = this.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
      | Record<string, unknown>
      | undefined;
    if (row) {
      this.ensureUserDefaults(String(row.id));
      return this.mapUser(row);
    }
    return this.createUser(email, crypto.randomBytes(24).toString('hex'), 'Minha Biblioteca');
  }

  public getUserById(userId: string): User | null {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapUser(row) : null;
  }

  public updateUserPreferences(
    userId: string,
    patch: { displayName?: string; theme?: 'light' | 'dark'; fontScale?: number }
  ): User {
    const current = this.getUserById(userId);
    if (!current) throw new Error('Usuária não encontrada.');
    const ts = nowIso();
    this.db
      .prepare('UPDATE users SET display_name = ?, theme = ?, font_scale = ?, updated_at = ? WHERE id = ?')
      .run(
        patch.displayName ?? current.displayName,
        patch.theme ?? current.theme,
        patch.fontScale ?? current.fontScale,
        ts,
        userId
      );
    return this.getUserById(userId)!;
  }

  private mapUser(row: Record<string, unknown>): User {
    return {
      id: String(row.id),
      email: String(row.email),
      displayName: String(row.display_name),
      theme: row.theme === 'dark' ? 'dark' : 'light',
      fontScale: Number(row.font_scale ?? 1.0),
      createdAt: String(row.created_at),
    };
  }

  private ensureUserDefaults(userId: string): void {
    const ts = nowIso();
    const lp = this.db.prepare('SELECT id FROM literary_profiles WHERE user_id = ?').get(userId);
    if (!lp) {
      const defaults = createDefaultLiteraryProfile(userId);
      this.db
        .prepare(
          `INSERT INTO literary_profiles (id, user_id, romance_preferences, writing_preferences, avoid_patterns, default_pacing, default_pov, editorial_notes, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          uid(),
          userId,
          JSON.stringify(defaults.romancePreferences),
          JSON.stringify(defaults.writingPreferences),
          JSON.stringify(defaults.avoidPatterns),
          defaults.defaultPacing,
          defaults.defaultPov,
          defaults.editorialNotes,
          ts
        );
    }

    const cl = this.db.prepare('SELECT id FROM content_limits WHERE user_id = ?').get(userId);
    if (!cl) {
      const defaults = createDefaultContentLimits(userId);
      this.db
        .prepare(
          `INSERT INTO content_limits (id, user_id, block_sexual_abuse, allow_contextual_physical_violence, physical_violence_notes, allowed_dramatic_themes, dramatic_themes_notes, custom_forbidden_themes, updated_at)
           VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          uid(),
          userId,
          defaults.allowContextualPhysicalViolence ? 1 : 0,
          defaults.physicalViolenceNotes,
          JSON.stringify(defaults.allowedDramaticThemes),
          defaults.dramaticThemesNotes,
          JSON.stringify(defaults.customForbiddenThemes),
          ts
        );
    }
  }

  // ===========================================================================
  // LITERARY PROFILE & CONTENT LIMITS (GLOBAL PER USER)
  // ===========================================================================

  public getLiteraryProfile(userId: string): LiteraryProfile {
    this.ensureUserDefaults(userId);
    const row = this.db
      .prepare('SELECT * FROM literary_profiles WHERE user_id = ?')
      .get(userId) as Record<string, unknown>;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      romancePreferences: safeJsonParse<string[]>(row.romance_preferences, []),
      writingPreferences: safeJsonParse<string[]>(row.writing_preferences, []),
      avoidPatterns: safeJsonParse<string[]>(row.avoid_patterns, []),
      defaultPacing: row.default_pacing as LiteraryProfile['defaultPacing'],
      defaultPov: row.default_pov as LiteraryProfile['defaultPov'],
      editorialNotes: String(row.editorial_notes ?? ''),
      updatedAt: String(row.updated_at),
    };
  }

  public updateLiteraryProfile(
    userId: string,
    patch: Partial<Omit<LiteraryProfile, 'id' | 'userId' | 'updatedAt'>>
  ): LiteraryProfile {
    const current = this.getLiteraryProfile(userId);
    const ts = nowIso();
    this.db
      .prepare(
        `UPDATE literary_profiles
         SET romance_preferences = ?, writing_preferences = ?, avoid_patterns = ?, default_pacing = ?, default_pov = ?, editorial_notes = ?, updated_at = ?
         WHERE user_id = ?`
      )
      .run(
        JSON.stringify(patch.romancePreferences ?? current.romancePreferences),
        JSON.stringify(patch.writingPreferences ?? current.writingPreferences),
        JSON.stringify(patch.avoidPatterns ?? current.avoidPatterns),
        patch.defaultPacing ?? current.defaultPacing,
        patch.defaultPov ?? current.defaultPov,
        patch.editorialNotes ?? current.editorialNotes,
        ts,
        userId
      );
    return this.getLiteraryProfile(userId);
  }

  public getContentLimits(userId: string): ContentLimits {
    this.ensureUserDefaults(userId);
    const row = this.db
      .prepare('SELECT * FROM content_limits WHERE user_id = ?')
      .get(userId) as Record<string, unknown>;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      blockSexualAbuse: true,
      allowContextualPhysicalViolence: Boolean(row.allow_contextual_physical_violence),
      physicalViolenceNotes: String(row.physical_violence_notes ?? ''),
      allowedDramaticThemes: safeJsonParse<string[]>(row.allowed_dramatic_themes, []),
      dramaticThemesNotes: String(row.dramatic_themes_notes ?? ''),
      customForbiddenThemes: safeJsonParse<string[]>(row.custom_forbidden_themes, []),
      updatedAt: String(row.updated_at),
    };
  }

  public updateContentLimits(
    userId: string,
    patch: Partial<Omit<ContentLimits, 'id' | 'userId' | 'blockSexualAbuse' | 'updatedAt'>>
  ): ContentLimits {
    const current = this.getContentLimits(userId);
    const ts = nowIso();
    // block_sexual_abuse permanece SEMPRE 1 (limite absoluto da usuária)
    this.db
      .prepare(
        `UPDATE content_limits
         SET block_sexual_abuse = 1, allow_contextual_physical_violence = ?, physical_violence_notes = ?, allowed_dramatic_themes = ?, dramatic_themes_notes = ?, custom_forbidden_themes = ?, updated_at = ?
         WHERE user_id = ?`
      )
      .run(
        (patch.allowContextualPhysicalViolence ?? current.allowContextualPhysicalViolence) ? 1 : 0,
        patch.physicalViolenceNotes ?? current.physicalViolenceNotes,
        JSON.stringify(patch.allowedDramaticThemes ?? current.allowedDramaticThemes),
        patch.dramaticThemesNotes ?? current.dramaticThemesNotes,
        JSON.stringify(patch.customForbiddenThemes ?? current.customForbiddenThemes),
        ts,
        userId
      );
    return this.getContentLimits(userId);
  }

  // ===========================================================================
  // PROVIDER SETTINGS (ENCRYPTED SERVER-SIDE)
  // ===========================================================================

  public getProviderSettings(userId: string): StoredProviderConfig {
    const row = this.db
      .prepare('SELECT encrypted_config FROM user_provider_settings WHERE user_id = ?')
      .get(userId) as { encrypted_config?: string } | undefined;
    const defaults: StoredProviderConfig = {
      activeProvider: (process.env.DEFAULT_AI_PROVIDER as AIProviderType) || 'gemini',
      activeModel: process.env.GEMINI_MODEL || 'gemini-3.6-flash',
      activeImageProvider: (process.env.DEFAULT_IMAGE_PROVIDER as ImageProviderType) || 'gemini',
      activeImageModel: process.env.GEMINI_IMAGE_MODEL || 'gemini-nano-banana-3',
    };
    if (!row?.encrypted_config) return defaults;
    const decrypted = decryptSecret(row.encrypted_config);
    return { ...defaults, ...safeJsonParse<Partial<StoredProviderConfig>>(decrypted, {}) };
  }

  public saveProviderSettings(userId: string, patch: Partial<StoredProviderConfig>): StoredProviderConfig {
    const current = this.getProviderSettings(userId);
    const merged: StoredProviderConfig = { ...current, ...patch };
    const encrypted = encryptSecret(JSON.stringify(merged));
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO user_provider_settings (user_id, encrypted_config, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET encrypted_config = excluded.encrypted_config, updated_at = excluded.updated_at`
      )
      .run(userId, encrypted, ts);
    return merged;
  }

  // ===========================================================================
  // STORIES (STRICT ISOLATION BY story_id + user_id)
  // ===========================================================================

  public listStories(userId: string): Story[] {
    const rows = this.db
      .prepare(
        `SELECT s.*, (SELECT COUNT(*) FROM chapters c WHERE c.story_id = s.id) as chapter_count
         FROM stories s
         WHERE s.user_id = ?
         ORDER BY COALESCE(s.last_read_at, s.updated_at) DESC`
      )
      .all(userId) as Record<string, unknown>[];
    return rows.map((r) => this.mapStory(r));
  }

  public getStory(userId: string, storyId: string): Story | null {
    const row = this.db
      .prepare(
        `SELECT s.*, (SELECT COUNT(*) FROM chapters c WHERE c.story_id = s.id) as chapter_count
         FROM stories s
         WHERE s.id = ? AND s.user_id = ?`
      )
      .get(storyId, userId) as Record<string, unknown> | undefined;
    return row ? this.mapStory(row) : null;
  }

  public getStoryDetail(userId: string, storyId: string): StoryDetail | null {
    const story = this.getStory(userId, storyId);
    if (!story) return null;
    return {
      ...story,
      chapters: this.listChapters(userId, storyId, true),
      characters: this.listCharacters(userId, storyId),
      memories: this.listMemories(userId, storyId),
      timeline: this.listTimeline(userId, storyId),
      projects: this.listProjects(userId, storyId),
      subplots: this.listSubplots(userId, storyId),
      illustrations: this.listIllustrations(userId, storyId),
    };
  }

  public createStory(
    userId: string,
    input: Partial<Story> & { title: string; modality: Story['modality'] }
  ): Story {
    const id = uid();
    const ts = nowIso();
    const profile = this.getLiteraryProfile(userId);
    const isRealPerson = input.modality === 'real_person';
    this.db
      .prepare(
        `INSERT INTO stories (
          id, user_id, title, subtitle, author_name, modality, universe_name, universe_era,
          genre, romance_subgenre, premise, status, pacing, pov, rating, illustrations_enabled,
          is_fiction_disclaimer, is_favorite, cover_url, visual_style_reference_url, visual_style_notes,
          current_story_date, relationship_timeline, progress_percent, last_read_at, last_chapter_number,
          dedication, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        userId,
        input.title.trim(),
        input.subtitle ?? '',
        input.authorName ?? '',
        input.modality,
        input.universeName?.trim() || (input.modality === 'original' ? 'Universo Original' : ''),
        input.universeEra ?? '',
        input.genre?.trim() || 'Romance',
        input.romanceSubgenre ?? 'Slow burn',
        input.premise ?? '',
        input.status ?? 'em_desenvolvimento',
        input.pacing ?? profile.defaultPacing,
        input.pov ?? profile.defaultPov,
        input.rating ?? '16+',
        input.illustrationsEnabled === false ? 0 : 1,
        isRealPerson || input.isFictionDisclaimer ? 1 : 0,
        input.isFavorite ? 1 : 0,
        input.coverUrl ?? null,
        input.visualStyleReferenceUrl ?? null,
        input.visualStyleNotes || DEFAULT_VISUAL_STYLE_GUIDE,
        input.currentStoryDate || 'Dia 1',
        input.relationshipTimeline || 'Início da narrativa',
        input.progressPercent ?? 0,
        ts,
        0,
        input.dedication ?? '',
        ts,
        ts
      );
    return this.getStory(userId, id)!;
  }

  public updateStory(userId: string, storyId: string, patch: Partial<Story>): Story {
    const current = this.getStory(userId, storyId);
    if (!current) throw new Error('História não encontrada.');
    const ts = nowIso();
    this.db
      .prepare(
        `UPDATE stories SET
          title = ?, subtitle = ?, author_name = ?, universe_name = ?, universe_era = ?,
          genre = ?, romance_subgenre = ?, premise = ?, status = ?, pacing = ?, pov = ?,
          rating = ?, illustrations_enabled = ?, is_fiction_disclaimer = ?, is_favorite = ?,
          cover_url = ?, visual_style_reference_url = ?, visual_style_notes = ?,
          current_story_date = ?, relationship_timeline = ?, progress_percent = ?,
          last_read_at = ?, last_chapter_number = ?, dedication = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(
        patch.title ?? current.title,
        patch.subtitle ?? current.subtitle ?? '',
        patch.authorName ?? current.authorName ?? '',
        patch.universeName ?? current.universeName,
        patch.universeEra ?? current.universeEra ?? '',
        patch.genre ?? current.genre,
        patch.romanceSubgenre ?? current.romanceSubgenre ?? '',
        patch.premise ?? current.premise,
        patch.status ?? current.status,
        patch.pacing ?? current.pacing,
        patch.pov ?? current.pov,
        patch.rating ?? current.rating,
        (patch.illustrationsEnabled ?? current.illustrationsEnabled) ? 1 : 0,
        (patch.isFictionDisclaimer ?? current.isFictionDisclaimer) ? 1 : 0,
        (patch.isFavorite ?? current.isFavorite) ? 1 : 0,
        patch.coverUrl !== undefined ? patch.coverUrl : current.coverUrl ?? null,
        patch.visualStyleReferenceUrl !== undefined
          ? patch.visualStyleReferenceUrl
          : current.visualStyleReferenceUrl ?? null,
        patch.visualStyleNotes ?? current.visualStyleNotes,
        patch.currentStoryDate ?? current.currentStoryDate,
        patch.relationshipTimeline ?? current.relationshipTimeline,
        patch.progressPercent ?? current.progressPercent,
        patch.lastReadAt !== undefined ? patch.lastReadAt : current.lastReadAt ?? ts,
        patch.lastChapterNumber ?? current.lastChapterNumber ?? 0,
        patch.dedication ?? current.dedication ?? '',
        ts,
        storyId,
        userId
      );
    return this.getStory(userId, storyId)!;
  }

  public deleteStory(userId: string, storyId: string): void {
    this.db.prepare('DELETE FROM stories WHERE id = ? AND user_id = ?').run(storyId, userId);
  }

  private mapStory(row: Record<string, unknown>): Story {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      title: String(row.title),
      subtitle: String(row.subtitle ?? ''),
      authorName: String(row.author_name ?? ''),
      modality: row.modality as Story['modality'],
      universeName: String(row.universe_name ?? ''),
      universeEra: String(row.universe_era ?? ''),
      genre: String(row.genre ?? 'Romance'),
      romanceSubgenre: String(row.romance_subgenre ?? ''),
      premise: String(row.premise ?? ''),
      status: row.status as Story['status'],
      pacing: row.pacing as Story['pacing'],
      pov: row.pov as Story['pov'],
      rating: String(row.rating ?? '16+'),
      illustrationsEnabled: Boolean(row.illustrations_enabled),
      isFictionDisclaimer: Boolean(row.is_fiction_disclaimer),
      isFavorite: Boolean(row.is_favorite),
      coverUrl: row.cover_url ? String(row.cover_url) : undefined,
      visualStyleReferenceUrl: row.visual_style_reference_url
        ? String(row.visual_style_reference_url)
        : undefined,
      visualStyleNotes: String(row.visual_style_notes ?? DEFAULT_VISUAL_STYLE_GUIDE),
      currentStoryDate: String(row.current_story_date ?? 'Dia 1'),
      relationshipTimeline: String(row.relationship_timeline ?? ''),
      progressPercent: Number(row.progress_percent ?? 0),
      chapterCount: Number(row.chapter_count ?? 0),
      lastReadAt: row.last_read_at ? String(row.last_read_at) : null,
      lastChapterNumber: Number(row.last_chapter_number ?? 0),
      dedication: String(row.dedication ?? ''),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  // ===========================================================================
  // CHARACTERS (ISOLATED PER story_id)
  // ===========================================================================

  public listCharacters(userId: string, storyId: string): Character[] {
    const rows = this.db
      .prepare('SELECT * FROM characters WHERE story_id = ? AND user_id = ? ORDER BY created_at ASC')
      .all(storyId, userId) as Record<string, unknown>[];
    return rows.map((r) => this.mapCharacter(r));
  }

  public createCharacter(
    userId: string,
    storyId: string,
    input: Partial<Character> & { name: string }
  ): Character {
    if (!this.getStory(userId, storyId)) throw new Error('História não encontrada.');
    const id = uid();
    const ts = nowIso();
    const visualProfile: CharacterVisualProfile = {
      hair: input.visualProfile?.hair ?? '',
      eyeColor: input.visualProfile?.eyeColor ?? '',
      skinTone: input.visualProfile?.skinTone ?? '',
      faceShape: input.visualProfile?.faceShape ?? '',
      physicalTraits: input.visualProfile?.physicalTraits ?? '',
      signatureClothing: input.visualProfile?.signatureClothing ?? '',
      distinctiveElements: input.visualProfile?.distinctiveElements ?? '',
      referenceNotes: input.visualProfile?.referenceNotes ?? '',
    };
    this.db
      .prepare(
        `INSERT INTO characters (
          id, story_id, user_id, name, role, origin, age, profession, universe_source,
          public_context, fictional_adaptations, personality, backstory, family_relations,
          friendships, romantic_dynamics, hobbies_and_interests, goals, fears_and_flaws,
          current_state, visual_profile, portrait_url, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        storyId,
        userId,
        input.name.trim(),
        input.role ?? 'secundario',
        input.origin ?? 'original',
        input.age ?? '',
        input.profession ?? '',
        input.universeSource ?? '',
        input.publicContext ?? '',
        input.fictionalAdaptations ?? '',
        input.personality ?? '',
        input.backstory ?? '',
        input.familyRelations ?? '',
        input.friendships ?? '',
        input.romanticDynamics ?? '',
        input.hobbiesAndInterests ?? '',
        input.goals ?? '',
        input.fearsAndFlaws ?? '',
        input.currentState ?? '',
        JSON.stringify(visualProfile),
        input.portraitUrl ?? null,
        ts,
        ts
      );
    return this.getCharacter(userId, storyId, id)!;
  }

  public getCharacter(userId: string, storyId: string, characterId: string): Character | null {
    const row = this.db
      .prepare('SELECT * FROM characters WHERE id = ? AND story_id = ? AND user_id = ?')
      .get(characterId, storyId, userId) as Record<string, unknown> | undefined;
    return row ? this.mapCharacter(row) : null;
  }

  public updateCharacter(
    userId: string,
    storyId: string,
    characterId: string,
    patch: Partial<Character>
  ): Character {
    const current = this.getCharacter(userId, storyId, characterId);
    if (!current) throw new Error('Personagem não encontrado.');
    const ts = nowIso();
    const mergedVisual: CharacterVisualProfile = {
      ...current.visualProfile,
      ...(patch.visualProfile ?? {}),
    };
    this.db
      .prepare(
        `UPDATE characters SET
          name = ?, role = ?, origin = ?, age = ?, profession = ?, universe_source = ?,
          public_context = ?, fictional_adaptations = ?, personality = ?, backstory = ?,
          family_relations = ?, friendships = ?, romantic_dynamics = ?, hobbies_and_interests = ?,
          goals = ?, fears_and_flaws = ?, current_state = ?, visual_profile = ?, portrait_url = ?,
          updated_at = ?
         WHERE id = ? AND story_id = ? AND user_id = ?`
      )
      .run(
        patch.name ?? current.name,
        patch.role ?? current.role,
        patch.origin ?? current.origin,
        patch.age ?? current.age ?? '',
        patch.profession ?? current.profession ?? '',
        patch.universeSource ?? current.universeSource ?? '',
        patch.publicContext ?? current.publicContext ?? '',
        patch.fictionalAdaptations ?? current.fictionalAdaptations ?? '',
        patch.personality ?? current.personality,
        patch.backstory ?? current.backstory,
        patch.familyRelations ?? current.familyRelations,
        patch.friendships ?? current.friendships,
        patch.romanticDynamics ?? current.romanticDynamics,
        patch.hobbiesAndInterests ?? current.hobbiesAndInterests,
        patch.goals ?? current.goals,
        patch.fearsAndFlaws ?? current.fearsAndFlaws,
        patch.currentState ?? current.currentState,
        JSON.stringify(mergedVisual),
        patch.portraitUrl !== undefined ? patch.portraitUrl : current.portraitUrl ?? null,
        ts,
        characterId,
        storyId,
        userId
      );
    return this.getCharacter(userId, storyId, characterId)!;
  }

  public deleteCharacter(userId: string, storyId: string, characterId: string): void {
    this.db
      .prepare('DELETE FROM characters WHERE id = ? AND story_id = ? AND user_id = ?')
      .run(characterId, storyId, userId);
  }

  private mapCharacter(row: Record<string, unknown>): Character {
    const defaultVisual: CharacterVisualProfile = {
      hair: '',
      eyeColor: '',
      skinTone: '',
      faceShape: '',
      physicalTraits: '',
      signatureClothing: '',
      distinctiveElements: '',
    };
    return {
      id: String(row.id),
      storyId: String(row.story_id),
      name: String(row.name),
      role: row.role as Character['role'],
      origin: row.origin as Character['origin'],
      age: String(row.age ?? ''),
      profession: String(row.profession ?? ''),
      universeSource: String(row.universe_source ?? ''),
      publicContext: String(row.public_context ?? ''),
      fictionalAdaptations: String(row.fictional_adaptations ?? ''),
      personality: String(row.personality ?? ''),
      backstory: String(row.backstory ?? ''),
      familyRelations: String(row.family_relations ?? ''),
      friendships: String(row.friendships ?? ''),
      romanticDynamics: String(row.romantic_dynamics ?? ''),
      hobbiesAndInterests: String(row.hobbies_and_interests ?? ''),
      goals: String(row.goals ?? ''),
      fearsAndFlaws: String(row.fears_and_flaws ?? ''),
      currentState: String(row.current_state ?? ''),
      visualProfile: { ...defaultVisual, ...safeJsonParse<Partial<CharacterVisualProfile>>(row.visual_profile, {}) },
      portraitUrl: row.portrait_url ? String(row.portrait_url) : undefined,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  // ===========================================================================
  // CHAPTERS & VERSIONING (SAFE REWRITES + MEMORY INVALIDATION)
  // ===========================================================================

  public listChapters(userId: string, storyId: string, includeAllVersions = false): Chapter[] {
    const rows = this.db
      .prepare('SELECT * FROM chapters WHERE story_id = ? AND user_id = ? ORDER BY chapter_number ASC')
      .all(storyId, userId) as Record<string, unknown>[];

    return rows
      .map((row) => {
        const chapterId = String(row.id);
        const versionRows = this.db
          .prepare('SELECT * FROM chapter_versions WHERE chapter_id = ? ORDER BY version_number DESC')
          .all(chapterId) as Record<string, unknown>[];
        const versions = versionRows.map((v) => this.mapChapterVersion(v));
        const active =
          versions.find((v) => v.id === String(row.active_version_id)) ||
          versions.find((v) => v.isActive) ||
          versions[0];
        if (!active) return null;
        return {
          id: chapterId,
          storyId: String(row.story_id),
          chapterNumber: Number(row.chapter_number),
          activeVersionId: active.id,
          activeVersion: active,
          versionCount: versions.length,
          versions: includeAllVersions ? versions : undefined,
          createdAt: String(row.created_at),
          updatedAt: String(row.updated_at),
        } as Chapter;
      })
      .filter((c): c is Chapter => c !== null);
  }

  public getChapter(userId: string, storyId: string, chapterId: string): Chapter | null {
    const chapters = this.listChapters(userId, storyId, true);
    return chapters.find((c) => c.id === chapterId) || null;
  }

  public createChapter(
    userId: string,
    storyId: string,
    input: {
      title: string;
      content: string;
      status?: ChapterReviewStatus;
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
    }
  ): Chapter {
    if (!this.getStory(userId, storyId)) throw new Error('História não encontrada.');
    const maxRow = this.db
      .prepare('SELECT MAX(chapter_number) as max_num FROM chapters WHERE story_id = ?')
      .get(storyId) as { max_num: number | null };
    const nextNumber = (maxRow?.max_num ?? 0) + 1;
    const chapterId = uid();
    const versionId = uid();
    const ts = nowIso();

    this.db
      .prepare(
        'INSERT INTO chapters (id, story_id, user_id, chapter_number, active_version_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(chapterId, storyId, userId, nextNumber, versionId, ts, ts);

    this.db
      .prepare(
        `INSERT INTO chapter_versions (
          id, chapter_id, story_id, user_id, version_number, title, content, word_count,
          status, is_active, direction_kind, choice_prompt, illustration_suggestion, timeline_label,
          pov_role, pov_character_name, pov_person, is_extra_pov, revisits_previous_scene, extra_pov_suggestion,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        versionId,
        chapterId,
        storyId,
        userId,
        input.title.trim() || `Capítulo ${nextNumber}`,
        input.content,
        countWords(input.content),
        input.status ?? 'rascunho',
        input.directionKind ?? null,
        input.choicePrompt ? JSON.stringify(input.choicePrompt) : null,
        input.illustrationSuggestion ? JSON.stringify(input.illustrationSuggestion) : null,
        input.timelineLabel ?? null,
        input.povRole ?? null,
        input.povCharacterName ?? null,
        input.povPerson ?? null,
        input.isExtraPov || input.povRole === 'extra' ? 1 : 0,
        input.revisitsPreviousScene ? 1 : 0,
        input.extraPovSuggestion ? JSON.stringify(input.extraPovSuggestion) : null,
        ts,
        ts
      );

    this.db
      .prepare('UPDATE stories SET last_chapter_number = ?, last_read_at = ?, updated_at = ? WHERE id = ?')
      .run(nextNumber, ts, ts, storyId);

    return this.getChapter(userId, storyId, chapterId)!;
  }

  /**
   * Reescrita ou nova versão de um capítulo:
   * - Cria nova versão e torna-a ativa
   * - Preserva versões anteriores para recuperação
   * - Nunca duplica capítulos nem apaga outros capítulos
   * - Desativa fatos de memória/cronologia que existiam exclusivamente na versão substituída
   */
  public addChapterVersion(
    userId: string,
    storyId: string,
    chapterId: string,
    input: {
      title: string;
      content: string;
      status?: ChapterReviewStatus;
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
      /** Quando true (ex.: cena rápida/flashback anexado ao capítulo), preserva memórias da versão anterior em vez de invalidá-las */
      preservePreviousMemories?: boolean;
    }
  ): Chapter {
    const existing = this.getChapter(userId, storyId, chapterId);
    if (!existing) throw new Error('Capítulo não encontrado.');

    const previousActiveVersionId = existing.activeVersionId;
    const maxV = this.db
      .prepare('SELECT MAX(version_number) as max_v FROM chapter_versions WHERE chapter_id = ?')
      .get(chapterId) as { max_v: number | null };
    const nextVersionNumber = (maxV?.max_v ?? 0) + 1;
    const newVersionId = uid();
    const ts = nowIso();

    this.db.prepare('UPDATE chapter_versions SET is_active = 0 WHERE chapter_id = ?').run(chapterId);

    // Desativar fatos de memória e eventos de cronologia ligados exclusivamente à versão substituída
    // (exceto quando estamos apenas anexando uma cena rápida/flashback preservando o texto anterior)
    if (!input.preservePreviousMemories) {
      this.db
        .prepare(
          'UPDATE story_memory_entries SET is_active = 0, updated_at = ? WHERE story_id = ? AND source_chapter_version_id = ?'
        )
        .run(ts, storyId, previousActiveVersionId);
      this.db
        .prepare(
          'UPDATE timeline_events SET is_active = 0 WHERE story_id = ? AND source_chapter_version_id = ?'
        )
        .run(storyId, previousActiveVersionId);
    }

    const prevV = existing.activeVersion;
    const resolvedRole = input.povRole ?? prevV.povRole ?? null;
    const resolvedIsExtra =
      input.isExtraPov !== undefined
        ? input.isExtraPov
        : resolvedRole === 'extra' || Boolean(prevV.isExtraPov);
    const resolvedRevisits =
      input.revisitsPreviousScene !== undefined
        ? input.revisitsPreviousScene
        : Boolean(prevV.revisitsPreviousScene);
    const resolvedExtraSuggestion =
      input.extraPovSuggestion !== undefined
        ? input.extraPovSuggestion
        : prevV.extraPovSuggestion ?? null;

    this.db
      .prepare(
        `INSERT INTO chapter_versions (
          id, chapter_id, story_id, user_id, version_number, title, content, word_count,
          status, is_active, rewrite_instruction, direction_kind, choice_prompt, illustration_suggestion,
          timeline_label, pov_role, pov_character_name, pov_person, is_extra_pov,
          revisits_previous_scene, extra_pov_suggestion, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        newVersionId,
        chapterId,
        storyId,
        userId,
        nextVersionNumber,
        input.title.trim() || prevV.title,
        input.content,
        countWords(input.content),
        input.status ?? 'rascunho',
        input.rewriteInstruction ?? null,
        input.directionKind ?? null,
        input.choicePrompt ? JSON.stringify(input.choicePrompt) : null,
        input.illustrationSuggestion ? JSON.stringify(input.illustrationSuggestion) : null,
        input.timelineLabel ?? prevV.timelineLabel ?? null,
        resolvedRole,
        input.povCharacterName ?? prevV.povCharacterName ?? null,
        input.povPerson ?? prevV.povPerson ?? null,
        resolvedIsExtra ? 1 : 0,
        resolvedRevisits ? 1 : 0,
        resolvedExtraSuggestion ? JSON.stringify(resolvedExtraSuggestion) : null,
        ts,
        ts
      );

    this.db
      .prepare('UPDATE chapters SET active_version_id = ?, updated_at = ? WHERE id = ?')
      .run(newVersionId, ts, chapterId);
    this.db.prepare('UPDATE stories SET updated_at = ? WHERE id = ?').run(ts, storyId);

    return this.getChapter(userId, storyId, chapterId)!;
  }

  public activateChapterVersion(
    userId: string,
    storyId: string,
    chapterId: string,
    versionId: string
  ): Chapter {
    const existing = this.getChapter(userId, storyId, chapterId);
    if (!existing) throw new Error('Capítulo não encontrado.');
    const target = existing.versions?.find((v) => v.id === versionId);
    if (!target) throw new Error('Versão do capítulo não encontrada.');

    const previousActiveId = existing.activeVersionId;
    const ts = nowIso();

    this.db.prepare('UPDATE chapter_versions SET is_active = 0 WHERE chapter_id = ?').run(chapterId);
    this.db.prepare('UPDATE chapter_versions SET is_active = 1, updated_at = ? WHERE id = ?').run(ts, versionId);
    this.db
      .prepare('UPDATE chapters SET active_version_id = ?, updated_at = ? WHERE id = ?')
      .run(versionId, ts, chapterId);

    // Sincronizar continuidade: desativa fatos da versão anterior e reativa fatos da versão restaurada
    if (previousActiveId !== versionId) {
      this.db
        .prepare(
          'UPDATE story_memory_entries SET is_active = 0, updated_at = ? WHERE story_id = ? AND source_chapter_version_id = ?'
        )
        .run(ts, storyId, previousActiveId);
      this.db
        .prepare(
          'UPDATE timeline_events SET is_active = 0 WHERE story_id = ? AND source_chapter_version_id = ?'
        )
        .run(storyId, previousActiveId);
      this.db
        .prepare(
          'UPDATE story_memory_entries SET is_active = 1, updated_at = ? WHERE story_id = ? AND source_chapter_version_id = ?'
        )
        .run(ts, storyId, versionId);
      this.db
        .prepare(
          'UPDATE timeline_events SET is_active = 1 WHERE story_id = ? AND source_chapter_version_id = ?'
        )
        .run(storyId, versionId);
    }

    return this.getChapter(userId, storyId, chapterId)!;
  }

  public updateChapterVersionMeta(
    userId: string,
    storyId: string,
    chapterId: string,
    versionId: string,
    patch: {
      title?: string;
      content?: string;
      status?: ChapterReviewStatus;
      choicePrompt?: InteractiveChoicePrompt | null;
      illustrationSuggestion?: IllustrationSuggestion | null;
      extraPovSuggestion?: ExtraPovSuggestion | null;
    }
  ): Chapter {
    const existing = this.getChapter(userId, storyId, chapterId);
    if (!existing) throw new Error('Capítulo não encontrado.');
    const target = existing.versions?.find((v) => v.id === versionId);
    if (!target) throw new Error('Versão não encontrada.');

    const nextContent = patch.content ?? target.content;
    const ts = nowIso();
    this.db
      .prepare(
        `UPDATE chapter_versions
         SET title = ?, content = ?, word_count = ?, status = ?, choice_prompt = ?, illustration_suggestion = ?, extra_pov_suggestion = ?, updated_at = ?
         WHERE id = ? AND chapter_id = ? AND story_id = ?`
      )
      .run(
        patch.title ?? target.title,
        nextContent,
        countWords(nextContent),
        patch.status ?? target.status,
        patch.choicePrompt !== undefined
          ? patch.choicePrompt
            ? JSON.stringify(patch.choicePrompt)
            : null
          : target.choicePrompt
            ? JSON.stringify(target.choicePrompt)
            : null,
        patch.illustrationSuggestion !== undefined
          ? patch.illustrationSuggestion
            ? JSON.stringify(patch.illustrationSuggestion)
            : null
          : target.illustrationSuggestion
            ? JSON.stringify(target.illustrationSuggestion)
            : null,
        patch.extraPovSuggestion !== undefined
          ? patch.extraPovSuggestion
            ? JSON.stringify(patch.extraPovSuggestion)
            : null
          : target.extraPovSuggestion
            ? JSON.stringify(target.extraPovSuggestion)
            : null,
        ts,
        versionId,
        chapterId,
        storyId
      );
    this.db.prepare('UPDATE chapters SET updated_at = ? WHERE id = ?').run(ts, chapterId);
    this.db.prepare('UPDATE stories SET updated_at = ? WHERE id = ?').run(ts, storyId);
    return this.getChapter(userId, storyId, chapterId)!;
  }

  public deleteChapter(userId: string, storyId: string, chapterId: string): void {
    const existing = this.getChapter(userId, storyId, chapterId);
    if (!existing) return;
    const versionIds = (existing.versions ?? []).map((v) => v.id);
    for (const vid of versionIds) {
      this.db
        .prepare('UPDATE story_memory_entries SET is_active = 0 WHERE story_id = ? AND source_chapter_version_id = ?')
        .run(storyId, vid);
      this.db
        .prepare('UPDATE timeline_events SET is_active = 0 WHERE story_id = ? AND source_chapter_version_id = ?')
        .run(storyId, vid);
    }
    this.db
      .prepare('DELETE FROM chapters WHERE id = ? AND story_id = ? AND user_id = ?')
      .run(chapterId, storyId, userId);

    // Renumerar capítulos restantes mantendo ordem contínua
    const remaining = this.db
      .prepare('SELECT id FROM chapters WHERE story_id = ? ORDER BY chapter_number ASC')
      .all(storyId) as Array<{ id: string }>;
    remaining.forEach((row, idx) => {
      this.db.prepare('UPDATE chapters SET chapter_number = ? WHERE id = ?').run(idx + 1, row.id);
    });
  }

  private mapChapterVersion(row: Record<string, unknown>): ChapterVersion {
    return {
      id: String(row.id),
      chapterId: String(row.chapter_id),
      storyId: String(row.story_id),
      versionNumber: Number(row.version_number),
      title: String(row.title),
      content: String(row.content),
      wordCount: Number(row.word_count ?? 0),
      status: row.status as ChapterReviewStatus,
      isActive: Boolean(row.is_active),
      rewriteInstruction: row.rewrite_instruction ? String(row.rewrite_instruction) : undefined,
      directionKind: row.direction_kind ? (row.direction_kind as DirectionKind) : undefined,
      choicePrompt: safeJsonParse<InteractiveChoicePrompt | null>(row.choice_prompt, null),
      illustrationSuggestion: safeJsonParse<IllustrationSuggestion | null>(
        row.illustration_suggestion,
        null
      ),
      timelineLabel: row.timeline_label ? String(row.timeline_label) : undefined,
      povRole: row.pov_role ? (row.pov_role as ChapterPovRole) : undefined,
      povCharacterName: row.pov_character_name ? String(row.pov_character_name) : undefined,
      povPerson: row.pov_person ? (row.pov_person as ChapterPovPerson) : undefined,
      isExtraPov: Boolean(row.is_extra_pov),
      revisitsPreviousScene: Boolean(row.revisits_previous_scene),
      extraPovSuggestion: safeJsonParse<ExtraPovSuggestion | null>(
        row.extra_pov_suggestion,
        null
      ),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  // ===========================================================================
  // STORY NOTEBOOK: MEMORIES, TIMELINE, PROJECTS, SUBPLOTS
  // ===========================================================================

  public listMemories(userId: string, storyId: string, activeOnly = true): StoryMemoryEntry[] {
    const sql = activeOnly
      ? 'SELECT * FROM story_memory_entries WHERE story_id = ? AND user_id = ? AND is_active = 1 ORDER BY created_at DESC'
      : 'SELECT * FROM story_memory_entries WHERE story_id = ? AND user_id = ? ORDER BY created_at DESC';
    const rows = this.db.prepare(sql).all(storyId, userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      storyId: String(r.story_id),
      layer: r.layer as MemoryLayer,
      category: r.category as MemoryCategory,
      title: String(r.title),
      content: String(r.content),
      importance: r.importance as StoryMemoryEntry['importance'],
      sourceChapterVersionId: r.source_chapter_version_id ? String(r.source_chapter_version_id) : null,
      isActive: Boolean(r.is_active),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  public addMemory(
    userId: string,
    storyId: string,
    input: {
      layer: MemoryLayer;
      category: MemoryCategory;
      title: string;
      content: string;
      importance?: StoryMemoryEntry['importance'];
      sourceChapterVersionId?: string | null;
    }
  ): StoryMemoryEntry {
    const id = uid();
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO story_memory_entries (id, story_id, user_id, layer, category, title, content, importance, source_chapter_version_id, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(
        id,
        storyId,
        userId,
        input.layer,
        input.category,
        input.title.trim(),
        input.content.trim(),
        input.importance ?? 'media',
        input.sourceChapterVersionId ?? null,
        ts,
        ts
      );
    return this.listMemories(userId, storyId, false).find((m) => m.id === id)!;
  }

  public deleteMemory(userId: string, storyId: string, memoryId: string): void {
    this.db
      .prepare('DELETE FROM story_memory_entries WHERE id = ? AND story_id = ? AND user_id = ?')
      .run(memoryId, storyId, userId);
  }

  public listTimeline(userId: string, storyId: string, activeOnly = true): TimelineEvent[] {
    const sql = activeOnly
      ? 'SELECT * FROM timeline_events WHERE story_id = ? AND user_id = ? AND is_active = 1 ORDER BY order_index ASC, created_at ASC'
      : 'SELECT * FROM timeline_events WHERE story_id = ? AND user_id = ? ORDER BY order_index ASC, created_at ASC';
    const rows = this.db.prepare(sql).all(storyId, userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      storyId: String(r.story_id),
      orderIndex: Number(r.order_index),
      storyDateLabel: String(r.story_date_label),
      timeOfDay: String(r.time_of_day ?? ''),
      elapsedSincePrevious: String(r.elapsed_since_previous ?? ''),
      title: String(r.title),
      description: String(r.description),
      characterAgesSnapshot: String(r.character_ages_snapshot ?? ''),
      sourceChapterVersionId: r.source_chapter_version_id ? String(r.source_chapter_version_id) : null,
      isActive: Boolean(r.is_active),
      createdAt: String(r.created_at),
    }));
  }

  public addTimelineEvent(
    userId: string,
    storyId: string,
    input: Omit<TimelineEvent, 'id' | 'storyId' | 'orderIndex' | 'isActive' | 'createdAt'>
  ): TimelineEvent {
    const maxRow = this.db
      .prepare('SELECT MAX(order_index) as max_idx FROM timeline_events WHERE story_id = ?')
      .get(storyId) as { max_idx: number | null };
    const id = uid();
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO timeline_events (id, story_id, user_id, order_index, story_date_label, time_of_day, elapsed_since_previous, title, description, character_ages_snapshot, source_chapter_version_id, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        id,
        storyId,
        userId,
        (maxRow?.max_idx ?? 0) + 1,
        input.storyDateLabel,
        input.timeOfDay ?? '',
        input.elapsedSincePrevious ?? '',
        input.title,
        input.description,
        input.characterAgesSnapshot ?? '',
        input.sourceChapterVersionId ?? null,
        ts
      );
    this.db
      .prepare('UPDATE stories SET current_story_date = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(input.storyDateLabel, ts, storyId, userId);
    return this.listTimeline(userId, storyId, false).find((t) => t.id === id)!;
  }

  public listProjects(userId: string, storyId: string): StoryProjectStage[] {
    const rows = this.db
      .prepare('SELECT * FROM story_project_stages WHERE story_id = ? AND user_id = ? ORDER BY updated_at DESC')
      .all(storyId, userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      storyId: String(r.story_id),
      ownerCharacterName: String(r.owner_character_name),
      projectTitle: String(r.project_title),
      domain: String(r.domain),
      currentStage: String(r.current_stage),
      completedMilestones: safeJsonParse<string[]>(r.completed_milestones, []),
      remainingMilestones: safeJsonParse<string[]>(r.remaining_milestones, []),
      expectedDurationLabel: String(r.expected_duration_label ?? ''),
      lastUpdatedStoryDate: String(r.last_updated_story_date ?? ''),
      updatedAt: String(r.updated_at),
    }));
  }

  public upsertProject(
    userId: string,
    storyId: string,
    input: Omit<StoryProjectStage, 'id' | 'storyId' | 'updatedAt'> & { id?: string }
  ): StoryProjectStage {
    const id = input.id || uid();
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO story_project_stages (id, story_id, user_id, owner_character_name, project_title, domain, current_stage, completed_milestones, remaining_milestones, expected_duration_label, last_updated_story_date, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           owner_character_name = excluded.owner_character_name,
           project_title = excluded.project_title,
           domain = excluded.domain,
           current_stage = excluded.current_stage,
           completed_milestones = excluded.completed_milestones,
           remaining_milestones = excluded.remaining_milestones,
           expected_duration_label = excluded.expected_duration_label,
           last_updated_story_date = excluded.last_updated_story_date,
           updated_at = excluded.updated_at`
      )
      .run(
        id,
        storyId,
        userId,
        input.ownerCharacterName,
        input.projectTitle,
        input.domain || 'profissao',
        input.currentStage,
        JSON.stringify(input.completedMilestones ?? []),
        JSON.stringify(input.remainingMilestones ?? []),
        input.expectedDurationLabel ?? '',
        input.lastUpdatedStoryDate ?? '',
        ts
      );
    return this.listProjects(userId, storyId).find((p) => p.id === id)!;
  }

  public listSubplots(userId: string, storyId: string): Subplot[] {
    const rows = this.db
      .prepare('SELECT * FROM subplots WHERE story_id = ? AND user_id = ? ORDER BY updated_at DESC')
      .all(storyId, userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      storyId: String(r.story_id),
      dimension: r.dimension as Subplot['dimension'],
      title: String(r.title),
      involvedCharacters: safeJsonParse<string[]>(r.involved_characters, []),
      status: r.status as Subplot['status'],
      summary: String(r.summary ?? ''),
      lastMentionedChapter:
        r.last_mentioned_chapter !== null && r.last_mentioned_chapter !== undefined
          ? Number(r.last_mentioned_chapter)
          : undefined,
      updatedAt: String(r.updated_at),
    }));
  }

  public upsertSubplot(
    userId: string,
    storyId: string,
    input: Omit<Subplot, 'id' | 'storyId' | 'updatedAt'> & { id?: string }
  ): Subplot {
    const id = input.id || uid();
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO subplots (id, story_id, user_id, dimension, title, involved_characters, status, summary, last_mentioned_chapter, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           dimension = excluded.dimension,
           title = excluded.title,
           involved_characters = excluded.involved_characters,
           status = excluded.status,
           summary = excluded.summary,
           last_mentioned_chapter = excluded.last_mentioned_chapter,
           updated_at = excluded.updated_at`
      )
      .run(
        id,
        storyId,
        userId,
        input.dimension,
        input.title,
        JSON.stringify(input.involvedCharacters ?? []),
        input.status ?? 'ativa',
        input.summary ?? '',
        input.lastMentionedChapter ?? null,
        ts
      );
    return this.listSubplots(userId, storyId).find((s) => s.id === id)!;
  }

  public deleteSubplot(userId: string, storyId: string, subplotId: string): void {
    this.db
      .prepare('DELETE FROM subplots WHERE id = ? AND story_id = ? AND user_id = ?')
      .run(subplotId, storyId, userId);
  }

  // ===========================================================================
  // ILLUSTRATIONS & GALLERY
  // ===========================================================================

  public listIllustrations(userId: string, storyId: string): Illustration[] {
    const rows = this.db
      .prepare('SELECT * FROM illustrations WHERE story_id = ? AND user_id = ? ORDER BY created_at DESC')
      .all(storyId, userId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      storyId: String(r.story_id),
      chapterId: r.chapter_id ? String(r.chapter_id) : null,
      characterId: r.character_id ? String(r.character_id) : null,
      type: r.type as Illustration['type'],
      title: String(r.title),
      promptUsed: String(r.prompt_used ?? ''),
      styleProfile: String(r.style_profile ?? ''),
      characterVisualSnapshot: String(r.character_visual_snapshot ?? ''),
      imageUrl: String(r.image_url),
      isCover: Boolean(r.is_cover),
      createdAt: String(r.created_at),
    }));
  }

  public addIllustration(
    userId: string,
    storyId: string,
    input: Omit<Illustration, 'id' | 'storyId' | 'createdAt'>
  ): Illustration {
    const id = uid();
    const ts = nowIso();
    if (input.isCover) {
      this.db.prepare('UPDATE illustrations SET is_cover = 0 WHERE story_id = ?').run(storyId);
      this.db
        .prepare('UPDATE stories SET cover_url = ?, updated_at = ? WHERE id = ? AND user_id = ?')
        .run(input.imageUrl, ts, storyId, userId);
    }
    this.db
      .prepare(
        `INSERT INTO illustrations (id, story_id, user_id, chapter_id, character_id, type, title, prompt_used, style_profile, character_visual_snapshot, image_url, is_cover, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        storyId,
        userId,
        input.chapterId ?? null,
        input.characterId ?? null,
        input.type,
        input.title,
        input.promptUsed,
        input.styleProfile,
        input.characterVisualSnapshot,
        input.imageUrl,
        input.isCover ? 1 : 0,
        ts
      );
    if (input.characterId && input.type === 'retrato') {
      this.db
        .prepare('UPDATE characters SET portrait_url = ?, updated_at = ? WHERE id = ? AND story_id = ?')
        .run(input.imageUrl, ts, input.characterId, storyId);
    }
    return this.listIllustrations(userId, storyId).find((i) => i.id === id)!;
  }

  public setStoryCoverFromIllustration(userId: string, storyId: string, illustrationId: string): void {
    const list = this.listIllustrations(userId, storyId);
    const target = list.find((i) => i.id === illustrationId);
    if (!target) throw new Error('Ilustração não encontrada.');
    const ts = nowIso();
    this.db.prepare('UPDATE illustrations SET is_cover = 0 WHERE story_id = ?').run(storyId);
    this.db.prepare('UPDATE illustrations SET is_cover = 1 WHERE id = ?').run(illustrationId);
    this.db
      .prepare('UPDATE stories SET cover_url = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .run(target.imageUrl, ts, storyId, userId);
  }

  public deleteIllustration(userId: string, storyId: string, illustrationId: string): void {
    this.db
      .prepare('DELETE FROM illustrations WHERE id = ? AND story_id = ? AND user_id = ?')
      .run(illustrationId, storyId, userId);
  }

  // ===========================================================================
  // AI USAGE & GENERATION JOBS (INTERRUPTION RECOVERY)
  // ===========================================================================

  public logAIUsage(
    userId: string,
    entry: {
      storyId?: string | null;
      provider: string;
      model: string;
      operation: string;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      status: string;
    }
  ): void {
    this.db
      .prepare(
        `INSERT INTO ai_usage_logs (id, user_id, story_id, provider, model, operation, prompt_tokens, completion_tokens, total_tokens, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        uid(),
        userId,
        entry.storyId ?? null,
        entry.provider,
        entry.model,
        entry.operation,
        entry.promptTokens,
        entry.completionTokens,
        entry.totalTokens,
        entry.status,
        nowIso()
      );
  }

  public getAIUsageSummary(userId: string): AIUsageSummary {
    const agg = this.db
      .prepare(
        `SELECT COUNT(*) as total_calls, COALESCE(SUM(prompt_tokens), 0) as pt, COALESCE(SUM(completion_tokens), 0) as ct, COALESCE(SUM(total_tokens), 0) as tt
         FROM ai_usage_logs WHERE user_id = ?`
      )
      .get(userId) as Record<string, unknown>;
    const recent = this.db
      .prepare('SELECT * FROM ai_usage_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(userId) as Record<string, unknown>[];
    return {
      totalCalls: Number(agg?.total_calls ?? 0),
      totalPromptTokens: Number(agg?.pt ?? 0),
      totalCompletionTokens: Number(agg?.ct ?? 0),
      totalTokens: Number(agg?.tt ?? 0),
      recentLogs: recent.map((r) => ({
        id: String(r.id),
        storyId: r.story_id ? String(r.story_id) : null,
        provider: String(r.provider),
        model: String(r.model),
        operation: String(r.operation),
        promptTokens: Number(r.prompt_tokens),
        completionTokens: Number(r.completion_tokens),
        totalTokens: Number(r.total_tokens),
        status: String(r.status),
        createdAt: String(r.created_at),
      })),
    };
  }

  public createGenerationJob(
    userId: string,
    storyId: string,
    operation: string,
    promptSummary: string,
    chapterId?: string | null,
    options?: {
      status?: GenerationJob['status'];
      inputPayload?: string | null;
      storyTitle?: string | null;
      idempotencyKey?: string | null;
    }
  ): GenerationJob {
    const id = uid();
    const ts = nowIso();
    const status = options?.status || 'running';
    this.db
      .prepare(
        `INSERT INTO generation_jobs (
          id, user_id, story_id, chapter_id, operation, status, prompt_summary,
          input_payload, story_title, idempotency_key, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        userId,
        storyId,
        chapterId ?? null,
        operation,
        status,
        promptSummary,
        options?.inputPayload ?? null,
        options?.storyTitle ?? null,
        options?.idempotencyKey ?? null,
        ts,
        ts
      );
    return this.getGenerationJob(userId, id)!;
  }

  public updateGenerationJob(
    userId: string,
    jobId: string,
    patch: {
      status: GenerationJob['status'];
      partialOutput?: string | null;
      errorMessage?: string | null;
      chapterId?: string | null;
      resultChapterId?: string | null;
      resultChapterNumber?: number | null;
    }
  ): void {
    this.db
      .prepare(
        `UPDATE generation_jobs
         SET status = ?,
             partial_output = COALESCE(?, partial_output),
             error_message = ?,
             chapter_id = COALESCE(?, chapter_id),
             result_chapter_id = COALESCE(?, result_chapter_id),
             result_chapter_number = COALESCE(?, result_chapter_number),
             updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .run(
        patch.status,
        patch.partialOutput ?? null,
        patch.errorMessage ?? null,
        patch.chapterId ?? null,
        patch.resultChapterId ?? null,
        patch.resultChapterNumber ?? null,
        nowIso(),
        jobId,
        userId
      );
  }

  private mapGenerationJob(r: Record<string, unknown>): GenerationJob {
    return {
      id: String(r.id),
      storyId: String(r.story_id),
      storyTitle: r.story_title ? String(r.story_title) : null,
      chapterId: r.chapter_id ? String(r.chapter_id) : null,
      resultChapterId: r.result_chapter_id ? String(r.result_chapter_id) : null,
      resultChapterNumber:
        r.result_chapter_number !== null && r.result_chapter_number !== undefined
          ? Number(r.result_chapter_number)
          : null,
      operation: String(r.operation),
      status: r.status as GenerationJob['status'],
      promptSummary: String(r.prompt_summary),
      inputPayload: r.input_payload ? String(r.input_payload) : null,
      idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
      partialOutput: r.partial_output ? String(r.partial_output) : null,
      errorMessage: r.error_message ? String(r.error_message) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  public getGenerationJob(userId: string, jobId: string): GenerationJob | null {
    const r = this.db
      .prepare('SELECT * FROM generation_jobs WHERE id = ? AND user_id = ?')
      .get(jobId, userId) as Record<string, unknown> | undefined;
    if (!r) return null;
    return this.mapGenerationJob(r);
  }

  /**
   * Expira automaticamente jobs presos em queued/running sem atualização há mais de maxAgeMs (padrão 3 min),
   * impedindo que uma conexão travada bloqueie a história indefinidamente.
   */
  public expireStaleGenerationJobs(maxAgeMs = 180_000): number {
    const cutoffIso = new Date(Date.now() - maxAgeMs).toISOString();
    const ts = nowIso();
    const res = this.db
      .prepare(
        `UPDATE generation_jobs
         SET status = 'failed',
             error_message = COALESCE(error_message, 'A geração expirou por demora excessiva do servidor de IA. Toque em Tentar novamente.'),
             updated_at = ?
         WHERE status IN ('queued', 'running') AND updated_at < ?`
      )
      .run(ts, cutoffIso);
    return Number(res.changes || 0);
  }

  public findActiveGenerationJobForStory(userId: string, storyId: string): GenerationJob | null {
    this.expireStaleGenerationJobs();
    const r = this.db
      .prepare(
        `SELECT * FROM generation_jobs
         WHERE user_id = ? AND story_id = ? AND status IN ('queued', 'running')
           AND (operation LIKE 'generate_chapter%' OR operation LIKE 'quick_scene%' OR operation LIKE 'rewrite_chapter%')
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(userId, storyId) as Record<string, unknown> | undefined;
    return r ? this.mapGenerationJob(r) : null;
  }

  public findGenerationJobByIdempotencyKey(
    userId: string,
    storyId: string,
    idempotencyKey: string
  ): GenerationJob | null {
    const r = this.db
      .prepare(
        `SELECT * FROM generation_jobs
         WHERE user_id = ? AND story_id = ? AND idempotency_key = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(userId, storyId, idempotencyKey) as Record<string, unknown> | undefined;
    return r ? this.mapGenerationJob(r) : null;
  }

  public listStoryGenerationJobs(userId: string, storyId: string, limit = 10): GenerationJob[] {
    this.expireStaleGenerationJobs();
    const rows = this.db
      .prepare(
        `SELECT * FROM generation_jobs
         WHERE user_id = ? AND story_id = ?
           AND (operation LIKE 'generate_chapter%' OR operation LIKE 'quick_scene%' OR operation LIKE 'rewrite_chapter%')
         ORDER BY created_at DESC LIMIT ?`
      )
      .all(userId, storyId, limit) as Record<string, unknown>[];
    return rows.map((r) => this.mapGenerationJob(r));
  }

  public listActiveAndRecentGenerationJobs(userId: string, limit = 15): GenerationJob[] {
    this.expireStaleGenerationJobs();
    const rows = this.db
      .prepare(
        `SELECT * FROM generation_jobs
         WHERE user_id = ?
           AND (operation LIKE 'generate_chapter%' OR operation LIKE 'quick_scene%' OR operation LIKE 'rewrite_chapter%')
         ORDER BY updated_at DESC LIMIT ?`
      )
      .all(userId, limit) as Record<string, unknown>[];
    return rows.map((r) => this.mapGenerationJob(r));
  }

  public recoverStaleRunningJobs(): number {
    const ts = nowIso();
    const res = this.db
      .prepare(
        `UPDATE generation_jobs
         SET status = 'failed',
             error_message = COALESCE(error_message, 'A geração foi interrompida por reinício do servidor. Toque em Tentar novamente.'),
             updated_at = ?
         WHERE status IN ('queued', 'running')`
      )
      .run(ts);
    return Number(res.changes || 0);
  }

  public listInterruptedJobs(userId: string): GenerationJob[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM generation_jobs WHERE user_id = ? AND status IN ('interrupted', 'failed', 'running', 'queued') ORDER BY updated_at DESC LIMIT 20`
      )
      .all(userId) as Record<string, unknown>[];
    return rows.map((r) => this.mapGenerationJob(r));
  }

  // ===========================================================================
  // FULL USER DATA BACKUP EXPORT / IMPORT
  // ===========================================================================

  public exportUserBackup(userId: string): Record<string, unknown> {
    const user = this.getUserById(userId);
    const literaryProfile = this.getLiteraryProfile(userId);
    const contentLimits = this.getContentLimits(userId);
    const stories = this.listStories(userId).map((s) => this.getStoryDetail(userId, s.id));
    return {
      schemaVersion: '1.0',
      exportedAt: nowIso(),
      user: user ? { displayName: user.displayName, theme: user.theme, fontScale: user.fontScale } : null,
      literaryProfile,
      contentLimits,
      stories,
    };
  }

  public importUserBackup(
    userId: string,
    backup: {
      user?: { displayName?: string; theme?: 'light' | 'dark'; fontScale?: number } | null;
      literaryProfile?: Partial<LiteraryProfile>;
      contentLimits?: Partial<ContentLimits>;
      stories?: StoryDetail[];
    }
  ): { restoredStories: number } {
    if (backup.user) {
      this.updateUserPreferences(userId, {
        displayName: backup.user.displayName,
        theme: backup.user.theme,
        fontScale: backup.user.fontScale,
      });
    }
    if (backup.literaryProfile) {
      this.updateLiteraryProfile(userId, backup.literaryProfile);
    }
    if (backup.contentLimits) {
      this.updateContentLimits(userId, backup.contentLimits);
    }

    let restoredStories = 0;
    const stories = Array.isArray(backup.stories) ? backup.stories : [];
    for (const s of stories) {
      if (!s?.id || !s?.title) continue;
      const exists = this.db
        .prepare('SELECT id FROM stories WHERE id = ? AND user_id = ?')
        .get(s.id, userId);
      if (exists) continue;

      this.db
        .prepare(
          `INSERT INTO stories (
            id, user_id, title, subtitle, author_name, modality, universe_name, universe_era,
            genre, romance_subgenre, premise, status, pacing, pov, rating, illustrations_enabled,
            is_fiction_disclaimer, is_favorite, cover_url, visual_style_reference_url, visual_style_notes,
            current_story_date, relationship_timeline, progress_percent, last_read_at, last_chapter_number,
            dedication, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          s.id,
          userId,
          s.title,
          s.subtitle ?? '',
          s.authorName ?? '',
          s.modality || 'original',
          s.universeName ?? 'Universo Original',
          s.universeEra ?? '',
          s.genre ?? 'Romance',
          s.romanceSubgenre ?? 'Slow burn',
          s.premise ?? '',
          s.status ?? 'em_desenvolvimento',
          s.pacing ?? 'lento_detalhado',
          s.pov ?? 'terceira_pessoa_limitada',
          s.rating ?? '16+',
          s.illustrationsEnabled === false ? 0 : 1,
          s.isFictionDisclaimer ? 1 : 0,
          s.isFavorite ? 1 : 0,
          s.coverUrl ?? null,
          s.visualStyleReferenceUrl ?? null,
          s.visualStyleNotes || DEFAULT_VISUAL_STYLE_GUIDE,
          s.currentStoryDate ?? 'Dia 1',
          s.relationshipTimeline ?? '',
          s.progressPercent ?? 0,
          s.lastReadAt ?? nowIso(),
          s.lastChapterNumber ?? 0,
          s.dedication ?? '',
          s.createdAt || nowIso(),
          s.updatedAt || nowIso()
        );

      for (const c of s.characters || []) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO characters (
              id, story_id, user_id, name, role, origin, age, profession, universe_source,
              public_context, fictional_adaptations, personality, backstory, family_relations,
              friendships, romantic_dynamics, hobbies_and_interests, goals, fears_and_flaws,
              current_state, visual_profile, portrait_url, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            c.id || uid(),
            s.id,
            userId,
            c.name,
            c.role || 'secundario',
            c.origin || 'original',
            c.age ?? '',
            c.profession ?? '',
            c.universeSource ?? '',
            c.publicContext ?? '',
            c.fictionalAdaptations ?? '',
            c.personality ?? '',
            c.backstory ?? '',
            c.familyRelations ?? '',
            c.friendships ?? '',
            c.romanticDynamics ?? '',
            c.hobbiesAndInterests ?? '',
            c.goals ?? '',
            c.fearsAndFlaws ?? '',
            c.currentState ?? '',
            JSON.stringify(c.visualProfile || {}),
            c.portraitUrl ?? null,
            c.createdAt || nowIso(),
            c.updatedAt || nowIso()
          );
      }

      for (const ch of s.chapters || []) {
        this.db
          .prepare(
            'INSERT OR IGNORE INTO chapters (id, story_id, user_id, chapter_number, active_version_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
          )
          .run(
            ch.id,
            s.id,
            userId,
            ch.chapterNumber,
            ch.activeVersionId,
            ch.createdAt || nowIso(),
            ch.updatedAt || nowIso()
          );

        const versions = ch.versions?.length ? ch.versions : ch.activeVersion ? [ch.activeVersion] : [];
        for (const v of versions) {
          this.db
            .prepare(
              `INSERT OR IGNORE INTO chapter_versions (
                id, chapter_id, story_id, user_id, version_number, title, content, word_count,
                status, is_active, rewrite_instruction, direction_kind, choice_prompt,
                illustration_suggestion, timeline_label, pov_role, pov_character_name, pov_person,
                is_extra_pov, revisits_previous_scene, extra_pov_suggestion, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              v.id,
              ch.id,
              s.id,
              userId,
              v.versionNumber,
              v.title,
              v.content,
              v.wordCount ?? countWords(v.content),
              v.status || 'rascunho',
              v.isActive ? 1 : 0,
              v.rewriteInstruction ?? null,
              v.directionKind ?? null,
              v.choicePrompt ? JSON.stringify(v.choicePrompt) : null,
              v.illustrationSuggestion ? JSON.stringify(v.illustrationSuggestion) : null,
              v.timelineLabel ?? null,
              v.povRole ?? null,
              v.povCharacterName ?? null,
              v.povPerson ?? null,
              v.isExtraPov || v.povRole === 'extra' ? 1 : 0,
              v.revisitsPreviousScene ? 1 : 0,
              v.extraPovSuggestion ? JSON.stringify(v.extraPovSuggestion) : null,
              v.createdAt || nowIso(),
              v.updatedAt || nowIso()
            );
        }
      }

      for (const m of s.memories || []) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO story_memory_entries (
              id, story_id, user_id, layer, category, title, content, importance,
              source_chapter_version_id, is_active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            m.id || uid(),
            s.id,
            userId,
            m.layer || 'criacao_original',
            m.category || 'acontecimento',
            m.title,
            m.content,
            m.importance || 'media',
            m.sourceChapterVersionId ?? null,
            m.isActive === false ? 0 : 1,
            m.createdAt || nowIso(),
            m.updatedAt || nowIso()
          );
      }

      for (const t of s.timeline || []) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO timeline_events (
              id, story_id, user_id, order_index, story_date_label, time_of_day,
              elapsed_since_previous, title, description, character_ages_snapshot,
              source_chapter_version_id, is_active, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            t.id || uid(),
            s.id,
            userId,
            t.orderIndex ?? 0,
            t.storyDateLabel,
            t.timeOfDay ?? '',
            t.elapsedSincePrevious ?? '',
            t.title,
            t.description ?? '',
            t.characterAgesSnapshot ?? '',
            t.sourceChapterVersionId ?? null,
            t.isActive === false ? 0 : 1,
            t.createdAt || nowIso()
          );
      }

      for (const p of s.projects || []) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO story_project_stages (
              id, story_id, user_id, owner_character_name, project_title, domain, current_stage,
              completed_milestones, remaining_milestones, expected_duration_label,
              last_updated_story_date, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            p.id || uid(),
            s.id,
            userId,
            p.ownerCharacterName,
            p.projectTitle,
            p.domain || 'profissao',
            p.currentStage,
            JSON.stringify(p.completedMilestones || []),
            JSON.stringify(p.remainingMilestones || []),
            p.expectedDurationLabel ?? '',
            p.lastUpdatedStoryDate ?? '',
            p.updatedAt || nowIso()
          );
      }

      for (const sub of s.subplots || []) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO subplots (
              id, story_id, user_id, dimension, title, involved_characters, status,
              summary, last_mentioned_chapter, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            sub.id || uid(),
            s.id,
            userId,
            sub.dimension || 'rotina',
            sub.title,
            JSON.stringify(sub.involvedCharacters || []),
            sub.status || 'ativa',
            sub.summary ?? '',
            sub.lastMentionedChapter ?? null,
            sub.updatedAt || nowIso()
          );
      }

      for (const ill of s.illustrations || []) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO illustrations (
              id, story_id, user_id, chapter_id, character_id, type, title, prompt_used,
              style_profile, character_visual_snapshot, image_url, is_cover, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            ill.id || uid(),
            s.id,
            userId,
            ill.chapterId ?? null,
            ill.characterId ?? null,
            ill.type || 'cena_importante',
            ill.title,
            ill.promptUsed ?? '',
            ill.styleProfile ?? '',
            ill.characterVisualSnapshot ?? '',
            ill.imageUrl,
            ill.isCover ? 1 : 0,
            ill.createdAt || nowIso()
          );
      }

      restoredStories++;
    }

    return { restoredStories };
  }
}

let singletonDb: FictionDatabase | null = null;

export function getDb(): FictionDatabase {
  if (!singletonDb) {
    singletonDb = new FictionDatabase();
  }
  return singletonDb;
}
