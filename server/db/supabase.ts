import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdminClient: SupabaseClient | null = null;
let cachedAnonClient: SupabaseClient | null = null;
let bucketEnsured = false;

export function getSupabaseBucketName(): string {
  return process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'fiction-studio-media';
}

function cleanEnv(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^["']|["']$/g, '').trim();
  return trimmed || null;
}

function normalizeSupabaseUrl(): string | null {
  const raw = cleanEnv(process.env.SUPABASE_URL);
  if (!raw) return null;
  const candidate =
    !raw.startsWith('http://') && !raw.startsWith('https://') && raw.includes('.supabase.co')
      ? `https://${raw}`
      : raw;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString().replace(/\/+$/, '');
    }
    return null;
  } catch {
    return null;
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(normalizeSupabaseUrl() && cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY));
}

export function getSupabaseAdmin(): SupabaseClient | null {
  const url = normalizeSupabaseUrl();
  const key = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !key) return null;
  if (!cachedAdminClient) {
    try {
      cachedAdminClient = createClient(url, key, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });
    } catch (err) {
      console.error('[Supabase] Falha ao inicializar cliente admin:', err);
      return null;
    }
  }
  return cachedAdminClient;
}

export function getSupabaseAnon(): SupabaseClient | null {
  const url = normalizeSupabaseUrl();
  const anon = cleanEnv(process.env.SUPABASE_ANON_KEY);
  if (!url || !anon) return null;
  if (!cachedAnonClient) {
    try {
      cachedAnonClient = createClient(url, anon);
    } catch {
      return null;
    }
  }
  return cachedAnonClient;
}

let lastSupabaseError = '';

export async function ensureSupabaseBucket(): Promise<boolean> {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  if (bucketEnsured) return true;

  const bucket = getSupabaseBucketName();
  const { data: buckets, error: listError } = await admin.storage.listBuckets();
  if (listError) {
    lastSupabaseError = listError.message;
    console.error('[Supabase Storage] Falha ao listar buckets:', listError.message);
    return false;
  }
  const exists = buckets?.some((b) => b.name === bucket);
  if (!exists) {
    const { error } = await admin.storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: 52428800, // 50 MB
    });
    if (error && !error.message.toLowerCase().includes('already exists')) {
      lastSupabaseError = error.message;
      console.error('[Supabase Storage] Falha ao criar bucket:', error.message);
      return false;
    }
  }
  lastSupabaseError = '';
  bucketEnsured = true;
  return true;
}

export async function uploadMediaToSupabase(
  storagePath: string,
  buffer: Buffer,
  contentType: string
): Promise<string | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  await ensureSupabaseBucket();
  const bucket = getSupabaseBucketName();
  const { error } = await admin.storage.from(bucket).upload(storagePath, buffer, {
    contentType,
    upsert: true,
  });
  if (error) {
    console.error('[Supabase Storage] Upload failed:', error.message);
    return null;
  }
  // Signed URL longa (1 ano) para bucket privado seguro
  const { data } = await admin.storage.from(bucket).createSignedUrl(storagePath, 60 * 60 * 24 * 365);
  return data?.signedUrl || null;
}

const DB_SNAPSHOT_PATH = 'system/fiction-studio.db';

/**
 * Na inicialização do servidor (ex.: Render após dormir/redeploy),
 * restaura automaticamente o banco SQLite mais recente salvo no Supabase Storage.
 */
export async function restoreDatabaseFromSupabase(dbPath: string): Promise<boolean> {
  const admin = getSupabaseAdmin();
  if (!admin) return false;

  try {
    await ensureSupabaseBucket();
    const bucket = getSupabaseBucketName();
    const { data, error } = await admin.storage.from(bucket).download(DB_SNAPSHOT_PATH);
    if (error || !data) {
      return false;
    }
    const arrayBuffer = await data.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length < 100) return false;

    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    // Remove WAL/SHM antigos se existirem antes de restaurar
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
    }
    fs.writeFileSync(dbPath, buffer);
    console.log(`[Supabase Cloud] Banco restaurado da nuvem (${buffer.length} bytes).`);
    return true;
  } catch (err) {
    console.error('[Supabase Cloud] Erro ao restaurar banco:', err);
    return false;
  }
}

let syncTimer: NodeJS.Timeout | null = null;
let syncInFlight = false;
let syncPending = false;

export function scheduleDatabaseCloudSync(
  checkpointAndReadSnapshot: () => Buffer | null
): void {
  if (!isSupabaseConfigured()) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    if (syncInFlight) {
      syncPending = true;
      return;
    }
    syncInFlight = true;
    try {
      const admin = getSupabaseAdmin();
      if (!admin) return;
      const bucketOk = await ensureSupabaseBucket();
      if (!bucketOk) return;
      const snapshot = checkpointAndReadSnapshot();
      if (!snapshot || snapshot.length < 100) return;

      const bucket = getSupabaseBucketName();
      const { error } = await admin.storage.from(bucket).upload(DB_SNAPSHOT_PATH, snapshot, {
        contentType: 'application/x-sqlite3',
        upsert: true,
      });
      if (error) {
        lastSupabaseError = error.message;
        console.error('[Supabase Cloud] Falha ao sincronizar banco:', error.message);
      }
    } catch (err) {
      console.error('[Supabase Cloud] Erro inesperado ao sincronizar:', err);
    } finally {
      syncInFlight = false;
      if (syncPending) {
        syncPending = false;
        scheduleDatabaseCloudSync(checkpointAndReadSnapshot);
      }
    }
  }, 400);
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
        'Supabase não configurado. Usando banco SQLite local. Preencha SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no servidor para ativar persistência automática na nuvem.',
    };
  }
  try {
    const ok = await ensureSupabaseBucket();
    if (!ok) {
      return {
        configured: true,
        connected: false,
        message: `Supabase configurado, mas o Storage retornou: ${
          lastSupabaseError || 'erro ao acessar o bucket'
        }. Verifique SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.`,
      };
    }
    return {
      configured: true,
      connected: true,
      message: `Conectado ao Supabase! Sincronização automática na nuvem ativa (bucket privado "${getSupabaseBucketName()}").`,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      message: err instanceof Error ? err.message : 'Erro desconhecido ao conectar ao Supabase.',
    };
  }
}
