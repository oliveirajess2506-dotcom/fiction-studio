import React, { useState } from 'react';
import { BookMarked, Clock, Compass, Plus, Trash2, CheckCircle2 } from 'lucide-react';
import type {
  LifeDimension,
  MemoryCategory,
  MemoryLayer,
  StoryDetail,
  TimeSkipValidationResult,
} from '@shared/types';
import { StorySubNav, type StoryTab } from '../components/StorySubNav';
import { api } from '../services/api';

interface Props {
  story: StoryDetail;
  onRefresh: () => Promise<void>;
  onSelectTab: (tab: StoryTab) => void;
  onNotify: (msg: string) => void;
}

const LAYER_LABELS: Record<MemoryLayer, string> = {
  canone: 'Cânone (Obra Original)',
  alteracao_fanfic: 'Alterações da Fanfic',
  criacao_original: 'Criações Originais & Continuidade',
};

const DIMENSION_LABELS: Record<LifeDimension, string> = {
  vida_amorosa: 'Vida Amorosa',
  amizades: 'Amizades',
  familia: 'Família',
  profissao: 'Profissão',
  estudos: 'Estudos',
  hobbies: 'Hobbies',
  objetivos: 'Objetivos Individuais',
  problemas_pessoais: 'Problemas Pessoais',
  rotina: 'Rotina Cotidiana',
};

