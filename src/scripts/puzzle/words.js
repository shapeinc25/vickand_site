// Russian and Ukrainian change the word with the number.
const forms = { en: ["move", "moves", "moves"], ru: ["ход", "хода", "ходов"], uk: ["хід", "ходи", "ходів"] };

export const movesWord = (lang, n) =>
  (forms[lang] || forms.en)[{ one: 0, few: 1 }[new Intl.PluralRules(lang).select(n)] ?? 2];
export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
