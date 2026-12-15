import React, { useState } from 'react';
import { Image as ImageIcon, Plus, Trash2, UserPlus, Sparkles } from 'lucide-react';
import type { Character, CharacterOrigin, CharacterRole, StoryDetail } from '@shared/types';
import { StorySubNav, type StoryTab } from '../components/StorySubNav';
import { api } from '../services/api';

interface Props {
  story: StoryDetail;
  onRefresh: () => Promise<void>;
  onSelectTab: (tab: StoryTab) => void;
  onNotify: (msg: string) => void;
}

const ROLE_LABELS: Record<CharacterRole, string> = {
  protagonista: 'Protagonista',
  par_romantico: 'Par Romântico',
  amigo: 'Amigo(a)',
  familia: 'Família',
  colega: 'Colega',
  antagonista: 'Antagonista',
  secundario: 'Secundário',
};

const emptyForm = () => ({
  name: '',
  role: 'protagonista' as CharacterRole,
  origin: 'original' as CharacterOrigin,
  age: '',
  profession: '',
  publicContext: '',
  fictionalAdaptations: '',
  personality: '',
  backstory: '',
  familyRelations: '',
  friendships: '',
  romanticDynamics: '',
  hobbiesAndInterests: '',
  goals: '',
  fearsAndFlaws: '',
  currentState: '',
  hair: '',
  eyeColor: '',
  skinTone: '',
  faceShape: '',
  physicalTraits: '',
  signatureClothing: '',
  distinctiveElements: '',
});

