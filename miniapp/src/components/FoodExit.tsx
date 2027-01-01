import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import { useLocale } from '../lib/locale';

type Action = () => void;
type Exit = { run: Action; batch: boolean };
type Navigation = {
  back: MutableRefObject<Action | undefined>;
  scanner: MutableRefObject<Action | undefined>;
  setChanged: (changed: boolean) => void;
  confirm: (exit: Exit) => void;
};

export const FoodNavigation = createContext<Navigation | null>(null);

// Only one of the portion, recipe and label editors is mounted at a time.
// Returning to search keeps any earlier selections. Closing the whole
// dialog would also discard those selections and needs a different warning.
export function useFoodDraft(changed: boolean, leave?: Action, stepBack?: Action) {
  const nav = useContext(FoodNavigation)!;
  const cancel = () => {
    if (!leave) return;
    if (changed) nav.confirm({ run: leave, batch: false });
    else leave();
  };
  useLayoutEffect(() => {
    nav.setChanged(changed);
    return () => nav.setChanged(false);
  }, [changed, nav.setChanged]);
  useLayoutEffect(() => {
    nav.back.current = stepBack ?? (leave ? cancel : undefined);
    return () => {
      nav.back.current = undefined;
    };
  });
  return cancel;
}

export function useScannerBack(close: Action) {
  const nav = useContext(FoodNavigation);
  useLayoutEffect(() => {
    if (!nav) return;
    nav.scanner.current = close;
    return () => {
      nav.scanner.current = undefined;
    };
  }, [nav, close]);
}

export function useFoodExit(hasBatch: boolean, onClose: Action) {
  const [changed, setChanged] = useState(false);
  const [pending, confirm] = useState<Exit | null>(null);
  const back = useRef<Action>();
  const scanner = useRef<Action>();
  const unsaved = changed || hasBatch;
  const close = () => {
    if (unsaved) confirm({ run: onClose, batch: hasBatch });
    else onClose();
  };
  const goBack = () => {
    if (pending) confirm(null);
    else (scanner.current ?? back.current ?? close)();
  };
  const latest = useRef(goBack);
  useLayoutEffect(() => {
    latest.current = goBack;
  });
  useEffect(() => {
    const app = window.Telegram?.WebApp;
    const button = app?.BackButton;
    if (!button || app.isVersionAtLeast?.('6.1') === false) return;
    const handler = () => latest.current();
    const visible = button.isVisible;
    button.onClick(handler);
    button.show();
    return () => {
      button.offClick(handler);
      if (!visible) button.hide();
    };
  }, []);
  useEffect(() => {
    const app = window.Telegram?.WebApp;
    if (
      !unsaved ||
      !app?.enableClosingConfirmation ||
      app.isClosingConfirmationEnabled ||
      app.isVersionAtLeast?.('6.2') === false
    )
      return;
    app.enableClosingConfirmation();
    return () => app.disableClosingConfirmation?.();
  }, [unsaved]);

  return {
    changed,
    nav: { back, scanner, setChanged, confirm },
    close,
    goBack,
    prompt: pending && (
      <DiscardPrompt
        batch={pending.batch}
        stay={() => confirm(null)}
        discard={() => {
          confirm(null);
          pending.run();
        }}
      />
    ),
  };
}

function DiscardPrompt({ batch, stay, discard }: { batch: boolean; stay: Action; discard: Action }) {
  const { t } = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="discard-prompt"
      aria-labelledby="discard-title"
      aria-describedby="discard-note"
      onCancel={(e) => {
        e.preventDefault();
        stay();
      }}
    >
      <h2 id="discard-title">{t('Выйти без сохранения?', 'Discard changes?')}</h2>
      <p id="discard-note">
        {batch
          ? t(
              'Выбранные продукты и несохранённые изменения будут потеряны.',
              'Your selection and unsaved changes will be lost.',
            )
          : t('Изменения в этой форме будут потеряны.', 'Your changes to this form will be lost.')}
      </p>
      <button type="button" className="primary" onClick={stay}>
        {t('Продолжить ввод', 'Keep editing')}
      </button>
      <button type="button" className="secondary remove" onClick={discard}>
        {t('Выйти без сохранения', 'Discard changes')}
      </button>
    </dialog>
  );
}
