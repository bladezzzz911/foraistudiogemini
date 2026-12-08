import { useState } from 'react';
import { Sparkles } from 'lucide-react';

interface CosmeticThumbProps {
  src?: string;
  alt: string;
  className?: string;
  iconSize?: number;
}

export function CosmeticThumb({
  src,
  alt,
  className = 'w-12 h-12',
  iconSize = 20,
}: CosmeticThumbProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`${className} flex items-center justify-center bg-[#10141C] text-slate-500 shrink-0`}
        aria-label={alt}
      >
        <Sparkles size={iconSize} strokeWidth={1.6} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} object-contain shrink-0 select-none`}
    />
  );
}
