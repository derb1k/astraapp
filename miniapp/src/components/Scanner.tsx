import { useEffect, useRef, useState } from 'react';
import { useScannerBack } from './FoodExit';
import { validBarcode } from '../../server/src/shared/barcode';
import { useLocale } from '../lib/locale';

const reader = async () => new (await import('@zxing/browser')).BrowserMultiFormatOneDReader();

export function Scanner({ found, close }: { found: (code: string) => void; close: () => void }) {
  const { t } = useLocale();
  useScannerBack(close);
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const [badFile, setBadFile] = useState(false);
  const onResult = useRef(found);
  onResult.current = found;
  useEffect(() => {
    let stopped = false,
      stream: MediaStream | undefined,
      timer = 0;
    const node = video.current!;
    function stop() {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      node.srcObject = null;
    }
    async function start() {
      try {
        const decoder = await reader();
        if (stopped) return;
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (stopped) {
          stop();
          return;
        }
        node.srcObject = stream;
        await node.play();
        if (stopped) return;
        timer = window.setInterval(() => {
          let code;
          try {
            code = decoder.decode(node).getText();
          } catch {
            return;
          }
          if (validBarcode(code)) {
            stop();
            onResult.current(code);
          }
        }, 260);
      } catch {
        if (!stopped) {
          stop();
          setFailed(true);
        }
      }
    }
    void start();
    const hide = () => {
      if (document.hidden) {
        stop();
        setFailed(true);
      }
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  async function fromImage(file?: File) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const code = (await (await reader()).decodeFromImageUrl(url)).getText();
      if (!validBarcode(code)) throw Error();
      found(code);
    } catch {
      setBadFile(true);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return (
    <div className="scan">
      {!failed && <video muted playsInline ref={video} />}
      <p>
        {failed
          ? t(
              'Камера недоступна. Выбери фото или введи цифры в поиске.',
              'Camera unavailable. Pick a photo or type the number in search.',
            )
          : t('Помести весь штрихкод в кадр.', 'Fit the entire barcode in the frame.')}
      </p>
      <small>
        {t(
          'Изображение обрабатывается на устройстве. В поиск отправляется только номер.',
          'Images stay on this device. Only the code is sent for lookup.',
        )}
      </small>
      {badFile && (
        <p role="alert">{t('Код не распознан. Попробуй другое фото.', 'Code unreadable. Try another image.')}</p>
      )}
      <div className="line">
        <label className="file-pick">
          {t('Фото штрихкода', 'Barcode image')}
          <input type="file" accept="image/*" onChange={(e) => void fromImage(e.target.files?.[0])} />
        </label>
        <button type="button" className="link" onClick={close}>
          {t('Закрыть сканер', 'Close scanner')}
        </button>
      </div>
    </div>
  );
}
