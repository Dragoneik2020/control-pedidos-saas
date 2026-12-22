'use client';

import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Botón "Instalar app": usa el evento beforeinstallprompt de Chrome/Edge/Android.
 * En iPhone/iPad (Safari) no existe ese evento, así que muestra las instrucciones
 * de "Compartir → Añadir a pantalla de inicio".
 */
export default function InstallButton() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(true);
  const [showIosHint, setShowIosHint] = useState(false);
  const [iosHintOpen, setIosHintOpen] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    setInstalled(standalone);

    const ua = window.navigator.userAgent;
    const isIos = /iphone|ipad|ipod/i.test(ua) && !/crios|fxios/i.test(ua);
    setShowIosHint(isIos && !standalone);

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };

    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function install(): Promise<void> {
    if (promptEvent) {
      await promptEvent.prompt();
      await promptEvent.userChoice;
      setPromptEvent(null);
      return;
    }
    setIosHintOpen((open) => !open);
  }

  if (installed || (!promptEvent && !showIosHint)) return null;

  return (
    <span className="install-pwa">
      <button type="button" className="button button-ghost" onClick={install}>
        Instalar app
      </button>
      {iosHintOpen ? (
        <span className="install-hint" role="status">
          En iPhone o iPad abre el menú Compartir y elige «Añadir a pantalla de inicio».
        </span>
      ) : null}
    </span>
  );
}
