import React, { useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Cpu,
  KeyRound,
  Package,
  Shirt,
  Tag,
  Wallet,
} from 'lucide-react';

interface ItemPhotoProps {
  src: string | null;
  alt: string;
  category: string;
  className?: string;
}

function getCategoryIcon(category: string) {
  switch (category) {
    case 'Electronics':
      return Cpu;
    case 'Wallets & IDs':
      return Wallet;
    case 'Keys & Badges':
      return KeyRound;
    case 'Bags & Backpacks':
      return Briefcase;
    case 'Books & Notes':
      return BookOpen;
    case 'Clothing':
      return Shirt;
    case 'Accessories & Bottles':
      return Tag;
    default:
      return Package;
  }
}

export const ItemPhoto: React.FC<ItemPhotoProps> = ({
  src,
  alt,
  category,
  className = 'aspect-[4/3] w-full',
}) => {
  const [failed, setFailed] = useState(false);
  const Icon = getCategoryIcon(category);

  if (!src || failed) {
    return (
      <div
        className={`${className} flex flex-col items-center justify-center gap-2 rounded-lg bg-gradient-to-br from-[#0F1B33] to-[#0A1120] border border-slate-800/80 px-4 text-center`}
      >
        <Icon className="h-7 w-7 text-cyan-400/70" aria-hidden="true" />
        <span className="text-xs font-medium text-slate-400 line-clamp-1">
          {category} · No photo attached
        </span>
      </div>
    );
  }

  return (
    <div
      className={`${className} relative overflow-hidden rounded-lg bg-[#0A1120] border border-slate-800/80`}
    >
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    </div>
  );
};
