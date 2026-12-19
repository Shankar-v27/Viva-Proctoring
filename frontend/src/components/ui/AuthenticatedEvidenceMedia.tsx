import React, { useEffect, useState } from 'react';
import { ImageOff, Video } from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { cn } from '@/utils/cn';

interface AuthenticatedEvidenceImageProps {
  evidenceId: string;
  alt: string;
  className?: string;
  onClick?: (objectUrl: string, mimeType: string) => void;
}

/**
 * Fetches JWT-protected proctoring evidence bytes via Axios and renders via Blob URL,
 * avoiding 401 broken images on <img src="/api/proctoring/evidence/..."> tags.
 */
export const AuthenticatedEvidenceImage: React.FC<AuthenticatedEvidenceImageProps> = ({
  evidenceId,
  alt,
  className,
  onClick,
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('image/jpeg');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let currentUrl: string | null = null;
    setFailed(false);
    setBlobUrl(null);

    apiClient
      .get<Blob>(`/api/proctoring/evidence/${encodeURIComponent(evidenceId)}`, {
        responseType: 'blob',
      })
      .then(({ data }) => {
        if (!active) return;
        currentUrl = URL.createObjectURL(data);
        setMimeType(data.type || 'image/jpeg');
        setBlobUrl(currentUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [evidenceId]);

  if (failed) {
    return (
      <div className={cn('flex flex-col items-center justify-center bg-surface text-muted text-[11px] gap-1', className)}>
        <ImageOff className="w-4 h-4 text-rose-400" />
        <span>Unavailable</span>
      </div>
    );
  }

  if (!blobUrl) {
    return (
      <div className={cn('flex items-center justify-center bg-surface/80 animate-pulse text-[11px] text-muted', className)}>
        Loading...
      </div>
    );
  }

  if (mimeType.startsWith('video/')) {
    return (
      <button
        type="button"
        onClick={() => onClick?.(blobUrl, mimeType)}
        className={cn('flex flex-col items-center justify-center bg-black/70 text-violet-200 text-[11px] gap-1', className)}
      >
        <Video className="w-5 h-5 text-violet-300" />
        <span>Play Clip</span>
      </button>
    );
  }

  return (
    <img
      src={blobUrl}
      alt={alt}
      onClick={() => onClick?.(blobUrl, mimeType)}
      className={cn(onClick && 'cursor-pointer', className)}
    />
  );
};
