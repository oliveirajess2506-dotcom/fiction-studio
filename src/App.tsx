import React, { useCallback, useEffect, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Feather,
  FileOutput,
  Heart,
  Home,
  Image as ImageIcon,
  Library,
  Menu,
  Moon,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { BrowserRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { AIProviderStatus, Story, StoryDetail, StoryStatus, User } from '@shared/types';
import { api } from './services/api';
import { saveDeviceVaultSnapshot, tryAutoRestoreFromDeviceVault } from './services/deviceVault';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { CreateStoryPage } from './pages/CreateStoryPage';
import { ReadingPage } from './pages/ReadingPage';
import { NotebookPage } from './pages/NotebookPage';
import { CharactersPage } from './pages/CharactersPage';
import { GalleryPage } from './pages/GalleryPage';
import { LiteraryProfilePage } from './pages/LiteraryProfilePage';
import { ContentLimitsPage } from './pages/ContentLimitsPage';
import { FinalizeBookPage } from './pages/FinalizeBookPage';
import { SettingsPage } from './pages/SettingsPage';
import type { StoryTab } from './components/StorySubNav';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const StoryRouteLoader: React.FC<{
  tab: StoryTab;
  defaultAuthorName: string;
  onActiveStoryLoaded: (story: Story) => void;
  onLibraryChanged: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ tab, defaultAuthorName, onActiveStoryLoaded, onLibraryChanged, onNotify }) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<StoryDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const data = await api.getStoryDetail(id);
      setDetail(data);
      onActiveStoryLoaded(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'História não encontrada.');
    } finally {
      setLoading(false);
    }
  }, [id, onActiveStoryLoaded]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const handleRefresh = async () => {
    await load();
    await onLibraryChanged();
  };

  const handleSelectTab = (nextTab: StoryTab) => {
    if (!id) return;
    const map: Record<StoryTab, string> = {
      reading: `/historia/${id}/leitura`,
      notebook: `/historia/${id}/caderno`,
      characters: `/historia/${id}/personagens`,
      gallery: `/historia/${id}/galeria`,
      finalize: `/historia/${id}/finalizar`,
    };
    navigate(map[nextTab]);
  };

  if (loading) {
    return (
      <div className="page-container">
        <p style={{ color: 'var(--text-muted)' }}>Abrindo seu livro...</p>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="page-container">
        <div className="empty-state">
          <h3>História não encontrada</h3>
          <p>{error || 'Não foi possível carregar os dados desta história.'}</p>
          <button className="btn btn-primary" onClick={() => navigate('/biblioteca')}>
            Voltar para Minha Biblioteca
          </button>
        </div>
      </div>
    );
  }

  if (tab === 'reading') {
    return (
      <ReadingPage
        story={detail}
        onRefresh={handleRefresh}
        onSelectTab={handleSelectTab}
        onNavigate={(p) => navigate(p)}
        onNotify={onNotify}
      />
    );
  }
  if (tab === 'notebook') {
    return (
      <NotebookPage
        story={detail}
        onRefresh={handleRefresh}
        onSelectTab={handleSelectTab}
        onNotify={onNotify}
      />
    );
  }
  if (tab === 'characters') {
    return (
      <CharactersPage
        story={detail}
        onRefresh={handleRefresh}
        onSelectTab={handleSelectTab}
        onNotify={onNotify}
      />
    );
  }
  if (tab === 'gallery') {
    return (
      <GalleryPage
        story={detail}
        onRefresh={handleRefresh}
        onSelectTab={handleSelectTab}
        onNotify={onNotify}
      />
    );
  }
  return (
    <FinalizeBookPage
      story={detail}
      defaultAuthorName={defaultAuthorName}
      onRefresh={handleRefresh}
      onSelectTab={handleSelectTab}
      onNotify={onNotify}
    />
  );
};

