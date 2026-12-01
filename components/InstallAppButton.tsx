"use client";

import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const INSTALLED_STORAGE_KEY = "city-sports-app-installed";

export default function InstallAppButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    let previouslyInstalled = false;
    try {
      previouslyInstalled = window.localStorage.getItem(INSTALLED_STORAGE_KEY) === "true";
    } catch (error) {
      console.error("Could not read the app installation status.", error);
    }
    setInstalled(standalone || previouslyInstalled);

    const handleInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const handleInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setMessage("");
      try {
        window.localStorage.setItem(INSTALLED_STORAGE_KEY, "true");
      } catch (error) {
        console.error("Could not save the app installation status.", error);
      }
    };

    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
        console.error("Could not register the app service worker.", error);
      });
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const install = async () => {
    setMessage("");
    if (!installPrompt) {
      const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent);
      setMessage(isAppleMobile
        ? "Tap Share, then choose Add to Home Screen."
        : "Open your browser menu and choose Install app or Add to Home screen.");
      return;
    }
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setInstallPrompt(null);
      if (choice.outcome === "accepted") {
        setInstalled(true);
        try {
          window.localStorage.setItem(INSTALLED_STORAGE_KEY, "true");
        } catch (error) {
          console.error("Could not save the app installation status.", error);
        }
      }
    } catch (error) {
      console.error("Could not start City Sports installation.", error);
      setMessage("Could not start installation. Use your browser menu to add this app.");
    }
  };

  if (installed) return null;

  return <div className="cs-install-app">
    <button className="cs-install-button" type="button" aria-label="Install City Sports app" onClick={() => void install()}>
      <span aria-hidden="true">↓</span><span className="cs-install-label">Install app</span>
    </button>
    {message && <small className="cs-install-message" role="status">{message}</small>}
  </div>;
}
