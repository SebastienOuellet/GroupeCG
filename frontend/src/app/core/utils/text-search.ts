/** Minuscules + sans accents : « Béland » est trouvé en tapant « beland ». */
export const normalizeSearch = (value: string): string =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export interface SearchEntry<T> {
  item: T;
  haystack: string;
}

/** Prépare le texte cherchable de chaque élément (à mettre dans un computed). */
export const buildSearchIndex = <T>(items: T[], fields: (item: T) => unknown[]): SearchEntry<T>[] =>
  items.map((item) => ({
    item,
    haystack: normalizeSearch(
      fields(item)
        .filter((value) => value !== null && value !== undefined && value !== "")
        .join(" ")
    )
  }));

/**
 * Chaque mot tapé doit se retrouver quelque part dans l'élément (« jean poulin » trouve
 * Jean-Marc Poulin). `isExact(item, premierMot)` remonte en tête une correspondance exacte
 * (numéro de client, de contrat…), sinon noyée parmi les téléphones qui ont les mêmes chiffres.
 */
export const searchIndex = <T>(
  index: SearchEntry<T>[],
  query: string,
  isExact?: (item: T, firstTerm: string) => boolean
): T[] => {
  const terms = normalizeSearch(query.trim()).split(/\s+/).filter(Boolean);
  if (!terms.length) return index.map(({ item }) => item);
  const found = index.filter(({ haystack }) => terms.every((term) => haystack.includes(term))).map(({ item }) => item);
  const exact = isExact ? found.findIndex((item) => isExact(item, terms[0])) : -1;
  return exact > 0 ? [found[exact], ...found.slice(0, exact), ...found.slice(exact + 1)] : found;
};