const AppShell: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const [user, setUser] = useState<User | null>(null);
  const [stories, setStories] = useState<Story[]>([]);
  const [activeStory, setActiveStory] = useState<Story | null>(null);
  const [providerStatus, setProviderStatus] = useState<AIProviderStatus | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<Array<{ id: number; text: string }>>([]);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const notify = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshLibrary = useCallback(async (options?: { allowEmpty?: boolean }) => {
    const res = await api.listStories();
    setStories(res.stories);
    if (res.stories.length > 0 || options?.allowEmpty) {
      void saveDeviceVaultSnapshot({ allowEmpty: options?.allowEmpty });
    }
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [{ user: me }, { stories: initialList }, status] = await Promise.all([
          api.getMe(),
          api.listStories(),
          api.getProviderStatus(),
        ]);

        let finalUser = me;
        let finalStories = initialList;

        // Se o servidor reiniciou com disco limpo (ex.: Render plano gratuito),
        // restaura automaticamente a biblioteca salva no cofre deste dispositivo.
        if (finalStories.length === 0) {
          const restored = await tryAutoRestoreFromDeviceVault();
          if (restored > 0) {
            const [refreshedMe, refreshedList] = await Promise.all([
              api.getMe(),
              api.listStories(),
            ]);
            finalUser = refreshedMe.user;
            finalStories = refreshedList.stories;
            notify(
              restored === 1
                ? 'Sua história foi restaurada automaticamente neste dispositivo!'
                : `${restored} histórias foram restauradas automaticamente neste dispositivo!`
            );
          }
        } else {
          void saveDeviceVaultSnapshot();
        }

        setUser(finalUser);
        setStories(finalStories);
        setProviderStatus(status);
        if (finalStories.length > 0) setActiveStory(finalStories[0]);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Erro ao carregar dados iniciais.');
      }
    })();
  }, [notify]);

  useEffect(() => {
    if (!user) return;
    document.documentElement.setAttribute('data-theme', user.theme);
    document.documentElement.style.setProperty('--reading-scale', String(user.fontScale || 1));
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', user.theme === 'dark' ? '#240000' : '#400000');
    }
  }, [user]);

  const handleToggleTheme = async () => {
    if (!user) return;
    const nextTheme = user.theme === 'light' ? 'dark' : 'light';
    const res = await api.updateMe({ theme: nextTheme });
    setUser(res.user);
    void saveDeviceVaultSnapshot();
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const handleOpenStory = (storyId: string) => {
    const found = stories.find((s) => s.id === storyId);
    if (found) setActiveStory(found);
    navigate(`/historia/${storyId}/leitura`);
    setMobileMenuOpen(false);
  };

  const handleToggleFavorite = async (story: Story) => {
    await api.updateStory(story.id, { isFavorite: !story.isFavorite });
    await refreshLibrary();
  };

  const handleUpdateStatus = async (story: Story, status: StoryStatus) => {
    await api.updateStory(story.id, { status });
    await refreshLibrary();
    notify('Status da história atualizado.');
  };

  const handleDeleteStory = async (story: Story) => {
    if (
      !window.confirm(
        `Deseja excluir permanentemente "${story.title}" e todos os seus capítulos, personagens e memórias?`
      )
    ) {
      return;
    }
    await api.deleteStory(story.id);
    if (activeStory?.id === story.id) setActiveStory(null);
    await refreshLibrary({ allowEmpty: true });
    notify('História excluída.');
  };

  const go = (path: string) => {
    navigate(path);
    setMobileMenuOpen(false);
  };

  const isPath = (prefix: string) =>
    prefix === '/' ? location.pathname === '/' : location.pathname.startsWith(prefix);

  const renderSidebarNav = () => (
    <>
      <div className="brand-header">
        <img
          src="/icons/icon-192.png"
          alt="Fiction Studio"
          className="brand-logo-img"
        />
        <div>
          <h2 className="brand-title">Fiction Studio</h2>
          <div className="brand-subtitle">Biblioteca Literária</div>
        </div>
      </div>

      <div className="nav-section-label">Biblioteca</div>
      <nav className="nav-list" aria-label="Navegação principal">
        <button className={`nav-item ${isPath('/') ? 'active' : ''}`} onClick={() => go('/')}>
          <Home size={17} /> Início
        </button>
        <button
          className={`nav-item ${isPath('/biblioteca') ? 'active' : ''}`}
          onClick={() => go('/biblioteca')}
        >
          <Library size={17} /> Minha Biblioteca
        </button>
        <button
          className={`nav-item ${isPath('/criar') ? 'active' : ''}`}
          onClick={() => go('/criar')}
        >
          <Feather size={17} /> Criar História
        </button>
      </nav>

      {activeStory && (
        <div className="sidebar-story-box">
          <div className="active-story-pill">
            <small>História Aberta</small>
            <strong>{activeStory.title}</strong>
          </div>
          <nav className="nav-list" aria-label="Estúdio da história">
            <button
              className={`nav-item ${location.pathname.endsWith('/leitura') ? 'active' : ''}`}
              onClick={() => go(`/historia/${activeStory.id}/leitura`)}
            >
              <BookOpen size={17} /> Leitura
            </button>
            <button
              className={`nav-item ${location.pathname.endsWith('/caderno') ? 'active' : ''}`}
              onClick={() => go(`/historia/${activeStory.id}/caderno`)}
            >
              <BookMarked size={17} /> Caderno da História
            </button>
            <button
              className={`nav-item ${location.pathname.endsWith('/personagens') ? 'active' : ''}`}
              onClick={() => go(`/historia/${activeStory.id}/personagens`)}
            >
              <Users size={17} /> Personagens
            </button>
            <button
              className={`nav-item ${location.pathname.endsWith('/galeria') ? 'active' : ''}`}
              onClick={() => go(`/historia/${activeStory.id}/galeria`)}
            >
              <ImageIcon size={17} /> Galeria
            </button>
            <button
              className={`nav-item ${location.pathname.endsWith('/finalizar') ? 'active' : ''}`}
              onClick={() => go(`/historia/${activeStory.id}/finalizar`)}
            >
              <FileOutput size={17} /> Finalizar Livro
            </button>
          </nav>
        </div>
      )}

      <div className="nav-section-label">Preferências &amp; Segurança</div>
      <nav className="nav-list" aria-label="Preferências">
        <button
          className={`nav-item ${isPath('/perfil-literario') ? 'active' : ''}`}
          onClick={() => go('/perfil-literario')}
        >
          <Heart size={17} /> Meu Perfil Literário
        </button>
        <button
          className={`nav-item ${isPath('/limites') ? 'active' : ''}`}
          onClick={() => go('/limites')}
        >
          <ShieldCheck size={17} /> Limites de Conteúdo
        </button>
        <button
          className={`nav-item ${isPath('/configuracoes') ? 'active' : ''}`}
          onClick={() => go('/configuracoes')}
        >
          <Settings size={17} /> Configurações
        </button>
      </nav>

      <div className="sidebar-footer">
        {installPrompt && (
          <button className="btn btn-primary btn-sm" onClick={handleInstallPwa}>
            <Smartphone size={14} /> Instalar no Celular
          </button>
        )}
        <button className="btn btn-ghost btn-sm" onClick={handleToggleTheme}>
          {user?.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          {user?.theme === 'dark' ? 'Tema Claro' : 'Tema Escuro'}
        </button>
      </div>
    </>
  );

  if (!user) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', color: 'var(--accent-wine)' }}>
        <p style={{ fontFamily: 'var(--font-display)', fontSize: '1.5rem' }}>
          Abrindo Fiction Studio…
        </p>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">{renderSidebarNav()}</aside>

      <div className="main-content">
        <header className="mobile-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }} onClick={() => go('/')}>
            <img
              src="/icons/icon-192.png"
              alt="Fiction Studio"
              className="brand-logo-img"
              style={{ width: 34, height: 34, borderRadius: 10 }}
            />
            <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.35rem', color: 'var(--accent-wine)', letterSpacing: '-0.01em' }}>
              Fiction Studio
            </strong>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="topbar-icon-btn"
              aria-label="Alternar tema"
              onClick={handleToggleTheme}
            >
              {user.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button
              className="topbar-icon-btn"
              aria-label="Abrir menu"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu size={16} />
            </button>
          </div>
        </header>

        <main style={{ flex: 1 }}>
          <Routes>
            <Route
              path="/"
              element={
                <HomePage
                  user={user}
                  stories={stories}
                  providerStatus={providerStatus}
                  onOpenStory={handleOpenStory}
                  onNavigate={go}
                  onToggleFavorite={handleToggleFavorite}
                />
              }
            />
            <Route
              path="/biblioteca"
              element={
                <LibraryPage
                  stories={stories}
                  onOpenStory={handleOpenStory}
                  onNavigate={go}
                  onToggleFavorite={handleToggleFavorite}
                  onUpdateStatus={handleUpdateStatus}
                  onDeleteStory={handleDeleteStory}
                />
              }
            />
            <Route
              path="/criar"
              element={
                <CreateStoryPage
                  onStoryCreated={async (id) => {
                    await refreshLibrary();
                    navigate(`/historia/${id}/leitura`);
                  }}
                  onNotify={notify}
                />
              }
            />
            <Route
              path="/historia/:id/leitura"
              element={
                <StoryRouteLoader
                  tab="reading"
                  defaultAuthorName={user.displayName}
                  onActiveStoryLoaded={setActiveStory}
                  onLibraryChanged={refreshLibrary}
                  onNotify={notify}
                />
              }
            />
            <Route
              path="/historia/:id/caderno"
              element={
                <StoryRouteLoader
                  tab="notebook"
                  defaultAuthorName={user.displayName}
                  onActiveStoryLoaded={setActiveStory}
                  onLibraryChanged={refreshLibrary}
                  onNotify={notify}
                />
              }
            />
            <Route
              path="/historia/:id/personagens"
              element={
                <StoryRouteLoader
                  tab="characters"
                  defaultAuthorName={user.displayName}
                  onActiveStoryLoaded={setActiveStory}
                  onLibraryChanged={refreshLibrary}
                  onNotify={notify}
                />
              }
            />
            <Route
              path="/historia/:id/galeria"
              element={
                <StoryRouteLoader
                  tab="gallery"
                  defaultAuthorName={user.displayName}
                  onActiveStoryLoaded={setActiveStory}
                  onLibraryChanged={refreshLibrary}
                  onNotify={notify}
                />
              }
            />
            <Route
              path="/historia/:id/finalizar"
              element={
                <StoryRouteLoader
                  tab="finalize"
                  defaultAuthorName={user.displayName}
                  onActiveStoryLoaded={setActiveStory}
                  onLibraryChanged={refreshLibrary}
                  onNotify={notify}
                />
              }
            />
            <Route
              path="/perfil-literario"
              element={<LiteraryProfilePage onNotify={notify} />}
            />
            <Route path="/limites" element={<ContentLimitsPage onNotify={notify} />} />
            <Route
              path="/configuracoes"
              element={
                <SettingsPage
                  user={user}
                  providerStatus={providerStatus}
                  canInstallPwa={Boolean(installPrompt)}
                  onInstallPwa={handleInstallPwa}
                  onUserUpdated={setUser}
                  onProviderUpdated={setProviderStatus}
                  onLibraryRestored={async () => {
                    await refreshLibrary();
                  }}
                  onNotify={notify}
                />
              }
            />
          </Routes>
        </main>

        {/* Navegação Inferior Android Mobile-First */}
        <nav className="mobile-bottom-nav" aria-label="Menu rápido celular">
          <button
            className={`mobile-nav-btn ${isPath('/') ? 'active' : ''}`}
            onClick={() => go('/')}
          >
            <span className="mobile-nav-icon-wrap"><Home size={19} /></span>
            <span>Início</span>
          </button>
          <button
            className={`mobile-nav-btn ${isPath('/biblioteca') ? 'active' : ''}`}
            onClick={() => go('/biblioteca')}
          >
            <span className="mobile-nav-icon-wrap"><Library size={19} /></span>
            <span>Biblioteca</span>
          </button>
          <button
            className={`mobile-nav-btn ${isPath('/criar') ? 'active' : ''}`}
            onClick={() => go('/criar')}
          >
            <span className="mobile-nav-icon-wrap"><Feather size={19} /></span>
            <span>Criar</span>
          </button>
          <button
            className={`mobile-nav-btn ${isPath('/perfil-literario') ? 'active' : ''}`}
            onClick={() => go('/perfil-literario')}
          >
            <span className="mobile-nav-icon-wrap"><Heart size={19} /></span>
            <span>Perfil</span>
          </button>
          <button
            className={`mobile-nav-btn ${mobileMenuOpen ? 'active' : ''}`}
            onClick={() => setMobileMenuOpen(true)}
          >
            <span className="mobile-nav-icon-wrap"><Menu size={19} /></span>
            <span>Mais</span>
          </button>
        </nav>
      </div>

      {mobileMenuOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div className="mobile-drawer" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                className="btn btn-ghost btn-sm"
                aria-label="Fechar menu"
                onClick={() => setMobileMenuOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            {renderSidebarNav()}
          </div>
        </div>
      )}

      {toasts.length > 0 && (
        <div className="toast-container" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast">
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const App: React.FC = () => (
  <BrowserRouter>
    <AppShell />
  </BrowserRouter>
);

export default App;
