import React, { useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  Feather,
  Globe,
  Search,
  Send,
  Sparkles,
  UserCheck,
  Wand2,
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

  // Pesquisa de Pessoas Reais
  const [figureName, setFigureName] = useState('');
  const [figureContextHint, setFigureContextHint] = useState('');
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchResult, setResearchResult] = useState<PublicFigureResearchResult | null>(null);
  const [manualPublicContext, setManualPublicContext] = useState('');
  const [manualProfession, setManualProfession] = useState('');
  const [fictionalAdaptation, setFictionalAdaptation] = useState('');

  const [characters, setCharacters] = useState<DraftCharacter[]>([]);

  // Criação Conversacional com a IA
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([
    {
      role: 'assistant',
      content:
        'Me conte sua ideia livremente — pode escrever os nomes dos personagens, quem criou a protagonista, o universo, o clima do romance e tudo o que você já imaginou. Tudo o que você escrever aqui será preservado fielmente na sua história.',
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
    onNotify(`${candidate.name} confirmado(a) e adicionado(a) como referência ficcional.`);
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
    onNotify('Referência de pessoa real adicionada com adaptações ficcionais.');
  };

  const [manualTitleEdited, setManualTitleEdited] = useState(false);
  const [manualUniverseEdited, setManualUniverseEdited] = useState(false);

  const handleSendChat = async () => {
    if (!chatInput.trim() || chatLoading) return;
    const nextMessages = [...chatMessages, { role: 'user' as const, content: chatInput.trim() }];
    setChatMessages(nextMessages);
    setChatInput('');
    setChatLoading(true);
    setChatError(null);

    // Envia apenas a conversa real da usuária (sem a mensagem inicial de boas-vindas)
    const realConversation = nextMessages.slice(1);
    const allUserText = realConversation
      .filter((m) => m.role === 'user')
      .map((m) => m.content)
      .join('\n\n');
    if (allUserText) {
      setPremise(allUserText);
    }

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
      // Mantém sempre o texto exato da usuária + resumo estruturado sem nunca sobrescrever detalhes dela
      if (d.premise?.trim()) {
        setPremise(
          allUserText && !d.premise.toLowerCase().includes(allUserText.slice(0, 24).toLowerCase())
            ? `${allUserText}\n\nResumo editorial: ${d.premise.trim()}`
            : d.premise.trim()
        );
      }
      if (d.suggestedCharacters?.length) {
        setCharacters((prev) => {
          // Mantém pessoas reais já confirmadas manualmente e substitui sugestões antigas pelas atuais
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
      const userNotes = realConversation
        .filter((m) => m.role === 'user')
        .map((m) => m.content)
        .join('\n\n');
      if (userNotes) {
        setPremise(userNotes);
      }
    } finally {
      setChatLoading(false);
    }
  };

  const handleCreateStory = async (e: React.FormEvent) => {
    e.preventDefault();

    // Captura 100% do que a usuária escreveu no chat (inclusive se ainda houver texto digitado não enviado)
    const userChatTexts = chatMessages
      .slice(1)
      .filter((m) => m.role === 'user')
      .map((m) => m.content.trim())
      .filter(Boolean);
    if (chatInput.trim()) {
      userChatTexts.push(chatInput.trim());
    }
    const verbatimBriefing = userChatTexts.join('\n\n');

    const finalPremise =
      premise.trim() && verbatimBriefing && !premise.includes(verbatimBriefing.slice(0, 30))
        ? `${premise.trim()}\n\nNotas exatas da usuária:\n${verbatimBriefing}`
        : premise.trim() || verbatimBriefing;

    const finalTitle =
      title.trim() ||
      (finalPremise ? finalPremise.slice(0, 48) : '') ||
      (modality === 'existing_universe'
        ? `Nova Fanfic — ${universeName || 'Universo'}`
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
      onNotify(`História "${created.title}" criada seguindo exatamente a sua ideia!`);
      onStoryCreated(created.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao criar história.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page-container">
      <header className="page-header">
        <div>
          <div className="page-kicker">Novo Projeto Literário</div>
          <h1 className="page-title">Criar História</h1>
          <div className="editorial-divider" />
          <p className="page-subtitle">
            Escolha a modalidade e comece a partir de uma ideia simples — o restante se constrói
            com você ao longo da leitura.
          </p>
        </div>
      </header>

      {/* 3 Modalidades */}
      <section className="modality-grid">
        <button
          type="button"
          id="modality-existing-universe"
          className={`modality-card ${modality === 'existing_universe' ? 'selected' : ''}`}
          onClick={() => setModality('existing_universe')}
        >
          <span className="modality-icon-medallion">
            <BookMarked size={19} />
          </span>
          <div>
            <h3>Universo Existente</h3>
            <p>Harry Potter, Percy Jackson, séries e livros — com Cânone e AU separados.</p>
          </div>
        </button>

        <button
          type="button"
          id="modality-real-person"
          className={`modality-card ${modality === 'real_person' ? 'selected' : ''}`}
          onClick={() => setModality('real_person')}
        >
          <span className="modality-icon-medallion">
            <UserCheck size={19} />
          </span>
          <div>
            <h3>Pessoas Reais</h3>
            <p>Personalidades públicas em ficção com pesquisa real e adaptações.</p>
          </div>
        </button>

        <button
          type="button"
          id="modality-original"
          className={`modality-card ${modality === 'original' ? 'selected' : ''}`}
          onClick={() => setModality('original')}
        >
          <span className="modality-icon-medallion">
            <Sparkles size={19} />
          </span>
          <div>
            <h3>Totalmente Original</h3>
            <p>Personagens inéditos e universos próprios construídos organicamente.</p>
          </div>
        </button>
      </section>

      {/* Pesquisa de Pessoa Real (quando modalidade = real_person) */}
      {modality === 'real_person' && (
        <section className="card" style={{ marginBottom: 24 }}>
          <h2 className="section-heading">
            <Globe size={18} />
            Identificar Pessoa Pública &amp; Adaptação Ficcional
          </h2>
          <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', marginTop: 0 }}>
            Informe o nome e um contexto (ex.: <em>"Eric Pulgar" + "Flamengo"</em> ou{' '}
            <em>"Marcel" + "Netolab Felipe Neto"</em>). A história será identificada como ficção e a
            profissão aparecerá de forma natural, sem clichês repetitivos.
          </p>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="figure-name-input">Nome da pessoa</label>
              <input
                id="figure-name-input"
                className="input"
                placeholder="Ex.: Eric Pulgar ou Marcel"
                value={figureName}
                onChange={(e) => setFigureName(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="figure-context-input">Contexto / atuação (opcional, ajuda a evitar homônimos)</label>
              <input
                id="figure-context-input"
                className="input"
                placeholder="Ex.: jogador do Flamengo · Netolab / Felipe Neto"
                value={figureContextHint}
                onChange={(e) => setFigureContextHint(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="figure-adaptation-input">
              Adaptação ficcional para esta história (opcional)
            </label>
            <input
              id="figure-adaptation-input"
              className="input"
              placeholder='Ex.: "Na minha história, ele é um pouco mais reservado quando está apaixonado."'
              value={fictionalAdaptation}
              onChange={(e) => setFictionalAdaptation(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            <button
              type="button"
              id="research-person-btn"
              className="btn btn-secondary"
              disabled={!figureName.trim() || researchLoading}
              onClick={handleResearchPerson}
            >
              <Search size={15} />
              {researchLoading ? 'Pesquisando fontes públicas...' : 'Pesquisar em fontes públicas'}
            </button>
          </div>

          {researchResult && (
            <div className="card-blush" style={{ marginTop: 12 }}>
              {researchResult.warning && (
                <p style={{ margin: '0 0 12px', fontSize: '0.86rem', color: 'var(--accent-wine)' }}>
                  {researchResult.warning}
                </p>
              )}

              {researchResult.candidates.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
                  {researchResult.candidates.map((cand) => (
                    <div
                      key={cand.id}
                      className="card"
                      style={{
                        padding: 14,
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 12,
                        alignItems: 'flex-start',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 220 }}>
                        <strong style={{ color: 'var(--accent-wine)' }}>{cand.name}</strong>{' '}
                        <span className="badge" style={{ marginLeft: 6 }}>
                          {cand.sourceName}
                        </span>
                        <div style={{ fontSize: '0.8rem', color: 'var(--accent-soft-red)', marginTop: 3 }}>
                          {cand.profession}
                        </div>
                        <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '6px 0 0' }}>
                          {cand.summary}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => confirmCandidate(cand)}
                      >
                        <CheckCircle2 size={14} />
                        Confirmar esta pessoa
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ borderTop: '1px solid var(--border-soft)', paddingTop: 12 }}>
                <strong style={{ fontSize: '0.84rem', color: 'var(--accent-wine)' }}>
                  Complementar ou cadastrar contexto conhecido manualmente (ótimo para criadores de conteúdo):
                </strong>
                <div className="grid-2" style={{ marginTop: 8 }}>
                  <input
                    className="input"
                    placeholder="Atuação profissional (ex.: Criador / equipe Netolab)"
                    value={manualProfession}
                    onChange={(e) => setManualProfession(e.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="Contexto público conhecido (ex.: trabalha com Felipe Neto na Netolab)"
                    value={manualPublicContext}
                    onChange={(e) => setManualPublicContext(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 10 }}
                  onClick={addManualPublicFigure}
                >
                  Adicionar {figureName || 'pessoa'} com este contexto
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Conversa criativa com a IA */}
      <section className="card" style={{ marginBottom: 24 }}>
        <h2 className="section-heading">
          <Wand2 size={18} />
          Desenvolver Ideia em Conversa (Opcional)
        </h2>
        <div className="chat-transcript">
          {chatMessages.map((msg, idx) => (
            <div key={idx} className={`chat-bubble ${msg.role}`}>
              {msg.content}
            </div>
          ))}
        </div>
        {chatError && <div className="banner banner-error">{chatError}</div>}
        <div className="chat-input-row">
          <textarea
            className="textarea chat-textarea"
            rows={4}
            placeholder="Conte sua ideia com calma — pode escrever vários parágrafos e pular de linha..."
            value={chatInput}
            onChange={(e) => {
              setChatInput(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 220)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                handleSendChat();
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary chat-send-btn"
            disabled={chatLoading || !chatInput.trim()}
            onClick={handleSendChat}
          >
            <Send size={15} />
            {chatLoading ? '...' : 'Enviar'}
          </button>
        </div>
      </section>

      {/* Ficha essencial (rápida e leve) */}
      <form className="card" onSubmit={handleCreateStory}>
        <h2 className="section-heading">
          <Feather size={18} />
          Detalhes Iniciais da História
        </h2>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="story-title-input">Título (opcional — pode alterar depois)</label>
            <input
              id="story-title-input"
              className="input"
              placeholder="Digite um título ou deixe em branco"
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
                  : 'Universo / Cenário'}
            </label>
            <input
              id="story-universe-input"
              className="input"
              placeholder={
                modality === 'existing_universe'
                  ? 'Ex.: Harry Potter · Percy Jackson'
                  : modality === 'real_person'
                    ? 'Ex.: Rio de Janeiro contemporâneo'
                    : 'Ex.: Lisboa contemporânea / Universo Original'
              }
              value={universeName}
              onChange={(e) => {
                setUniverseName(e.target.value);
                setManualUniverseEdited(Boolean(e.target.value.trim()));
              }}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="story-premise-input">Ideia inicial / Premissa</label>
          <textarea
            id="story-premise-input"
            className="textarea"
            placeholder="Descreva livremente o ponto de partida da história, o clima desejado ou os personagens principais..."
            value={premise}
            onChange={(e) => setPremise(e.target.value)}
          />
        </div>

        {characters.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--accent-wine)' }}>
              Personagens já vinculados ({characters.length})
            </label>
            <div className="tag-list" style={{ marginTop: 8 }}>
              {characters.map((c, idx) => (
                <span key={idx} className="tag-chip">
                  {c.name} ({c.origin === 'pessoa_real' ? 'Ficção · Pessoa Real' : c.origin})
                  <button
                    type="button"
                    onClick={() => setCharacters((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ marginBottom: 14 }}
          onClick={() => setShowOptionalSettings((v) => !v)}
        >
          {showOptionalSettings
            ? 'Ocultar configurações opcionais'
            : 'Personalizar configurações opcionais (ritmo, POV, época, gênero)'}
        </button>

        {showOptionalSettings && (
          <div className="card-blush" style={{ marginBottom: 16 }}>
            <div className="grid-3">
              <div className="field">
                <label>Gênero principal</label>
                <input
                  className="input"
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Dinâmica de romance</label>
                <input
                  className="input"
                  value={romanceSubgenre}
                  onChange={(e) => setRomanceSubgenre(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Época / Período</label>
                <input
                  className="input"
                  placeholder="Ex.: 5 anos após a Guerra"
                  value={universeEra}
                  onChange={(e) => setUniverseEra(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Ritmo narrativo</label>
                <select
                  className="select"
                  value={pacing}
                  onChange={(e) => setPacing(e.target.value as StoryPacing)}
                >
                  <option value="lento_detalhado">Lento e detalhado (padrão)</option>
                  <option value="equilibrado">Equilibrado</option>
                  <option value="dinamico">Dinâmico</option>
                </select>
              </div>
              <div className="field">
                <label>Ponto de vista</label>
                <select
                  className="select"
                  value={pov}
                  onChange={(e) => setPov(e.target.value as PointOfView)}
                >
                  <option value="terceira_pessoa_limitada">Terceira pessoa limitada</option>
                  <option value="primeira_pessoa">Primeira pessoa</option>
                  <option value="terceira_pessoa_onisciente">Terceira pessoa onisciente</option>
                  <option value="alternado">Alternado entre protagonistas</option>
                </select>
              </div>
              <div className="field">
                <label>Classificação</label>
                <select
                  className="select"
                  value={rating}
                  onChange={(e) => setRating(e.target.value)}
                >
                  <option value="Livre">Livre</option>
                  <option value="12+">12+</option>
                  <option value="14+">14+</option>
                  <option value="16+">16+</option>
                  <option value="18+">18+ (respeitando limites)</option>
                </select>
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem' }}>
              <input
                type="checkbox"
                checked={illustrationsEnabled}
                onChange={(e) => setIllustrationsEnabled(e.target.checked)}
              />
              Permitir sugestões opcionais de ilustrações 2D semi-realistas em momentos marcantes
            </label>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button
            id="submit-create-story-btn"
            type="submit"
            className="btn btn-primary"
            disabled={submitting}
          >
            <Feather size={16} />
            {submitting ? 'Criando história...' : 'Iniciar História no Estúdio'}
          </button>
        </div>
      </form>
    </div>
  );
};
