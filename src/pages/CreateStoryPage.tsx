import React, { useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Feather,
  Globe,
  Search,
  Send,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import type {
  Character,
  PointOfView,
  PublicFigureCandidate,
  PublicFigureResearchResult,
  StoryModality,
  StoryPacing,
} from '@shared/types';
import { api } from '../services/api';

interface Props {
  onStoryCreated: (storyId: string) => void;
  onNotify: (msg: string) => void;
}

interface DraftCharacter {
  name: string;
  role: Character['role'];
  origin: Character['origin'];
  profession: string;
  personality: string;
  publicContext: string;
  fictionalAdaptations: string;
}

export const CreateStoryPage: React.FC<Props> = ({ onStoryCreated, onNotify }) => {
  const [modality, setModality] = useState<StoryModality>('existing_universe');
  const [title, setTitle] = useState('');
  const [universeName, setUniverseName] = useState('');
  const [universeEra, setUniverseEra] = useState('');
  const [genre, setGenre] = useState('Romance');
  const [romanceSubgenre, setRomanceSubgenre] = useState('Slow burn');
  const [premise, setPremise] = useState('');
  const [pacing, setPacing] = useState<StoryPacing>('lento_detalhado');
  const [pov, setPov] = useState<PointOfView>('terceira_pessoa_limitada');
  const [rating, setRating] = useState('16+');
  const [illustrationsEnabled, setIllustrationsEnabled] = useState(true);
  const [showOptionalSettings, setShowOptionalSettings] = useState(false);

  const [manualTitleEdited, setManualTitleEdited] = useState(false);
  const [manualUniverseEdited, setManualUniverseEdited] = useState(false);

  // Pesquisa de Pessoas Reais
  const [figureName, setFigureName] = useState('');
  const [figureContextHint, setFigureContextHint] = useState('');
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchResult, setResearchResult] = useState<PublicFigureResearchResult | null>(null);
  const [manualPublicContext, setManualPublicContext] = useState('');
  const [manualProfession, setManualProfession] = useState('');
  const [fictionalAdaptation, setFictionalAdaptation] = useState('');

  const [characters, setCharacters] = useState<DraftCharacter[]>([]);

  // Conversa unificada de criação
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([
    {
      role: 'assistant',
      content:
        'Me conte sua ideia livremente — nomes dos personagens, quem criou a protagonista, o universo e o clima que você imagina. Você pode conversar comigo para lapidar a ideia ou clicar direto em "Começar História" quando quiser!',
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleResearchPerson = async () => {
    if (!figureName.trim()) return;
    setResearchLoading(true);
    setResearchResult(null);
    try {
      const res = await api.researchPublicFigure(figureName.trim(), figureContextHint.trim());
      setResearchResult(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro na pesquisa de pessoa pública.');
    } finally {
      setResearchLoading(false);
    }
  };

  const confirmCandidate = (candidate: PublicFigureCandidate) => {
    setCharacters((prev) => [
      ...prev,
      {
        name: candidate.name,
        role: 'par_romantico',
        origin: 'pessoa_real',
        profession: candidate.profession,
        personality: '',
        publicContext: `${candidate.publicContext} (Fonte: ${candidate.sourceName})`,
        fictionalAdaptations: fictionalAdaptation.trim(),
      },
    ]);
    if (!universeName.trim()) setUniverseName('Mundo Contemporâneo (Ficção)');
    setFictionalAdaptation('');
    setResearchResult(null);
    setFigureName('');
    setFigureContextHint('');
    onNotify(`${candidate.name} confirmado(a) na história.`);
  };

  const addManualPublicFigure = () => {
    if (!figureName.trim()) return;
    setCharacters((prev) => [
      ...prev,
      {
        name: figureName.trim(),
        role: 'par_romantico',
        origin: 'pessoa_real',
        profession: manualProfession.trim() || figureContextHint.trim() || 'Personalidade pública',
        personality: '',
        publicContext:
          manualPublicContext.trim() ||
          `Contexto informado pela usuária: ${figureContextHint.trim() || 'personalidade pública'}.`,
        fictionalAdaptations: fictionalAdaptation.trim(),
      },
    ]);
    if (!universeName.trim()) setUniverseName('Mundo Contemporâneo (Ficção)');
    setFigureName('');
    setFigureContextHint('');
    setManualPublicContext('');
    setManualProfession('');
    setFictionalAdaptation('');
    setResearchResult(null);
    onNotify('Referência adicionada com adaptações ficcionais.');
  };

  const handleSendChat = async () => {
    if (!chatInput.trim() || chatLoading) return;
    const nextMessages = [...chatMessages, { role: 'user' as const, content: chatInput.trim() }];
    setChatMessages(nextMessages);
    setChatInput('');
    setChatLoading(true);
    setChatError(null);

    const realConversation = nextMessages.slice(1);
    const allUserText = realConversation
      .filter((m) => m.role === 'user')
      .map((m) => m.content)
      .join('\n\n');
    if (allUserText) setPremise(allUserText);

    try {
      const res = await api.conversationalStorySetup({
        modality,
        messages: realConversation,
        selectedPublicFigures: characters
          .filter((c) => c.origin === 'pessoa_real')
          .map((c) => ({
            name: c.name,
            publicContext: c.publicContext,
            profession: c.profession,
          })),
      });

      setChatMessages([...nextMessages, { role: 'assistant', content: res.reply }]);
      const d = res.extractedDraft;
      if (d.title?.trim() && !manualTitleEdited) setTitle(d.title.trim());
      if (d.universeName?.trim() && !manualUniverseEdited) setUniverseName(d.universeName.trim());
      if (d.universeEra?.trim()) setUniverseEra(d.universeEra.trim());
      if (d.genre?.trim()) setGenre(d.genre.trim());
      if (d.romanceSubgenre?.trim()) setRomanceSubgenre(d.romanceSubgenre.trim());
      if (d.premise?.trim()) {
        setPremise(
          allUserText && !d.premise.toLowerCase().includes(allUserText.slice(0, 24).toLowerCase())
            ? `${allUserText}\n\nResumo editorial: ${d.premise.trim()}`
            : d.premise.trim()
        );
      }
      if (d.suggestedCharacters?.length) {
        setCharacters((prev) => {
          const confirmedReal = prev.filter((p) => p.origin === 'pessoa_real' && p.publicContext);
          const confirmedNames = new Set(confirmedReal.map((p) => p.name.toLowerCase()));
          const incoming = d.suggestedCharacters!
            .filter((sc) => sc.name?.trim() && !confirmedNames.has(sc.name.toLowerCase()))
            .map((sc) => ({
              name: sc.name.trim(),
              role: sc.role || 'secundario',
              origin: sc.origin || (modality === 'original' ? 'original' : 'canone'),
              profession: sc.profession || '',
              personality: sc.personality || '',
              publicContext: '',
              fictionalAdaptations: sc.fictionalAdaptations || '',
            }));
          return [...confirmedReal, ...incoming];
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao conversar com a editora IA.';
      setChatError(msg);
    } finally {
      setChatLoading(false);
    }
  };

  const handleCreateStory = async () => {
    const userChatTexts = chatMessages
      .slice(1)
      .filter((m) => m.role === 'user')
      .map((m) => m.content.trim())
      .filter(Boolean);
    if (chatInput.trim()) userChatTexts.push(chatInput.trim());

    const verbatimBriefing = userChatTexts.join('\n\n');
    const finalPremise =
      premise.trim() && verbatimBriefing && !premise.includes(verbatimBriefing.slice(0, 28))
        ? `${verbatimBriefing}\n\n${premise.trim()}`
        : verbatimBriefing || premise.trim();

    if (!finalPremise && !title.trim()) {
      onNotify('Escreva pelo menos uma frase contando sua ideia antes de começar!');
      return;
    }

    const finalTitle =
      title.trim() ||
      (finalPremise ? finalPremise.split(/[.!?\n]/)[0].slice(0, 48).trim() : '') ||
      (modality === 'existing_universe'
        ? `Fanfic — ${universeName || 'Nova História'}`
        : modality === 'real_person'
          ? 'Nova História Ficcional'
          : 'Novo Romance Original');

    setSubmitting(true);
    try {
      const created = await api.createStory({
        title: finalTitle,
        modality,
        universeName:
          universeName.trim() ||
          (modality === 'original' ? 'Universo Original' : 'Universo Contemporâneo'),
        universeEra: universeEra.trim(),
        genre: genre.trim() || 'Romance',
        romanceSubgenre: romanceSubgenre.trim(),
        premise: finalPremise,
        initialBriefing: verbatimBriefing || premise.trim(),
        pacing,
        pov,
        rating,
        illustrationsEnabled,
        initialCharacters: characters.map((c) => ({
          name: c.name,
          role: c.role,
          origin: c.origin,
          profession: c.profession,
          personality: c.personality,
          publicContext: c.publicContext,
          fictionalAdaptations: c.fictionalAdaptations,
          universeSource: modality === 'existing_universe' ? universeName : undefined,
        })),
      });
      onNotify(`História "${created.title}" criada!`);
      onStoryCreated(created.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao criar história.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page-container reading-container">
      <header className="page-header" style={{ marginBottom: 18 }}>
        <div>
          <div className="page-kicker">Novo Projeto</div>
          <h1 className="page-title">Criar História</h1>
          <div className="editorial-divider" />
        </div>
      </header>

      {/* Seletor compacto em 3 abas (limpo e instantâneo!) */}
      <div className="segmented-modality" role="tablist" aria-label="Tipo de história">
        <button
          type="button"
          id="modality-existing-universe"
          className={`segmented-btn ${modality === 'existing_universe' ? 'active' : ''}`}
          onClick={() => setModality('existing_universe')}
        >
          <BookMarked size={15} />
          <span>Universo</span>
        </button>
        <button
          type="button"
          id="modality-real-person"
          className={`segmented-btn ${modality === 'real_person' ? 'active' : ''}`}
          onClick={() => setModality('real_person')}
        >
          <UserCheck size={15} />
          <span>Pessoa Real</span>
        </button>
        <button
          type="button"
          id="modality-original"
          className={`segmented-btn ${modality === 'original' ? 'active' : ''}`}
          onClick={() => setModality('original')}
        >
          <Sparkles size={15} />
          <span>Original</span>
        </button>
      </div>

      {/* Pesquisa de Pessoa Real (só aparece quando escolher Pessoa Real) */}
      {modality === 'real_person' && (
        <section className="card" style={{ marginBottom: 18 }}>
          <h2 className="section-heading" style={{ fontSize: '1.22rem' }}>
            <Globe size={16} />
            Buscar Pessoa Pública (Ficção)
          </h2>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="figure-name-input">Nome</label>
              <input
                id="figure-name-input"
                className="input"
                placeholder="Ex.: Eric Pulgar · Marcel"
                value={figureName}
                onChange={(e) => setFigureName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="figure-context-input">Contexto (opcional)</label>
              <input
                id="figure-context-input"
                className="input"
                placeholder="Ex.: Flamengo · Netolab / Felipe Neto"
                value={figureContextHint}
                onChange={(e) => setFigureContextHint(e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="figure-adaptation-input">Adaptação ficcional (opcional)</label>
            <input
              id="figure-adaptation-input"
              className="input"
              placeholder='Ex.: "Na minha história ele é mais reservado quando se apaixona"'
              value={fictionalAdaptation}
              onChange={(e) => setFictionalAdaptation(e.target.value)}
            />
          </div>
          <button
            type="button"
            id="research-person-btn"
            className="btn btn-secondary btn-sm"
            disabled={!figureName.trim() || researchLoading}
            onClick={handleResearchPerson}
          >
            <Search size={14} />
            {researchLoading ? 'Pesquisando...' : 'Pesquisar em fontes públicas'}
          </button>

          {researchResult && (
            <div className="card-blush" style={{ marginTop: 12 }}>
              {researchResult.warning && (
                <p style={{ margin: '0 0 10px', fontSize: '0.84rem', color: 'var(--accent-wine)' }}>
                  {researchResult.warning}
                </p>
              )}
              {researchResult.candidates.map((cand) => (
                <div
                  key={cand.id}
                  className="card"
                  style={{ padding: 12, marginBottom: 8, display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}
                >
                  <div style={{ flex: '1 1 200px' }}>
                    <strong>{cand.name}</strong>{' '}
                    <span className="badge">{cand.sourceName}</span>
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '4px 0 0' }}>
                      {cand.summary}
                    </p>
                  </div>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => confirmCandidate(cand)}>
                    <CheckCircle2 size={14} /> Confirmar
                  </button>
                </div>
              ))}
              <div style={{ borderTop: '1px solid var(--border-soft)', paddingTop: 10, marginTop: 8 }}>
                <div className="grid-2">
                  <input
                    className="input"
                    placeholder="Atuação (ex.: equipe Netolab)"
                    value={manualProfession}
                    onChange={(e) => setManualProfession(e.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="Contexto conhecido"
                    value={manualPublicContext}
                    onChange={(e) => setManualPublicContext(e.target.value)}
                  />
                </div>
                <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} onClick={addManualPublicFigure}>
                  Adicionar {figureName || 'pessoa'} manualmente
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ÚNICO ESPAÇO PRINCIPAL: Conte sua ideia + Conversar ou Começar direto */}
      <section className="card" style={{ marginBottom: 16 }}>
        <div className="chat-transcript">
          {chatMessages.map((msg, idx) => (
            <div key={idx} className={`chat-bubble ${msg.role}`}>
              {msg.content}
            </div>
          ))}
        </div>

        {chatError && <div className="banner banner-error">{chatError}</div>}

        <textarea
          id="story-premise-input"
          className="textarea chat-textarea"
          rows={4}
          placeholder="Escreva sua ideia com calma — pode pular linhas e detalhar personagens, família, universo e romance..."
          value={chatInput}
          onChange={(e) => {
            setChatInput(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(e.target.scrollHeight, 220)}px`;
          }}
        />

        {characters.length > 0 && (
          <div className="tag-list" style={{ marginTop: 10 }}>
            {characters.map((c, idx) => (
              <span key={idx} className="tag-chip">
                {c.name}
                <button
                  type="button"
                  onClick={() => setCharacters((prev) => prev.filter((_, i) => i !== idx))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ flex: '1 1 150px' }}
            disabled={chatLoading || !chatInput.trim()}
            onClick={handleSendChat}
          >
            <Send size={15} />
            {chatLoading ? 'Respondendo…' : 'Conversar com IA'}
          </button>

          <button
            id="submit-create-story-btn"
            type="button"
            className="btn btn-primary"
            style={{ flex: '1.4 1 190px' }}
            disabled={submitting}
            onClick={handleCreateStory}
          >
            <Feather size={16} />
            {submitting ? 'Criando…' : 'Começar História Agora'}
          </button>
        </div>
      </section>

      {/* Detalhes opcionais recolhidos (título, universo, ritmo, POV) */}
      <section className="card" style={{ padding: '14px 18px' }}>
        <button
          type="button"
          style={{
            width: '100%',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: 0,
            color: 'var(--accent-wine)',
            fontWeight: 600,
            fontSize: '0.9rem',
          }}
          onClick={() => setShowOptionalSettings((v) => !v)}
        >
          <span>
            Personalizar título, universo e ritmo (opcional)
            {title ? ` · "${title}"` : ''}
          </span>
          {showOptionalSettings ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {showOptionalSettings && (
          <div style={{ marginTop: 16 }}>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="story-title-input">Título da história</label>
                <input
                  id="story-title-input"
                  className="input"
                  placeholder="Pode deixar em branco ou alterar depois"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setManualTitleEdited(Boolean(e.target.value.trim()));
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="story-universe-input">
                  {modality === 'existing_universe'
                    ? 'Universo de origem'
                    : modality === 'real_person'
                      ? 'Ambientação'
                      : 'Cenário / Universo'}
                </label>
                <input
                  id="story-universe-input"
                  className="input"
                  placeholder={
                    modality === 'existing_universe'
                      ? 'Ex.: Harry Potter · Percy Jackson'
                      : 'Ex.: Rio de Janeiro · Universo Original'
                  }
                  value={universeName}
                  onChange={(e) => {
                    setUniverseName(e.target.value);
                    setManualUniverseEdited(Boolean(e.target.value.trim()));
                  }}
                />
              </div>
            </div>

            <div className="grid-3">
              <div className="field">
                <label>Gênero</label>
                <input className="input" value={genre} onChange={(e) => setGenre(e.target.value)} />
              </div>
              <div className="field">
                <label>Ritmo</label>
                <select
                  className="select"
                  value={pacing}
                  onChange={(e) => setPacing(e.target.value as StoryPacing)}
                >
                  <option value="lento_detalhado">Lento e detalhado</option>
                  <option value="equilibrado">Equilibrado</option>
                  <option value="dinamico">Dinâmico</option>
                </select>
              </div>
              <div className="field">
                <label>POV do protagonista (ele)</label>
                <select
                  className="select"
                  value={pov}
                  onChange={(e) => setPov(e.target.value as PointOfView)}
                >
                  <option value="terceira_pessoa_limitada">3ª pessoa limitada (Ela em 1ª · livre)</option>
                  <option value="primeira_pessoa">1ª pessoa (Ela e Ele em 1ª · livre)</option>
                  <option value="terceira_pessoa_onisciente">3ª pessoa</option>
                  <option value="alternado">Flexível (Ela 1ª / Ele 3ª)</option>
                </select>
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Época / Período</label>
                <input
                  className="input"
                  placeholder="Opcional"
                  value={universeEra}
                  onChange={(e) => setUniverseEra(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Classificação</label>
                <select className="select" value={rating} onChange={(e) => setRating(e.target.value)}>
                  <option value="Livre">Livre</option>
                  <option value="12+">12+</option>
                  <option value="14+">14+</option>
                  <option value="16+">16+</option>
                  <option value="18+">18+ (respeitando limites)</option>
                </select>
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem' }}>
              <input
                type="checkbox"
                checked={illustrationsEnabled}
                onChange={(e) => setIllustrationsEnabled(e.target.checked)}
              />
              Sugerir ilustrações 2D opcionais em momentos marcantes
            </label>
          </div>
        )}
      </section>
    </div>
  );
};
