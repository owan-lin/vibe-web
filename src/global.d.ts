import type React from "react";
import type { VibeApi } from "./types";

declare global {
  interface Window {
    vibe: VibeApi;
  }

  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<
        React.HTMLAttributes<ElectronWebviewElement>,
        ElectronWebviewElement
      > & {
        src?: string;
        preload?: string;
        partition?: string;
        allowpopups?: string;
      };
    }
  }

  interface ElectronWebviewElement extends HTMLElement {
    src: string;
    send: (channel: string, ...args: unknown[]) => void;
    reload: () => void;
    getWebContentsId: () => number;
    getURL: () => string;
    canGoBack: () => boolean;
    canGoForward: () => boolean;
    goBack: () => void;
    goForward: () => void;
  }
}

export {};
