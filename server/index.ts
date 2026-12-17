import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { getDb, type FictionDatabase } from './db/database.js';
import {
  isSupabaseConfigured,
  restoreDatabaseFromSupabase,
  scheduleDatabaseCloudSync,
} from './db/supabase.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createApiRouter } from './routes/api.js';

export function createApp(customDb?: FictionDatabase): express.Express {
  const app = express();
  const db = customDb || getDb();

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '6mb' }));

  const uploadsDir = process.env.UPLOADS_DIR || path.resolve(process.cwd(), 'data/uploads');
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  app.use('/uploads', express.static(uploadsDir));

  // Sincronização automática na nuvem (Supabase) após qualquer operação de escrita
  app.use('/api', (req, res, next) => {
    if (
      isSupabaseConfigured() &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
      !req.path.includes('/export/')
    ) {
      res.on('finish', () => {
        if (res.statusCode < 400) {
          scheduleDatabaseCloudSync(() => db.checkpointAndReadSnapshot());
        }
      });
    }
    next();
  });

  app.use('/api', createAuthMiddleware(db), createApiRouter(db));

  // Em produção (ou quando dist/ existir), serve o PWA compilado e SPA fallback
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/|\/uploads\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

const isMainModule =
  process.argv[1] &&
  (process.argv[1].endsWith('server/index.ts') ||
    process.argv[1].endsWith('server/index.js') ||
    process.argv[1].endsWith('dist-server/index.js'));

if (isMainModule) {
  (async () => {
    const dbPath =
      process.env.SQLITE_DB_PATH || path.resolve(process.cwd(), 'data/fiction-studio.db');
    if (isSupabaseConfigured() && !fs.existsSync(dbPath)) {
      await restoreDatabaseFromSupabase(dbPath);
    }

    const port = Number(process.env.PORT || 3001);
    const db = getDb();
    const recovered = db.recoverStaleRunningJobs();
    if (recovered > 0) {
      console.log(`[Fiction Studio] ${recovered} geração(ões) em andamento recuperada(s) para retry após reinício.`);
    }
    const app = createApp(db);
    app.listen(port, '0.0.0.0', () => {
      console.log(`[Fiction Studio] Servidor ativo em http://localhost:${port}`);
    });
  })();
}
