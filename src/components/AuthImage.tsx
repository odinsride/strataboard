import { Image as ImageIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';

interface AuthImageProps {
  attachmentId: string;
  alt: string;
  className?: string;
}

export function AuthImage({ attachmentId, alt, className = '' }: AuthImageProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setError(false);
    setBlobUrl(null);

    api
      .fetchAttachmentBlobUrl(attachmentId)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setBlobUrl(url);
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [attachmentId]);

  if (error) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1.5 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs p-4 ${className}`}
      >
        <ImageIcon className="w-5 h-5 opacity-70" />
        <span className="truncate max-w-full">{alt}</span>
      </div>
    );
  }

  if (!blobUrl) {
    return (
      <div
        aria-label={`Loading ${alt}`}
        className={`bg-slate-100 dark:bg-slate-800 animate-pulse ${className}`}
      />
    );
  }

  return (
    <img
      src={blobUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setError(true)}
      className={className}
    />
  );
}
