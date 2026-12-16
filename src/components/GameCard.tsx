import React, { useState } from 'react';
import { Heart, Play } from 'lucide-react';
import { buildThumbUrl, type CatalogItem } from '../utils/catalogUtils';

interface GameCardProps {
  item: CatalogItem;
  isFavorite: boolean;
  onPlay: (item: CatalogItem) => void;
  onToggleFavorite: (id: string) => void;
}

const FALLBACK_GRADIENTS = [
  'from-indigo-950 via-slate-900 to-slate-950',
  'from-sky-950 via-slate-900 to-slate-950',
  'from-emerald-950 via-slate-900 to-slate-950',
  'from-violet-950 via-slate-900 to-slate-950',
  'from-amber-950 via-slate-900 to-slate-950',
  'from-rose-950 via-slate-900 to-slate-950',
];

function hashIndex(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % FALLBACK_GRADIENTS.length;
}

export const GameCard: React.FC<GameCardProps> = ({
  item,
  isFavorite,
  onPlay,
  onToggleFavorite,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const thumbUrl = buildThumbUrl(item.thumb);
  const showImage = Boolean(thumbUrl) && !imgFailed;
  const grad = FALLBACK_GRADIENTS[hashIndex(item.id)];
  const primaryLabel = item.sources[0]?.l || '';
  const extraCount = item.sources.length - 1;

  return (
    <article className="group relative bg-[#111520] border border-white/[0.07] hover:border-indigo-500/50 rounded-xl overflow-hidden transition-all duration-150 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-black/40 flex flex-col">
      {/* Clickable Cover & Body */}
      <button
        type="button"
        onClick={() => onPlay(item)}
        className="text-left flex flex-col flex-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        <div className="relative aspect-[16/10] w-full bg-[#0c0f17] overflow-hidden">
          {showImage ? (
            <img
              src={thumbUrl!}
              alt={item.title}
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            />
          ) : (
            <div
              className={`w-full h-full bg-gradient-to-br ${grad} flex items-center justify-center p-4`}
            >
              <span className="text-2xl font-extrabold tracking-tight text-white/30 uppercase select-none">
                {item.title.slice(0, 2)}
              </span>
            </div>
          )}

          {/* Hover Play Overlay */}
          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/45 transition-colors flex items-center justify-center">
            <div className="w-11 h-11 rounded-full bg-indigo-600 text-white flex items-center justify-center opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 transition-all shadow-lg">
              <Play className="w-5 h-5 fill-current ml-0.5" />
            </div>
          </div>
        </div>

        {/* Minimal, Crisp Text Footer (Zero pill clutter) */}
        <div className="p-3 flex-1 flex flex-col justify-between gap-1">
          <h3 className="text-[13.5px] font-bold text-slate-100 group-hover:text-white truncate leading-snug">
            {item.title}
          </h3>
          <p className="text-[11px] text-slate-400 truncate">
            {item.cat}
            {primaryLabel ? ` · ${primaryLabel}` : ''}
            {extraCount > 0 ? ` +${extraCount}` : ''}
          </p>
        </div>
      </button>

      {/* Favorite Toggle */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleFavorite(item.id);
        }}
        aria-label={isFavorite ? `Remove ${item.title} from favorites` : `Add ${item.title} to favorites`}
        className={`absolute top-2 right-2 w-7 h-7 rounded-lg flex items-center justify-center backdrop-blur-md transition-all ${
          isFavorite
            ? 'bg-rose-500/90 text-white opacity-100'
            : 'bg-black/55 text-slate-300 hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100'
        }`}
      >
        <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current' : ''}`} />
      </button>
    </article>
  );
};
