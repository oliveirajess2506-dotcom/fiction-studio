import React, { useState } from 'react';
import { BookImage, Check, Image as ImageIcon, Sparkles, Trash2, Upload } from 'lucide-react';
import type { IllustrationType, StoryDetail } from '@shared/types';
import { StorySubNav, type StoryTab } from '../components/StorySubNav';
import { api } from '../services/api';

interface Props {
  story: StoryDetail;
  onRefresh: () => Promise<void>;
  onSelectTab: (tab: StoryTab) => void;
  onNotify: (msg: string) => void;
}

const ILLUST_TYPES: Array<[IllustrationType, string]> = [
  ['capa', 'Capa do livro'],
  ['retrato', 'Retrato de personagem'],
  ['cena_romantica', 'Momento romântico'],
  ['primeiro_beijo', 'Primeiro beijo'],
  ['reencontro', 'Reencontro'],
  ['descoberta', 'Descoberta'],
  ['momento_dramatico', 'Momento dramático'],
  ['cena_importante', 'Cena importante'],
];

export const GalleryPage: React.FC<Props> = ({ story, onRefresh, onSelectTab, onNotify }) => {
  const [type, setType] = useState<IllustrationType>('capa');
  const [title, setTitle] = useState('');
  const [sceneDescription, setSceneDescription] = useState('');
  const [selectedCharIds, setSelectedCharIds] = useState<string[]>([]);
  const [setAsCover, setSetAsCover] = useState(true);
  const [generating, setGenerating] = useState(false);

  const [styleNotes, setStyleNotes] = useState(story.visualStyleNotes);

  const toggleChar = (id: string) => {
    setSelectedCharIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !sceneDescription.trim()) return;
    setGenerating(true);
    try {
      await api.generateIllustration(story.id, {
        type,
        title: title.trim(),
        sceneDescription: sceneDescription.trim(),
        characterIds: selectedCharIds,
        setAsCover: setAsCover || type === 'capa',
      });
      setTitle('');
      setSceneDescription('');
      await onRefresh();
      onNotify('Ilustração 2D gerada e adicionada à Galeria!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao gerar ilustração.');
    } finally {
      setGenerating(false);
    }
  };

  const handleUploadFile = async (
    file: File | undefined,
    purpose: 'visual_reference' | 'cover' | 'gallery'
  ) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('image', file);
    fd.append('purpose', purpose);
    fd.append('title', purpose === 'cover' ? `Capa — ${story.title}` : file.name);
    try {
      await api.uploadIllustration(story.id, fd);
      await onRefresh();
      onNotify(
        purpose === 'visual_reference'
          ? 'Referência visual da história anexada!'
          : purpose === 'cover'
            ? 'Capa personalizada salva!'
            : 'Ilustração adicionada à Galeria!'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao enviar imagem.');
    }
  };

  const handleSaveStyleGuide = async () => {
    await api.updateStory(story.id, { visualStyleNotes: styleNotes });
    await onRefresh();
    onNotify('Identidade visual da história atualizada.');
  };

  return (
    <div className="page-container">
      <StorySubNav story={story} activeTab="gallery" onSelectTab={onSelectTab} />

      {/* Identidade Visual e Imagem de Referência da Usuária */}
      <section className="card" style={{ marginBottom: 22 }}>
        <h2 className="section-heading">
          <Sparkles size={18} />
          Identidade Visual da História (2D Semi-Realista Editorial)
        </h2>
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <div>
            <div className="field">
              <label>Diretrizes visuais fixas desta história</label>
              <textarea
                className="textarea"
                value={styleNotes}
                onChange={(e) => setStyleNotes(e.target.value)}
              />
              <span className="field-hint">
                Estilo padrão: pintura digital 2D semi-realista editorial (romance/webtoon). Proíbe
                fotografias, fotorrealismo, 3D e cartoon infantil.
              </span>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={handleSaveStyleGuide}>
              <Check size={14} /> Salvar diretriz visual
            </button>
          </div>

          <div className="card-blush">
            <strong style={{ color: 'var(--accent-wine)', display: 'block', marginBottom: 6 }}>
              Imagem de Referência Visual da Usuária
            </strong>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '0 0 12px' }}>
              Anexe sua imagem de referência do traço 2D semi-realista desejado para manter a
              identidade artística única desta história.
            </p>
            {story.visualStyleReferenceUrl && (
              <img
                src={story.visualStyleReferenceUrl}
                alt="Referência visual da história"
                style={{
                  width: '100%',
                  maxHeight: 200,
                  objectFit: 'cover',
                  borderRadius: 10,
                  marginBottom: 10,
                }}
              />
            )}
            <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={14} />
              {story.visualStyleReferenceUrl
                ? 'Trocar referência visual'
                : 'Anexar imagem de referência'}
              <input
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => handleUploadFile(e.target.files?.[0], 'visual_reference')}
              />
            </label>
          </div>
        </div>
      </section>

      {/* Gerador de Capas e Ilustrações */}
      <form className="card" style={{ marginBottom: 24 }} onSubmit={handleGenerate}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            marginBottom: 12,
          }}
        >
          <h2 className="section-heading" style={{ margin: 0 }}>
            <BookImage size={18} />
            Gerar Nova Capa ou Ilustração de Cena
          </h2>
          <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> Enviar capa pronta do dispositivo
            <input
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => handleUploadFile(e.target.files?.[0], 'cover')}
            />
          </label>
        </div>

        <div className="grid-2">
          <div className="field">
            <label>Tipo de ilustração</label>
            <select
              className="select"
              value={type}
              onChange={(e) => setType(e.target.value as IllustrationType)}
            >
              {ILLUST_TYPES.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Título da ilustração</label>
            <input
              className="input"
              placeholder="Ex.: O Reencontro na Chuva"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="field">
          <label>Descrição da cena</label>
          <textarea
            className="textarea"
            placeholder="Descreva a atmosfera, iluminação, cenário e emoção dos personagens..."
            value={sceneDescription}
            onChange={(e) => setSceneDescription(e.target.value)}
            required
          />
        </div>

        {story.characters.length > 0 && (
          <div className="field">
            <label>Personagens na cena (trava a consistência visual automaticamente)</label>
            <div className="tag-list">
              {story.characters.map((c) => {
                const active = selectedCharIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`btn btn-sm ${active ? 'btn-wine' : 'btn-secondary'}`}
                    onClick={() => toggleChar(c.id)}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem' }}>
            <input
              type="checkbox"
              checked={setAsCover}
              onChange={(e) => setSetAsCover(e.target.checked)}
            />
            Definir como capa da história
          </label>
          <button type="submit" className="btn btn-primary" disabled={generating}>
            <ImageIcon size={16} />
            {generating ? 'Gerando ilustração 2D...' : 'Gerar Ilustração com IA'}
          </button>
        </div>
      </form>

      {/* Galeria da História */}
      <h2 className="section-heading">Galeria desta História ({story.illustrations.length})</h2>
      {story.illustrations.length === 0 ? (
        <div className="empty-state">
          <h3>Galeria vazia</h3>
          <p>
            Gere uma capa ou ilustração acima, ou envie imagens do seu dispositivo para ilustrar a
            história.
          </p>
        </div>
      ) : (
        <div className="gallery-grid">
          {story.illustrations.map((ill) => (
            <article key={ill.id} className="gallery-item">
              <img src={ill.imageUrl} alt={ill.title} />
              <div className="gallery-item-body">
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className="badge">{ill.type}</span>
                  {ill.isCover && <span className="badge badge-wine">Capa ativa</span>}
                </div>
                <strong style={{ color: 'var(--accent-wine)', fontFamily: 'var(--font-display)', fontSize: '1.15rem' }}>
                  {ill.title}
                </strong>
                {ill.characterVisualSnapshot && (
                  <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {ill.characterVisualSnapshot.slice(0, 120)}
                  </p>
                )}
                <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                  {!ill.isCover && (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        await api.setCoverIllustration(story.id, ill.id);
                        await onRefresh();
                        onNotify('Capa da história atualizada.');
                      }}
                    >
                      Usar como capa
                    </button>
                  )}
                  <button
                    className="btn btn-danger btn-sm"
                    style={{ marginLeft: 'auto' }}
                    onClick={async () => {
                      await api.deleteIllustration(story.id, ill.id);
                      await onRefresh();
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
