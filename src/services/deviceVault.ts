import { api } from './api';

export const DEVICE_VAULT_KEY = 'fiction_studio_device_vault_v1';
export const DEVICE_VAULT_META_KEY = 'fiction_studio_device_vault_meta_v1';

export interface DeviceVaultMeta {
  savedAt: string;
  storyCount: number;
  chapterCount: number;
}

export function getDeviceVaultMeta(): DeviceVaultMeta | null {
  try {
    const raw = window.localStorage.getItem(DEVICE_VAULT_META_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as DeviceVaultMeta;
  } catch {
    return null;
  }
}

export function readDeviceVaultSnapshot(): Record<string, unknown> | null {
  try {
    const raw = window.localStorage.getItem(DEVICE_VAULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function countChaptersInSnapshot(snapshot: Record<string, unknown>): number {
  const stories = Array.isArray(snapshot.stories) ? snapshot.stories : [];
  let total = 0;
  for (const s of stories) {
    if (s && typeof s === 'object' && Array.isArray((s as { chapters?: unknown[] }).chapters)) {
      total += (s as { chapters: unknown[] }).chapters.length;
    }
  }
  return total;
}

/**
 * Salva um espelho completo da biblioteca no armazenamento persistente do dispositivo/navegador.
 * Nunca sobrescreve um cofre preenchido com uma lista vazia por acidente (ex.: após reinício do servidor),
 * a menos que `allowEmpty: true` seja informado explicitamente (ex.: ao excluir a última história).
 */
export async function saveDeviceVaultSnapshot(options?: {
  allowEmpty?: boolean;
}): Promise<DeviceVaultMeta | null> {
  try {
    const snapshot = await api.getBackupSnapshot();
    const stories = Array.isArray(snapshot.stories) ? snapshot.stories : [];

    if (stories.length === 0 && !options?.allowEmpty) {
      const existing = readDeviceVaultSnapshot();
      const existingStories = Array.isArray(existing?.stories) ? existing.stories : [];
      if (existingStories.length > 0) {
        return getDeviceVaultMeta();
      }
    }

    const meta: DeviceVaultMeta = {
      savedAt: new Date().toISOString(),
      storyCount: stories.length,
      chapterCount: countChaptersInSnapshot(snapshot),
    };

    try {
      window.localStorage.setItem(DEVICE_VAULT_KEY, JSON.stringify(snapshot));
      window.localStorage.setItem(DEVICE_VAULT_META_KEY, JSON.stringify(meta));
    } catch {
      // Se exceder a cota do navegador por causa de imagens embutidas, salva sem data URIs pesadas
      const lighter = {
        ...snapshot,
        stories: stories.map((story) => {
          if (!story || typeof story !== 'object') return story;
          const copy = { ...(story as Record<string, unknown>) };
          if (typeof copy.coverUrl === 'string' && copy.coverUrl.startsWith('data:')) {
            copy.coverUrl = null;
          }
          if (Array.isArray(copy.illustrations)) {
            copy.illustrations = (copy.illustrations as Record<string, unknown>[]).map((ill) =>
              typeof ill.imageUrl === 'string' && ill.imageUrl.startsWith('data:')
                ? { ...ill, imageUrl: '' }
                : ill
            );
          }
          return copy;
        }),
      };
      window.localStorage.setItem(DEVICE_VAULT_KEY, JSON.stringify(lighter));
      window.localStorage.setItem(DEVICE_VAULT_META_KEY, JSON.stringify(meta));
    }
    return meta;
  } catch {
    return null;
  }
}

/**
 * Se o servidor estiver vazio (ex.: Render free tier reiniciou o disco temporário),
 * restaura automaticamente todas as histórias e capítulos a partir do cofre do dispositivo.
 */
export async function tryAutoRestoreFromDeviceVault(): Promise<number> {
  const snapshot = readDeviceVaultSnapshot();
  if (!snapshot) return 0;
  const stories = Array.isArray(snapshot.stories) ? snapshot.stories : [];
  if (stories.length === 0) return 0;

  try {
    const res = await api.restoreBackup(snapshot);
    return res.restoredStories || 0;
  } catch {
    return 0;
  }
}
