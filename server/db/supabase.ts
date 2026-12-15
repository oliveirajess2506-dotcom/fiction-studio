import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdminClient: SupabaseClient | null = null;
let cachedAnonClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_ANON_KEY?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(
      process.env.SUPABASE_URL!.trim(),
      process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );
  }
  return cachedAdminClient;
}

export function getSupabaseAnon(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedAnonClient) {
    cachedAnonClient = createClient(
      process.env.SUPABASE_URL!.trim(),
      process.env.SUPABASE_ANON_KEY!.trim()
    );
  }
  return cachedAnonClient;
}

export async function uploadMediaToSupabase(
  storagePath: string,
  buffer: Buffer,
  contentType: string
): Promise<string | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'fiction-studio-media';
  const { error } = await admin.storage.from(bucket).upload(storagePath, buffer, {
    contentType,
    upsert: true,
  });
  if (error) {
    console.error('[Supabase Storage] Upload failed:', error.message);
    return null;
  }
  const { data } = admin.storage.from(bucket).getPublicUrl(storagePath);
  return data?.publicUrl || null;
}

export async function checkSupabaseHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  message: string;
}> {
  if (!isSupabaseConfigured()) {
    return {
      configured: false,
      connected: false,
      message:
        'Supabase não configurado. Usando banco de dados SQLite local persistente. Preencha SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY no .env para ativar a nuvem.',
    };
  }
  try {
    const admin = getSupabaseAdmin()!;
    const { error } = await admin.from('profiles').select('id').limit(1);
    if (error) {
      return {
        configured: true,
        connected: false,
        message: `Supabase configurado, mas a verificação retornou erro: ${error.message}. Confirme se a migração supabase/migrations/001_initial_schema.sql foi executada.`,
      };
    }
    return {
      configured: true,
      connected: true,
      message: 'Conectado ao Supabase com sucesso.',
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      message: err instanceof Error ? err.message : 'Erro desconhecido ao conectar ao Supabase.',
    };
  }
}
