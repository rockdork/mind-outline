// 轻量双语支持（纯模块，不依赖 obsidian，Node 测试可直接使用）。
// 默认中文；设置里可选 自动（跟随 Obsidian 语言）/ 简体中文 / English。

export type Lang = 'zh' | 'en';
export type LangPref = 'auto' | 'zh' | 'en';

let currentLang: Lang = 'zh';

export function isChineseLocale(locale: string): boolean {
  return /^zh/i.test(String(locale || '').trim());
}

/** 根据设置项（auto/zh/en）与 Obsidian 语言决定当前界面语言 */
export function resolveLanguage(pref: string | undefined | null, obsidianLang?: string | null): Lang {
  if (pref === 'zh' || pref === 'en') return pref;
  const locale = obsidianLang || (typeof navigator !== 'undefined' ? navigator.language : 'zh');
  return isChineseLocale(locale) ? 'zh' : 'en';
}

export function setLanguage(lang: Lang): void {
  currentLang = lang;
}

/** 当前界面语言：zh | en */
export function activeLanguage(): Lang {
  return currentLang;
}

/** 取当前语言的文案：t(中文, English) */
export function t(zh: string, en: string): string {
  return currentLang === 'en' ? en : zh;
}
