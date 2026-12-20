import { useCallback } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { translate, type TranslateFn, type TranslationKey } from '@/i18n';

export function useT(): TranslateFn {
  const language = useAppStore((s) => s.settings?.language ?? 'en');
  return useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(language, key, vars),
    [language],
  );
}
