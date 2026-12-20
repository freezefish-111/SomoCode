import type { SomoApi } from '@shared/types';

declare global {
  interface Window {
    somo: SomoApi;
  }
}

export {};