export const CharactersPage: React.FC<Props> = ({ story, onRefresh, onSelectTab, onNotify }) => {
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [generatingPortraitFor, setGeneratingPortraitFor] = useState<string | null>(null);

  const startCreate = () => {
    setEditingId(null);
    setForm(emptyForm());
    setShowForm(true);
  };

  const startEdit = (c: Character) => {
    setEditingId(c.id);
    setForm({
      name: c.name,
      role: c.role,
      origin: c.origin,
      age: c.age || '',
      profession: c.profession || '',
      publicContext: c.publicContext || '',
      fictionalAdaptations: c.fictionalAdaptations || '',
      personality: c.personality,
      backstory: c.backstory,
      familyRelations: c.familyRelations,
      friendships: c.friendships,
      romanticDynamics: c.romanticDynamics,
      hobbiesAndInterests: c.hobbiesAndInterests,
      goals: c.goals,
      fearsAndFlaws: c.fearsAndFlaws,
      currentState: c.currentState,
      hair: c.visualProfile.hair,
      eyeColor: c.visualProfile.eyeColor,
      skinTone: c.visualProfile.skinTone,
      faceShape: c.visualProfile.faceShape,
      physicalTraits: c.visualProfile.physicalTraits,
      signatureClothing: c.visualProfile.signatureClothing,
      distinctiveElements: c.visualProfile.distinctiveElements,
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const payload: Partial<Character> & { name: string } = {
      name: form.name.trim(),
      role: form.role,
      origin: form.origin,
      age: form.age,
      profession: form.profession,
      publicContext: form.publicContext,
      fictionalAdaptations: form.fictionalAdaptations,
      personality: form.personality,
      backstory: form.backstory,
      familyRelations: form.familyRelations,
      friendships: form.friendships,
      romanticDynamics: form.romanticDynamics,
      hobbiesAndInterests: form.hobbiesAndInterests,
      goals: form.goals,
      fearsAndFlaws: form.fearsAndFlaws,
      currentState: form.currentState,
      visualProfile: {
        hair: form.hair,
        eyeColor: form.eyeColor,
        skinTone: form.skinTone,
        faceShape: form.faceShape,
        physicalTraits: form.physicalTraits,
        signatureClothing: form.signatureClothing,
        distinctiveElements: form.distinctiveElements,
      },
    };

    if (editingId) {
      await api.updateCharacter(story.id, editingId, payload);
      onNotify(`Personagem "${form.name}" atualizado(a) com consistência visual.`);
    } else {
      await api.createCharacter(story.id, payload);
      onNotify(`Personagem "${form.name}" adicionado(a) à história.`);
    }
    setShowForm(false);
    setEditingId(null);
    await onRefresh();
  };

  const handleGeneratePortrait = async (char: Character) => {
    setGeneratingPortraitFor(char.id);
    try {
      await api.generateIllustration(story.id, {
        type: 'retrato',
        title: `Retrato — ${char.name}`,
        sceneDescription: `Retrato editorial expressivo de ${char.name}${
          char.personality ? `, transmitindo ${char.personality}` : ''
        }.`,
        characterIds: [char.id],
      });
      await onRefresh();
      onNotify(`Retrato de ${char.name} gerado respeitando a ficha visual!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao gerar retrato.');
    } finally {
      setGeneratingPortraitFor(null);
    }
  };

  return (
    <div className="page-container">
      <StorySubNav story={story} activeTab="characters" onSelectTab={onSelectTab} />

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 20,
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
          Registre personalidade, relações, profissão e <strong>Ficha de Consistência Visual</strong>{' '}
          para manter a mesma aparência em todas as ilustrações da história.
        </p>
        <button className="btn btn-primary" onClick={startCreate}>
          <UserPlus size={16} /> Novo Personagem
        </button>
      </div>

      {showForm && (
        <form className="card" style={{ marginBottom: 24 }} onSubmit={handleSubmit}>
          <h2 className="section-heading">
            {editingId ? `Editar ${form.name}` : 'Cadastrar Personagem'}
          </h2>

          <div className="grid-3">
            <div className="field">
              <label>Nome</label>
              <input
                className="input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label>Papel na narrativa</label>
              <select
                className="select"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as CharacterRole })}
              >
                {Object.entries(ROLE_LABELS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Origem</label>
              <select
                className="select"
                value={form.origin}
                onChange={(e) => setForm({ ...form, origin: e.target.value as CharacterOrigin })}
              >
                <option value="original">Original</option>
                <option value="canone">Cânone do universo</option>
                <option value="pessoa_real">Pessoa real (adaptação ficcional)</option>
              </select>
            </div>
          </div>

          <div className="grid-3">
            <div className="field">
              <label>Idade</label>
              <input
                className="input"
                placeholder="Ex.: 27 anos"
                value={form.age}
                onChange={(e) => setForm({ ...form, age: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Profissão / Ocupação</label>
              <input
                className="input"
                placeholder="Ex.: Bailarina · Arquiteta · Escritor"
                value={form.profession}
                onChange={(e) => setForm({ ...form, profession: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Estado atual na trama</label>
              <input
                className="input"
                value={form.currentState}
                onChange={(e) => setForm({ ...form, currentState: e.target.value })}
              />
            </div>
          </div>

          {form.origin === 'pessoa_real' && (
            <div className="grid-2">
              <div className="field">
                <label>Contexto público confirmado</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 70 }}
                  value={form.publicContext}
                  onChange={(e) => setForm({ ...form, publicContext: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Adaptações ficcionais desta história</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 70 }}
                  placeholder='Ex.: "Mais reservado quando está apaixonado"'
                  value={form.fictionalAdaptations}
                  onChange={(e) => setForm({ ...form, fictionalAdaptations: e.target.value })}
                />
              </div>
            </div>
          )}

          <div className="grid-2">
            <div className="field">
              <label>Personalidade</label>
              <textarea
                className="textarea"
                style={{ minHeight: 72 }}
                value={form.personality}
                onChange={(e) => setForm({ ...form, personality: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Passado / História pessoal</label>
              <textarea
                className="textarea"
                style={{ minHeight: 72 }}
                value={form.backstory}
                onChange={(e) => setForm({ ...form, backstory: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Família &amp; Amizades (Mundo Vivo)</label>
              <input
                className="input"
                placeholder="Ex.: Irmã caçula Sofia; melhor amiga Camila"
                value={form.friendships}
                onChange={(e) => setForm({ ...form, friendships: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Objetivos, Medos &amp; Defeitos</label>
              <input
                className="input"
                value={form.fearsAndFlaws}
                onChange={(e) => setForm({ ...form, fearsAndFlaws: e.target.value })}
              />
            </div>
          </div>

          {/* Ficha de Consistência Visual */}
          <div className="card-blush" style={{ marginTop: 10, marginBottom: 16 }}>
            <h3 style={{ margin: '0 0 10px', fontFamily: 'var(--font-display)', color: 'var(--accent-wine)' }}>
              <Sparkles size={16} style={{ verticalAlign: -2, marginRight: 6 }} />
              Ficha de Consistência Visual (para ilustrações 2D semi-realistas)
            </h3>
            <div className="grid-3">
              <div className="field">
                <label>Cabelo</label>
                <input
                  className="input"
                  placeholder="Ex.: Castanho escuro ondulado até os ombros"
                  value={form.hair}
                  onChange={(e) => setForm({ ...form, hair: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Cor dos olhos</label>
                <input
                  className="input"
                  placeholder="Ex.: Mel esverdeados expressivos"
                  value={form.eyeColor}
                  onChange={(e) => setForm({ ...form, eyeColor: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Tom de pele</label>
                <input
                  className="input"
                  placeholder="Ex.: Morena clara dourada"
                  value={form.skinTone}
                  onChange={(e) => setForm({ ...form, skinTone: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Formato do rosto</label>
                <input
                  className="input"
                  placeholder="Ex.: Oval delicado, sobrancelhas marcadas"
                  value={form.faceShape}
                  onChange={(e) => setForm({ ...form, faceShape: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Características físicas</label>
                <input
                  className="input"
                  placeholder="Ex.: Alta, postura de bailarina, sardas sutis"
                  value={form.physicalTraits}
                  onChange={(e) => setForm({ ...form, physicalTraits: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Vestimentas &amp; elementos marcantes</label>
                <input
                  className="input"
                  placeholder="Ex.: Casacos leves em off-white, colar dourado fino"
                  value={form.signatureClothing}
                  onChange={(e) => setForm({ ...form, signatureClothing: e.target.value })}
                />
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <button type="submit" className="btn btn-primary">
              <Plus size={15} /> {editingId ? 'Salvar Personagem' : 'Adicionar Personagem'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setShowForm(false)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {story.characters.length === 0 ? (
        <div className="empty-state">
          <h3>Nenhum personagem cadastrado ainda</h3>
          <p>
            Você pode cadastrar personagens agora ou deixar que surjam organicamente durante os
            capítulos.
          </p>
          <button className="btn btn-primary" onClick={startCreate}>
            <UserPlus size={16} /> Cadastrar primeiro personagem
          </button>
        </div>
      ) : (
        <div className="grid-2">
          {story.characters.map((c) => (
            <article key={c.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
                {c.portraitUrl ? (
                  <img
                    src={c.portraitUrl}
                    alt={c.name}
                    style={{
                      width: 72,
                      height: 88,
                      objectFit: 'cover',
                      borderRadius: 12,
                      border: '1px solid var(--border-soft)',
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: 72,
                      height: 88,
                      borderRadius: 12,
                      background: 'var(--bg-blush)',
                      display: 'grid',
                      placeItems: 'center',
                      fontFamily: 'var(--font-display)',
                      fontSize: '1.8rem',
                      color: 'var(--accent-wine)',
                      flexShrink: 0,
                    }}
                  >
                    {c.name.charAt(0).toUpperCase()}
                  </div>
                )}

                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                    <span className="badge badge-accent">{ROLE_LABELS[c.role]}</span>
                    <span className="badge">{c.origin}</span>
                    {c.age && <span className="badge">{c.age}</span>}
                  </div>
                  <h3 style={{ margin: '2px 0', fontFamily: 'var(--font-display)', fontSize: '1.4rem', color: 'var(--accent-wine)' }}>
                    {c.name}
                  </h3>
                  {c.profession && (
                    <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                      {c.profession}
                    </div>
                  )}
                </div>
              </div>

              {c.personality && (
                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                  <strong>Personalidade:</strong> {c.personality}
                </p>
              )}

              {c.fictionalAdaptations && (
                <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--accent-wine)' }}>
                  <strong>Adaptação ficcional:</strong> {c.fictionalAdaptations}
                </p>
              )}

              {(c.visualProfile.hair || c.visualProfile.eyeColor || c.visualProfile.skinTone) && (
                <div className="card-blush" style={{ padding: 10, fontSize: '0.8rem' }}>
                  <strong>Consistência visual:</strong>{' '}
                  {[
                    c.visualProfile.hair && `Cabelo ${c.visualProfile.hair}`,
                    c.visualProfile.eyeColor && `Olhos ${c.visualProfile.eyeColor}`,
                    c.visualProfile.skinTone && `Pele ${c.visualProfile.skinTone}`,
                    c.visualProfile.signatureClothing && `Estilo: ${c.visualProfile.signatureClothing}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, marginTop: 'auto', flexWrap: 'wrap' }}>
                <button className="btn btn-secondary btn-sm" onClick={() => startEdit(c)}>
                  Editar ficha
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  disabled={generatingPortraitFor === c.id}
                  onClick={() => handleGeneratePortrait(c)}
                >
                  <ImageIcon size={14} />
                  {generatingPortraitFor === c.id ? 'Gerando...' : 'Gerar retrato 2D'}
                </button>
                <button
                  className="btn btn-danger btn-sm"
                  style={{ marginLeft: 'auto' }}
                  onClick={async () => {
                    if (!window.confirm(`Remover ${c.name} desta história?`)) return;
                    await api.deleteCharacter(story.id, c.id);
                    await onRefresh();
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
