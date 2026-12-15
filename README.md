# Fiction Studio

Plataforma completa, instalável (PWA) e independente para criação, desenvolvimento, leitura, ilustração e exportação (PDF e EPUB) de fanfics e romances interativos com Inteligência Artificial.

## Arquitetura

- **Frontend PWA**: React 19 + TypeScript + Vite + CSS editorial (`#FAF7F3`, `#F2E5E2`, `#E8C7C4`, `#C98283`, `#B96569`, `#75494D`, + tema escuro opcional), Service Worker (`public/sw.js`), `manifest.webmanifest`, ícones PNG 192/512 e página offline (`public/offline.html`).
- **Backend API**: Node.js + Express + TypeScript (`server/`), com chamadas de IA exclusivamente pelo servidor e chaves criptografadas (AES-256-GCM) ou em variáveis de ambiente `.env`.
- **Persistência Dual**:
  - **SQLite local persistente** (`node:sqlite`, modo WAL, chaves estrangeiras, isolamento rigoroso por `story_id` e `user_id`) ativo imediatamente.
  - **Supabase (PostgreSQL + Auth + Storage + RLS)** pronto via `supabase/migrations/001_initial_schema.sql` e `server/db/supabase.ts`.
- **Exportação Real de Livros**:
  - **PDF editorial** (`pdfkit`): capa, folha de rosto, dedicatória, sumário, capítulos formatados, quebras de página e numeração.
  - **EPUB 3.0 + NCX** (`jszip`): compatível com Kindle, Kobo, Apple Books e Google Play Livros, exportando apenas a versão ativa limpa.

## Como executar

```bash
cp .env.example .env
# Preencha pelo menos uma chave de IA (GEMINI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY ou CUSTOM_AI_*)
# Ou configure diretamente na tela Configurações da aplicação.

npm install
npm run build
npm start
```

Para desenvolvimento com hot-reload:

```bash
npm run dev
```

Para executar a suíte completa com os 12 testes obrigatórios:

```bash
npm test
```

## Instalação no Celular Android (PWA)

1. Publique o Fiction Studio em um servidor com **HTTPS** (ex.: Railway, Render, Fly.io, VPS com Caddy/Nginx ou Vercel/Supabase).
2. Abra o endereço no **Google Chrome** do celular Android.
3. Toque no botão **Instalar no Celular** dentro de *Configurações* (ou no menu `⋮` do Chrome → **Adicionar à tela inicial** / **Instalar aplicativo**).
4. O ícone editorial do **Fiction Studio** aparecerá na tela inicial e abrirá em tela cheia como um aplicativo independente.