export const NotebookPage: React.FC<Props> = ({ story, onRefresh, onSelectTab, onNotify }) => {
  const [subTab, setSubTab] = useState<'memory' | 'timeline' | 'living_world' | 'overview'>('memory');

  // Nova entrada de memória
  const [memLayer, setMemLayer] = useState<MemoryLayer>(
    story.modality === 'existing_universe' ? 'canone' : 'criacao_original'
  );
  const [memCategory, setMemCategory] = useState<MemoryCategory>('acontecimento');
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');

  // Novo evento cronológico
  const [tlDate, setTlDate] = useState('');
  const [tlTimeOfDay, setTlTimeOfDay] = useState('');
  const [tlTitle, setTlTitle] = useState('');
  const [tlDesc, setTlDesc] = useState('');

  // Novo projeto / etapa profissional
  const [projOwner, setProjOwner] = useState('');
  const [projTitle, setProjTitle] = useState('');
  const [projStage, setProjStage] = useState('');
  const [projCompleted, setProjCompleted] = useState('');
  const [projRemaining, setProjRemaining] = useState('');
  const [projDuration, setProjDuration] = useState('');

  // Teste de salto temporal
  const [skipQuery, setSkipQuery] = useState('');
  const [skipResult, setSkipResult] = useState<TimeSkipValidationResult | null>(null);

  // Novo subplot (Mundo Vivo)
  const [subDimension, setSubDimension] = useState<LifeDimension>('amizades');
  const [subTitle, setSubTitle] = useState('');
  const [subChars, setSubChars] = useState('');
  const [subSummary, setSubSummary] = useState('');

  // Resumo editável
  const [premise, setPremise] = useState(story.premise);
  const [currentDate, setCurrentDate] = useState(story.currentStoryDate);
  const [relTimeline, setRelTimeline] = useState(story.relationshipTimeline);

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memTitle.trim() || !memContent.trim()) return;
    await api.addMemory(story.id, {
      layer: memLayer,
      category: memCategory,
      title: memTitle.trim(),
      content: memContent.trim(),
      importance: 'alta',
    });
    setMemTitle('');
    setMemContent('');
    await onRefresh();
    onNotify('Registro salvo no Caderno desta história.');
  };

  const handleAddTimeline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tlDate.trim() || !tlTitle.trim()) return;
    await api.addTimelineEvent(story.id, {
      storyDateLabel: tlDate.trim(),
      timeOfDay: tlTimeOfDay.trim(),
      title: tlTitle.trim(),
      description: tlDesc.trim(),
    });
    setTlDate('');
    setTlTimeOfDay('');
    setTlTitle('');
    setTlDesc('');
    await onRefresh();
    onNotify('Marco cronológico registrado.');
  };

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projOwner.trim() || !projTitle.trim() || !projStage.trim()) return;
    await api.upsertProject(story.id, {
      ownerCharacterName: projOwner.trim(),
      projectTitle: projTitle.trim(),
      domain: 'profissao',
      currentStage: projStage.trim(),
      completedMilestones: projCompleted
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      remainingMilestones: projRemaining
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      expectedDurationLabel: projDuration.trim(),
      lastUpdatedStoryDate: story.currentStoryDate,
    });
    setProjOwner('');
    setProjTitle('');
    setProjStage('');
    setProjCompleted('');
    setProjRemaining('');
    setProjDuration('');
    await onRefresh();
    onNotify('Projeto e etapas salvos para controle cronológico.');
  };

  const handleCheckSkip = async () => {
    if (!skipQuery.trim()) return;
    const res = await api.validateTimeSkip(story.id, skipQuery.trim());
    setSkipResult(res);
  };

  const handleAddSubplot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subTitle.trim()) return;
    await api.upsertSubplot(story.id, {
      dimension: subDimension,
      title: subTitle.trim(),
      involvedCharacters: subChars
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      status: 'ativa',
      summary: subSummary.trim(),
    });
    setSubTitle('');
    setSubChars('');
    setSubSummary('');
    await onRefresh();
    onNotify('Trama secundária adicionada ao Mundo Vivo.');
  };

  const handleSaveOverview = async () => {
    await api.updateStory(story.id, {
      premise,
      currentStoryDate: currentDate,
      relationshipTimeline: relTimeline,
    });
    await onRefresh();
    onNotify('Resumo da história atualizado.');
  };

  return (
    <div className="page-container">
      <StorySubNav story={story} activeTab="notebook" onSelectTab={onSelectTab} />

      <div className="banner">
        <div>
          <strong style={{ color: 'var(--accent-wine)' }}>
            Memória Individual Isolada (ID: {story.id.slice(0, 8)}…)
          </strong>
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
            Tudo registrado neste Caderno pertence exclusivamente a &ldquo;{story.title}&rdquo; e
            jamais se mistura com outras fanfics, mesmo que pertençam ao mesmo universo.
          </div>
        </div>
      </div>

      <div className="tabs-bar">
        <button
          className={`tab-btn ${subTab === 'memory' ? 'active' : ''}`}
          onClick={() => setSubTab('memory')}
        >
          <BookMarked size={14} /> Memória em 3 Camadas ({story.memories.length})
        </button>
        <button
          className={`tab-btn ${subTab === 'timeline' ? 'active' : ''}`}
          onClick={() => setSubTab('timeline')}
        >
          <Clock size={14} /> Cronologia &amp; Projetos ({story.timeline.length})
        </button>
        <button
          className={`tab-btn ${subTab === 'living_world' ? 'active' : ''}`}
          onClick={() => setSubTab('living_world')}
        >
          <Compass size={14} /> Mundo Vivo ({story.subplots.length})
        </button>
        <button
          className={`tab-btn ${subTab === 'overview' ? 'active' : ''}`}
          onClick={() => setSubTab('overview')}
        >
          Premissa &amp; Estado
        </button>
      </div>

      {subTab === 'memory' && (
        <div>
          <form className="card" style={{ marginBottom: 22 }} onSubmit={handleAddMemory}>
            <h2 className="section-heading">Adicionar Fato ao Caderno</h2>
            <div className="grid-3">
              <div className="field">
                <label>Camada narrativa (nunca mistura)</label>
                <select
                  className="select"
                  value={memLayer}
                  onChange={(e) => setMemLayer(e.target.value as MemoryLayer)}
                >
                  <option value="canone">1. Cânone (obra original)</option>
                  <option value="alteracao_fanfic">2. Alterações da fanfic</option>
                  <option value="criacao_original">3. Criações originais &amp; fatos</option>
                </select>
              </div>
              <div className="field">
                <label>Categoria</label>
                <select
                  className="select"
                  value={memCategory}
                  onChange={(e) => setMemCategory(e.target.value as MemoryCategory)}
                >
                  <option value="acontecimento">Acontecimento</option>
                  <option value="segredo">Segredo</option>
                  <option value="revelacao">Revelação</option>
                  <option value="conflito">Conflito</option>
                  <option value="relacionamento">Relacionamento</option>
                  <option value="decisao_usuaria">Decisão da usuária</option>
                  <option value="estado_atual">Estado atual</option>
                  <option value="regra_universo">Regra do universo</option>
                </select>
              </div>
              <div className="field">
                <label>Título curto</label>
                <input
                  className="input"
                  placeholder="Ex.: Promessa feita na chuva"
                  value={memTitle}
                  onChange={(e) => setMemTitle(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="field">
              <label>Detalhes para continuidade</label>
              <textarea
                className="textarea"
                placeholder="Descreva o fato, segredo ou alteração para que a IA sempre respeite..."
                value={memContent}
                onChange={(e) => setMemContent(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary btn-sm">
              <Plus size={14} /> Salvar no Caderno
            </button>
          </form>

          <div className="grid-3">
            {(['canone', 'alteracao_fanfic', 'criacao_original'] as MemoryLayer[]).map((layer) => {
              const items = story.memories.filter((m) => m.layer === layer);
              return (
                <div key={layer} className="card">
                  <h3 style={{ margin: '0 0 12px', fontFamily: 'var(--font-display)', color: 'var(--accent-wine)' }}>
                    {LAYER_LABELS[layer]}
                  </h3>
                  {items.length === 0 ? (
                    <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                      Nenhum registro nesta camada ainda.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {items.map((m) => (
                        <div key={m.id} className="card-blush" style={{ padding: 12 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                            <strong style={{ fontSize: '0.88rem', color: 'var(--accent-wine)' }}>
                              {m.title}
                            </strong>
                            <button
                              className="btn btn-ghost btn-sm"
                              style={{ padding: '2px 6px' }}
                              onClick={async () => {
                                await api.deleteMemory(story.id, m.id);
                                await onRefresh();
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                          <span className="badge" style={{ margin: '4px 0 6px' }}>
                            {m.category}
                          </span>
                          <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                            {m.content}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === 'timeline' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          {/* Validador de Salto Temporal */}
          <div className="card">
            <h2 className="section-heading">Validador de Salto Temporal &amp; Etapas</h2>
            <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginTop: 0 }}>
              Teste como um avanço de dias ou meses impacta os projetos e prazos em andamento antes
              de escrever o próximo capítulo.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <input
                className="input"
                placeholder='Ex.: "Avançar 3 meses, obra chegando à fase final"'
                value={skipQuery}
                onChange={(e) => setSkipQuery(e.target.value)}
              />
              <button className="btn btn-secondary" onClick={handleCheckSkip}>
                Simular salto
              </button>
            </div>
            {skipResult && (
              <div className="card-blush" style={{ marginTop: 12 }}>
                <div style={{ fontWeight: 600, color: 'var(--accent-wine)', marginBottom: 6 }}>
                  {skipResult.requiresConfirmation
                    ? 'Confirmação recomendada para preservar cronologia'
                    : 'Salto coerente com a cronologia atual'}
                </div>
                {skipResult.warnings.map((w, i) => (
                  <p key={i} style={{ margin: '4px 0', fontSize: '0.85rem' }}>
                    • {w}
                  </p>
                ))}
                {skipResult.affectedProjects.map((p) => (
                  <p key={p.projectId} style={{ margin: '4px 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                    <strong>{p.projectTitle} ({p.ownerCharacterName}):</strong> {p.assessment}
                  </p>
                ))}
              </div>
            )}
          </div>

          <div className="grid-2">
            {/* Projetos com etapas */}
            <div className="card">
              <h2 className="section-heading">Projetos, Obras &amp; Prazos</h2>
              <form onSubmit={handleAddProject} style={{ marginBottom: 16 }}>
                <div className="grid-2">
                  <div className="field">
                    <label>Personagem</label>
                    <input
                      className="input"
                      placeholder="Ex.: Clara (Arquiteta)"
                      value={projOwner}
                      onChange={(e) => setProjOwner(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Projeto / Compromisso</label>
                    <input
                      className="input"
                      placeholder="Ex.: Reforma da Galeria Aurora"
                      value={projTitle}
                      onChange={(e) => setProjTitle(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label>Etapa atual</label>
                    <input
                      className="input"
                      placeholder="Ex.: Estrutura e elétrica"
                      value={projStage}
                      onChange={(e) => setProjStage(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Prazo previsto</label>
                    <input
                      className="input"
                      placeholder="Ex.: 6 meses"
                      value={projDuration}
                      onChange={(e) => setProjDuration(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field">
                  <label>Etapas concluídas (separadas por vírgula)</label>
                  <input
                    className="input"
                    placeholder="Projeto arquitetônico, Demolição"
                    value={projCompleted}
                    onChange={(e) => setProjCompleted(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Etapas que ainda faltam (separadas por vírgula)</label>
                  <input
                    className="input"
                    placeholder="Revestimento, Marcenaria, Iluminação, Vistoria final"
                    value={projRemaining}
                    onChange={(e) => setProjRemaining(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary btn-sm">
                  <Plus size={14} /> Registrar Projeto
                </button>
              </form>

              {story.projects.map((p) => (
                <div key={p.id} className="card-blush" style={{ padding: 14, marginBottom: 10 }}>
                  <strong style={{ color: 'var(--accent-wine)' }}>
                    {p.projectTitle} — {p.ownerCharacterName}
                  </strong>
                  <div style={{ fontSize: '0.82rem', marginTop: 4 }}>
                    <strong>Etapa atual:</strong> {p.currentStage} ({p.expectedDurationLabel})
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                    Concluído: {p.completedMilestones.join(', ') || '—'}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--accent-soft-red)', marginTop: 2 }}>
                    Falta: {p.remainingMilestones.join(', ') || 'Concluído'}
                  </div>
                </div>
              ))}
            </div>

            {/* Linha do Tempo */}
            <div className="card">
              <h2 className="section-heading">Linha do Tempo</h2>
              <form onSubmit={handleAddTimeline} style={{ marginBottom: 16 }}>
                <div className="grid-2">
                  <div className="field">
                    <label>Data / Marco</label>
                    <input
                      className="input"
                      placeholder="Ex.: 14 de Outubro, Ano 1"
                      value={tlDate}
                      onChange={(e) => setTlDate(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Horário / Período</label>
                    <input
                      className="input"
                      placeholder="Ex.: Fim de tarde"
                      value={tlTimeOfDay}
                      onChange={(e) => setTlTimeOfDay(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field">
                  <label>Evento</label>
                  <input
                    className="input"
                    placeholder="Ex.: Reencontro na livraria"
                    value={tlTitle}
                    onChange={(e) => setTlTitle(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>Descrição</label>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 68 }}
                    value={tlDesc}
                    onChange={(e) => setTlDesc(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary btn-sm">
                  <Plus size={14} /> Adicionar Marco
                </button>
              </form>

              {story.timeline.map((ev) => (
                <div key={ev.id} className="card-blush" style={{ padding: 12, marginBottom: 8 }}>
                  <span className="badge badge-accent">
                    {ev.storyDateLabel} {ev.timeOfDay ? `· ${ev.timeOfDay}` : ''}
                  </span>
                  <strong style={{ display: 'block', marginTop: 4, color: 'var(--accent-wine)' }}>
                    {ev.title}
                  </strong>
                  <p style={{ margin: '4px 0 0', fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                    {ev.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'living_world' && (
        <div>
          <form className="card" style={{ marginBottom: 22 }} onSubmit={handleAddSubplot}>
            <h2 className="section-heading">Mundo Vivo — Linhas Narrativas Além do Romance</h2>
            <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginTop: 0 }}>
              Registre amizades com histórias próprias, vida profissional, família, hobbies e rotina
              para que o universo permaneça vivo mesmo quando o romance avança.
            </p>
            <div className="grid-3">
              <div className="field">
                <label>Dimensão da vida</label>
                <select
                  className="select"
                  value={subDimension}
                  onChange={(e) => setSubDimension(e.target.value as LifeDimension)}
                >
                  {Object.entries(DIMENSION_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Título da trama</label>
                <input
                  className="input"
                  placeholder="Ex.: Mudança de carreira da melhor amiga"
                  value={subTitle}
                  onChange={(e) => setSubTitle(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Personagens envolvidos</label>
                <input
                  className="input"
                  placeholder="Nomes separados por vírgula"
                  value={subChars}
                  onChange={(e) => setSubChars(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label>Situação atual</label>
              <textarea
                className="textarea"
                style={{ minHeight: 72 }}
                value={subSummary}
                onChange={(e) => setSubSummary(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary btn-sm">
              <Plus size={14} /> Adicionar ao Mundo Vivo
            </button>
          </form>

          <div className="grid-2">
            {story.subplots.map((sub) => (
              <div key={sub.id} className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="badge badge-accent">{DIMENSION_LABELS[sub.dimension]}</span>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={async () => {
                      await api.deleteSubplot(story.id, sub.id);
                      await onRefresh();
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <h3 style={{ margin: '8px 0 4px', fontFamily: 'var(--font-display)', color: 'var(--accent-wine)' }}>
                  {sub.title}
                </h3>
                {sub.involvedCharacters.length > 0 && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: 6 }}>
                    Envolvidos: {sub.involvedCharacters.join(', ')}
                  </div>
                )}
                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                  {sub.summary}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'overview' && (
        <div className="card">
          <h2 className="section-heading">Estado Atual &amp; Premissa</h2>
          <div className="grid-2">
            <div className="field">
              <label>Data atual na história</label>
              <input
                className="input"
                value={currentDate}
                onChange={(e) => setCurrentDate(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Linha do relacionamento principal</label>
              <input
                className="input"
                value={relTimeline}
                onChange={(e) => setRelTimeline(e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label>Premissa da narrativa</label>
            <textarea
              className="textarea"
              value={premise}
              onChange={(e) => setPremise(e.target.value)}
            />
          </div>
          <button className="btn btn-primary" onClick={handleSaveOverview}>
            <CheckCircle2 size={15} /> Salvar Alterações
          </button>
        </div>
      )}
    </div>
  );
};
