import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { buildShareCardModel, renderShareCardToCanvas } from '../../lib/shareCard.js';

export function ShareCardModal({
  open,
  onClose,
  portfolioName,
  analyticsSummary,
  totalValueText,
  language = 'ko',
}) {
  const en = language === 'en';
  const [format, setFormat] = useState('story');
  const [hideAmounts, setHideAmounts] = useState(true);
  const [status, setStatus] = useState('');
  const canvasRef = useRef(null);

  const model = useMemo(
    () =>
      buildShareCardModel({
        portfolioName,
        analyticsSummary,
        totalValueText,
        hideAmounts,
        language,
      }),
    [portfolioName, analyticsSummary, totalValueText, hideAmounts, language],
  );

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    renderShareCardToCanvas(canvasRef.current, model, { format });
  }, [open, model, format]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const fileName = `atomfolio-${format === 'square' ? 'square' : 'story'}-${model.dateLabel}.png`;

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = fileName;
    link.href = canvas.toDataURL('image/png');
    link.click();
    setStatus(en ? 'Saved PNG image.' : 'PNG 이미지를 저장했어요.');
  };

  const handleNativeShare = async () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof navigator === 'undefined' || !navigator.share) return;
    try {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) return;
      const file = new File([blob], fileName, { type: 'image/png' });
      if (navigator.canShare && !navigator.canShare({ files: [file] })) {
        handleDownload();
        return;
      }
      await navigator.share({
        title: `${model.title} — AtomFolio`,
        text: en
          ? 'My stock portfolio visualized on AtomFolio'
          : 'AtomFolio로 만든 내 포트폴리오 카드',
        files: [file],
      });
      setStatus(en ? 'Shared!' : '공유 완료!');
    } catch (error) {
      if (error?.name !== 'AbortError') {
        handleDownload();
      }
    }
  };

  const canShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return createPortal(
    <div
      className="share-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div
        className="share-modal"
        role="dialog"
        aria-modal="true"
        aria-label={en ? 'Portfolio Share Card' : '포트폴리오 공유 카드'}
      >
        <div className="share-modal__head">
          <div>
            <h2>{en ? 'Share Portfolio Card' : '포트폴리오 공유 카드'}</h2>
            <p>
              {en
                ? 'Save a clean PNG card for Instagram Stories, X, or chat.'
                : '인스타 스토리·X·메신저에 바로 올릴 수 있는 PNG 카드를 만들어요.'}
            </p>
          </div>
          <button
            type="button"
            className="share-modal__close"
            aria-label={en ? 'Close' : '닫기'}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="share-modal__controls">
          <div className="share-modal__segmented" role="group" aria-label={en ? 'Card ratio' : '카드 비율'}>
            <button
              type="button"
              className={format === 'story' ? 'is-active' : undefined}
              aria-pressed={format === 'story'}
              onClick={() => {
                setFormat('story');
                setStatus('');
              }}
            >
              {en ? '9:16 Story' : '9:16 스토리'}
            </button>
            <button
              type="button"
              className={format === 'square' ? 'is-active' : undefined}
              aria-pressed={format === 'square'}
              onClick={() => {
                setFormat('square');
                setStatus('');
              }}
            >
              {en ? '1:1 Square' : '1:1 정사각형'}
            </button>
          </div>

          <label className="share-modal__toggle">
            <input
              type="checkbox"
              checked={hideAmounts}
              onChange={(event) => {
                setHideAmounts(event.target.checked);
                setStatus('');
              }}
            />
            <span>{en ? 'Hide amounts (% weights only)' : '금액 숨김 (비중 %만 표시)'}</span>
          </label>
        </div>

        <div className={`share-modal__preview is-${format}`}>
          <canvas ref={canvasRef} />
        </div>

        <div className="share-modal__actions">
          <button type="button" className="share-modal__primary" onClick={handleDownload}>
            {en ? 'Save PNG' : 'PNG 저장'}
          </button>
          {canShare ? (
            <button type="button" className="share-modal__secondary" onClick={handleNativeShare}>
              {en ? 'Share' : '공유하기'}
            </button>
          ) : null}
          {status ? <span className="share-modal__status">{status}</span> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
