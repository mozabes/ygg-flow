import { Button, CloseIcon, useToast } from '@mozabes/ygg-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Output } from './Output.tsx';
import { OutputWindow } from './OutputWindow.tsx';
import { useSession } from './session.ts';
import styles from './App.module.css';

/** The output on the whole screen, and in a window of its own. */
export function useShow(isPhone: boolean) {
  const session = useSession();
  const { toast } = useToast();
  const [isShow, setIsShow] = useState(false);
  const [other, setOther] = useState<Window | null>(null);
  const forget = useCallback(() => setOther(null), []);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const change = () => {
      if (!document.fullscreenElement) setIsShow(false);
    };
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);
  useEffect(() => {
    session.show(isShow);
    if (isShow) box.current?.focus();
  }, [session, isShow]);

  const close = () => {
    setIsShow(false);
    if (document.fullscreenElement) void document.exitFullscreen();
  };
  return {
    isShow,
    open: () => {
      setIsShow(true);
      void document.documentElement.requestFullscreen?.().catch(() => {});
    },
    close,
    openWindow: () => {
      if (other && !other.closed) return other.focus();
      const it = window.open('', 'ygg-flow-output', 'popup,width=1280,height=720');
      if (it) setOther(it);
      else
        toast({ title: 'The browser blocked the window', message: 'Allow pop-ups for this page.', variant: 'warning' });
    },
    views: (
      <>
        {other && <OutputWindow window={other} onClose={forget} />}
        {isShow && (
          <div ref={box} tabIndex={-1} className={styles.show}>
            <Output isShow />
            {isPhone && (
              <Button circle aria-label="Close" className={styles.closeShow} onClick={close}>
                <CloseIcon />
              </Button>
            )}
          </div>
        )}
      </>
    ),
  };
}
