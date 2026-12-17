import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Cpu,
  Download,
  HardDrive,
  Image as ImageIcon,
  LogIn,
  LogOut,
  Moon,
  Smartphone,
  Sun,
  Upload,
  User as UserIcon,
} from 'lucide-react';
import type {
  AIProviderStatus,
  AIProviderType,
  AIUsageSummary,
  GenerationJob,
  ImageProviderType,
  User,
} from '@shared/types';
import { api } from '../services/api';
import {
  getDeviceVaultMeta,
  saveDeviceVaultSnapshot,
  type DeviceVaultMeta,
} from '../services/deviceVault';

interface Props {
  user: User;
  providerStatus: AIProviderStatus | null;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  onUserUpdated: (user: User) => void;
  onProviderUpdated: (status: AIProviderStatus) => void;
  onLibraryRestored: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const SettingsPage: React.FC<Props> = ({
  user,
  providerStatus,
  canInstallPwa,
  onInstallPwa,
  onUserUpdated,
  onProviderUpdated,
  onLibraryRestored,
  onNotify,
}) => {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [regName, setRegName] = useState('');

  const [activeProvider, setActiveProvider] = useState<AIProviderType>(
    providerStatus?.activeProvider || 'gemini'
  );
  const [activeModel, setActiveModel] = useState(
    providerStatus?.activeModel || 'gemini-3.6-flash'
  );
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [openaiApiKey, setOpenaiApiKey] = useState('');
  const [anthropicApiKey, setAnthropicApiKey] = useState('');
  const [customBaseUrl, setCustomBaseUrl] = useState(
    providerStatus?.configuredProviders.custom.baseUrl || ''
  );
  const [customApiKey, setCustomApiKey] = useState('');
  const [customModel, setCustomModel] = useState(
    providerStatus?.configuredProviders.custom.model || ''
  );

  const [activeImageProvider, setActiveImageProvider] = useState<ImageProviderType>(
    providerStatus?.activeImageProvider || 'gemini'
  );
  const [activeImageModel, setActiveImageModel] = useState(
    providerStatus?.activeImageModel || 'gemini-nano-banana-3'
  );
  const [tavilyApiKey, setTavilyApiKey] = useState('');
  const [serperApiKey, setSerperApiKey] = useState('');

  const [usage, setUsage] = useState<AIUsageSummary | null>(null);
  const [jobs, setJobs] = useState<GenerationJob[]>([]);
  const [supabaseHealth, setSupabaseHealth] = useState<{
    configured: boolean;
    connected: boolean;
    message: string;
  } | null>(null);
  const [vaultMeta, setVaultMeta] = useState<DeviceVaultMeta | null>(() => getDeviceVaultMeta());
  const [importingBackup, setImportingBackup] = useState(false);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    api.getUsageSummary().then(setUsage).catch(() => {});
    api.getInterruptedJobs().then((r) => setJobs(r.jobs)).catch(() => {});
    api.getSupabaseHealth().then(setSupabaseHealth).catch(() => {});
  }, []);

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingBackup(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const res = await api.restoreBackup(parsed);
      await onLibraryRestored();
      const meta = await saveDeviceVaultSnapshot();
      if (meta) setVaultMeta(meta);
      onNotify(
        res.restoredStories > 0
          ? `Backup importado! ${res.restoredStories} história(s) restaurada(s).`
          : 'Backup importado com sucesso (todas as histórias já estavam presentes).'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Arquivo de backup inválido.');
    } finally {
      setImportingBackup(false);
    }
  };

  const handleSaveAppearance = async (patch: {
    displayName?: string;
    theme?: 'light' | 'dark';
    fontScale?: number;
  }) => {
    const res = await api.updateMe(patch);
    onUserUpdated(res.user);
    void saveDeviceVaultSnapshot();
    onNotify('Preferências de conta e aparência salvas.');
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res =
        authMode === 'register'
          ? await api.register({ email, password, displayName: regName || 'Autora' })
          : await api.login({ email, password });
      onUserUpdated(res.user);
      setEmail('');
      setPassword('');
      onNotify(
        authMode === 'register'
          ? 'Conta criada e autenticada com sucesso!'
          : 'Login realizado com sucesso!'
      );
      window.location.reload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro na autenticação.');
    }
  };

  const handleSaveProviders = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const status = await api.saveProviderSettings({
        activeProvider,
        activeModel,
        geminiApiKey,
        openaiApiKey,
        anthropicApiKey,
        customBaseUrl,
        customApiKey,
        customModel,
        activeImageProvider,
        activeImageModel,
        tavilyApiKey,
        serperApiKey,
      });
      onProviderUpdated(status);
      setGeminiApiKey('');
      setOpenaiApiKey('');
      setAnthropicApiKey('');
      setCustomApiKey('');
      setTavilyApiKey('');
      setSerperApiKey('');
      onNotify('Configurações de IA salvas com criptografia no servidor!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar provedores.');
    }
  };

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <div className="page-kicker">Sistema, Conta &amp; Integrações</div>
          <h1 className="page-title">Configurações</h1>
          <p className="page-subtitle">
            Gerencie sua conta, aparência, chaves de API no servidor (nunca expostas no navegador),
            consumo de tokens, Supabase e instalação no Android.
          </p>
        </div>
      </header>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        {/* Aparência & PWA Android */}
        <section className="card">
          <h2 className="section-heading">Aparência &amp; Aplicativo no Celular (PWA)</h2>
          <div className="grid-2">
            <div>
              <div className="field">
                <label>Tema visual (claro é o padrão literário)</label>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${user.theme === 'light' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => handleSaveAppearance({ theme: 'light' })}
                  >
                    <Sun size={14} /> Claro (Creme &amp; Cereja)
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${user.theme === 'dark' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => handleSaveAppearance({ theme: 'dark' })}
                  >
                    <Moon size={14} /> Escuro (Veludo Vinho)
                  </button>
                </div>
              </div>

              <div className="field">
                <label>Tamanho da fonte de leitura ({Math.round(user.fontScale * 100)}%)</label>
                <input
                  type="range"
                  min={0.85}
                  max={1.35}
                  step={0.05}
                  value={user.fontScale}
                  onChange={(e) => handleSaveAppearance({ fontScale: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className="card-blush">
              <strong style={{ color: 'var(--accent-wine)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Smartphone size={16} /> Instalar no Android (Tela Inicial)
              </strong>
              <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '6px 0 10px' }}>
                O Fiction Studio é um Progressive Web App completo: funciona em tela cheia como
                aplicativo nativo sem precisar da Play Store.
              </p>
              {canInstallPwa ? (
                <button className="btn btn-primary btn-sm" onClick={onInstallPwa}>
                  <Smartphone size={14} /> Instalar Fiction Studio agora
                </button>
              ) : (
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>
                  No Chrome do Android: abra o menu (⋮) → <strong>Adicionar à tela inicial</strong>{' '}
                  ou <strong>Instalar aplicativo</strong>.
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Provedor de IA (Backend Seguro) */}
        <form className="card" onSubmit={handleSaveProviders}>
          <h2 className="section-heading">
            <Cpu size={18} /> Provedor de Inteligência Artificial (Chamadas pelo Servidor)
          </h2>
          <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginTop: 0 }}>
            As chaves são criptografadas (AES-256-GCM) no servidor e nunca ficam no frontend. Você
            pode trocar de provedor ou modelo a qualquer momento.
          </p>

          <div className="grid-2">
            <div className="field">
              <label>Provedor ativo para escrita literária</label>
              <select
                className="select"
                value={activeProvider}
                onChange={(e) => {
                  const p = e.target.value as AIProviderType;
                  setActiveProvider(p);
                  if (providerStatus?.configuredProviders[p]?.model) {
                    setActiveModel(providerStatus.configuredProviders[p].model);
                  }
                }}
              >
                <option value="gemini">
                  Google Gemini {providerStatus?.configuredProviders.gemini.configured ? '✓ Configurado' : '(sem chave)'}
                </option>
                <option value="openai">
                  OpenAI {providerStatus?.configuredProviders.openai.configured ? '✓ Configurado' : '(sem chave)'}
                </option>
                <option value="anthropic">
                  Anthropic Claude {providerStatus?.configuredProviders.anthropic.configured ? '✓ Configurado' : '(sem chave)'}
                </option>
                <option value="custom">
                  Customizado (OpenRouter / Groq / DeepSeek / Ollama){' '}
                  {providerStatus?.configuredProviders.custom.configured ? '✓ Configurado' : '(sem chave)'}
                </option>
              </select>
            </div>

            <div className="field">
              <label>Modelo de texto ativo</label>
              <input
                className="input"
                placeholder="Ex.: gemini-3.6-flash, gemini-3.5-flash-lite, gemini-3.8-flash"
                value={activeModel}
                onChange={(e) => setActiveModel(e.target.value)}
              />
            </div>
          </div>

          <div className="grid-3">
            <div className="field">
              <label>Chave Google Gemini</label>
              <input
                type="password"
                className="input"
                placeholder={
                  providerStatus?.configuredProviders.gemini.configured
                    ? '•••••••• (configurada — digite para substituir)'
                    : 'AIza...'
                }
                value={geminiApiKey}
                onChange={(e) => setGeminiApiKey(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Chave OpenAI</label>
              <input
                type="password"
                className="input"
                placeholder={
                  providerStatus?.configuredProviders.openai.configured
                    ? '•••••••• (configurada)'
                    : 'sk-...'
                }
                value={openaiApiKey}
                onChange={(e) => setOpenaiApiKey(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Chave Anthropic Claude</label>
              <input
                type="password"
                className="input"
                placeholder={
                  providerStatus?.configuredProviders.anthropic.configured
                    ? '•••••••• (configurada)'
                    : 'sk-ant-...'
                }
                value={anthropicApiKey}
                onChange={(e) => setAnthropicApiKey(e.target.value)}
              />
            </div>
          </div>

          {activeProvider === 'custom' && (
            <div className="grid-3">
              <div className="field">
                <label>URL Base (OpenAI-compatível)</label>
                <input
                  className="input"
                  placeholder="https://openrouter.ai/api/v1"
                  value={customBaseUrl}
                  onChange={(e) => setCustomBaseUrl(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Chave da API customizada</label>
                <input
                  type="password"
                  className="input"
                  value={customApiKey}
                  onChange={(e) => setCustomApiKey(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Modelo customizado</label>
                <input
                  className="input"
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                />
              </div>
            </div>
          )}

          <h3 style={{ fontFamily: 'var(--font-display)', color: 'var(--accent-wine)', margin: '18px 0 10px', display: 'flex', alignItems: 'center', gap: 6 }}>
            <ImageIcon size={16} /> Provedor de Imagens (Independente do Texto) &amp; Pesquisa Web
          </h3>

          <div className="grid-2">
            <div className="field">
              <label>Provedor de geração de imagens 2D</label>
              <select
                className="select"
                value={activeImageProvider}
                onChange={(e) => setActiveImageProvider(e.target.value as ImageProviderType)}
              >
                <option value="gemini">Google Imagen (usa chave Gemini)</option>
                <option value="openai">OpenAI Image (gpt-image-1 / dall-e-3)</option>
                <option value="custom">Endpoint customizado</option>
              </select>
            </div>
            <div className="field">
              <label>Modelo de imagem</label>
              <input
                className="input"
                value={activeImageModel}
                onChange={(e) => setActiveImageModel(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Tavily API Key (pesquisa web aprofundada — opcional)</label>
              <input
                type="password"
                className="input"
                placeholder={
                  providerStatus?.research.tavilyConfigured
                    ? '•••••••• (configurada)'
                    : 'Wikipedia já ativa gratuitamente sem chave'
                }
                value={tavilyApiKey}
                onChange={(e) => setTavilyApiKey(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Serper API Key (Google Search — opcional)</label>
              <input
                type="password"
                className="input"
                placeholder={
                  providerStatus?.research.serperConfigured ? '•••••••• (configurada)' : 'Opcional'
                }
                value={serperApiKey}
                onChange={(e) => setSerperApiKey(e.target.value)}
              />
            </div>
          </div>

          <button type="submit" className="btn btn-primary">
            <Check size={16} /> Salvar Integrações no Servidor
          </button>
        </form>

        {/* Consumo de Tokens & Recuperação de Gerações Interrompidas */}
        <section className="card">
          <h2 className="section-heading">Consumo de Tokens &amp; Recuperação de Gerações</h2>
          {usage && (
            <div className="grid-3" style={{ marginBottom: 16 }}>
              <div className="card-blush">
                <small>Chamadas de IA</small>
                <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--accent-wine)' }}>
                  {usage.totalCalls}
                </div>
              </div>
              <div className="card-blush">
                <small>Tokens de Entrada</small>
                <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--accent-wine)' }}>
                  {usage.totalPromptTokens.toLocaleString('pt-BR')}
                </div>
              </div>
              <div className="card-blush">
                <small>Total de Tokens</small>
                <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--accent-wine)' }}>
                  {usage.totalTokens.toLocaleString('pt-BR')}
                </div>
              </div>
            </div>
          )}

          {jobs.length > 0 && (
            <div>
              <strong style={{ fontSize: '0.86rem', color: 'var(--accent-wine)' }}>
                Histórico de gerações interrompidas / com falha ({jobs.length}):
              </strong>
              {jobs.slice(0, 5).map((j) => (
                <div key={j.id} className="card-blush" style={{ padding: 10, marginTop: 8, fontSize: '0.82rem' }}>
                  <strong>{j.operation}</strong> ({j.status}) — {j.promptSummary}
                  {j.errorMessage && (
                    <div style={{ color: 'var(--accent-soft-red)', marginTop: 2 }}>{j.errorMessage}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Nuvem Supabase, Conta e Backup */}
        <div className="grid-2">
          <section className="card">
            <h2 className="section-heading">
              <Cloud size={18} /> Armazenamento, Supabase &amp; Backup
            </h2>
            <div className="card-blush" style={{ marginBottom: 14, fontSize: '0.86rem' }}>
              <span className="badge badge-wine" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <HardDrive size={12} /> Cofre Automático no Dispositivo Ativo
              </span>
              <p style={{ margin: '8px 0 0', color: 'var(--text-secondary)' }}>
                Suas histórias e capítulos são salvos automaticamente neste aparelho. Mesmo que o
                servidor entre em pausa ou reinicie, tudo é restaurado assim que você abrir o app.
                {vaultMeta && (
                  <>
                    {' '}
                    Última cópia: <strong>{vaultMeta.storyCount}</strong> história(s) e{' '}
                    <strong>{vaultMeta.chapterCount}</strong> capítulo(s).
                  </>
                )}
              </p>
            </div>
            {supabaseHealth && (
              <div className="card-blush" style={{ marginBottom: 14, fontSize: '0.86rem' }}>
                <span className={`badge ${supabaseHealth.connected ? 'badge-wine' : ''}`}>
                  {supabaseHealth.connected ? 'Supabase Conectado' : 'SQLite Local Persistente Ativo'}
                </span>
                <p style={{ margin: '8px 0 0', color: 'var(--text-secondary)' }}>
                  {supabaseHealth.message}
                </p>
              </div>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <a href="/api/backup/export" className="btn btn-secondary btn-sm">
                <Download size={14} /> Baixar Backup (JSON)
              </a>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={importingBackup}
                onClick={() => backupFileInputRef.current?.click()}
              >
                <Upload size={14} /> {importingBackup ? 'Importando...' : 'Importar Backup (JSON)'}
              </button>
              <input
                ref={backupFileInputRef}
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={handleImportBackupFile}
              />
            </div>
          </section>

          <section className="card">
            <h2 className="section-heading">
              <UserIcon size={18} /> Conta &amp; Autenticação
            </h2>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: 0 }}>
              Sessão atual: <strong>{user.displayName}</strong> ({user.email})
            </p>
            <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
              <input
                className="input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Nome de autora"
              />
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => handleSaveAppearance({ displayName })}
              >
                Atualizar nome
              </button>
            </div>

            <div style={{ borderTop: '1px solid var(--border-soft)', paddingTop: 12 }}>
              <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${authMode === 'register' ? 'btn-wine' : 'btn-ghost'}`}
                  onClick={() => setAuthMode('register')}
                >
                  Criar conta com e-mail
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${authMode === 'login' ? 'btn-wine' : 'btn-ghost'}`}
                  onClick={() => setAuthMode('login')}
                >
                  Entrar em conta existente
                </button>
              </div>

              <form onSubmit={handleAuthSubmit}>
                {authMode === 'register' && (
                  <div className="field">
                    <input
                      className="input"
                      placeholder="Seu nome"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      required
                    />
                  </div>
                )}
                <div className="field">
                  <input
                    type="email"
                    className="input"
                    placeholder="E-mail"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <input
                    type="password"
                    className="input"
                    placeholder="Senha (mínimo 6 caracteres)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="submit" className="btn btn-primary btn-sm">
                    <LogIn size={14} /> {authMode === 'register' ? 'Criar Conta' : 'Entrar'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={async () => {
                      await api.logout();
                      window.location.reload();
                    }}
                  >
                    <LogOut size={14} /> Sair
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
