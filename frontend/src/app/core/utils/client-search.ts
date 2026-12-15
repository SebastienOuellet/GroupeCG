import { Client } from "../models/domain.model";

/** Minuscules + sans accents : « Béland » est trouvé en tapant « beland ». */
export const normalizeSearch = (value: string): string =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export interface ClientSearchEntry {
  client: Client;
  haystack: string;
}

/** Texte cherchable d'un client : numéro, prénom, nom, entreprise, courriel, téléphone. */
export const buildClientSearchIndex = (clients: Client[]): ClientSearchEntry[] =>
  clients.map((client) => ({
    client,
    haystack: normalizeSearch(
      [client.ClientNumber, client.FirstName, client.LastName, client.CompanyName, client.Email, client.Phone]
        .filter(Boolean)
        .join(" ")
    )
  }));

/**
 * Chaque mot tapé doit se retrouver quelque part dans le client (« jean poulin » trouve
 * Jean-Marc Poulin). Le numéro de client exact passe en tête, sinon il serait noyé parmi
 * les téléphones qui contiennent les mêmes chiffres.
 */
export const searchClients = (index: ClientSearchEntry[], query: string): Client[] => {
  const terms = normalizeSearch(query.trim()).split(/\s+/).filter(Boolean);
  if (!terms.length) return index.map(({ client }) => client);
  const found = index.filter(({ haystack }) => terms.every((term) => haystack.includes(term))).map(({ client }) => client);
  const exact = found.findIndex((client) => String(client.ClientNumber) === terms[0]);
  return exact > 0 ? [found[exact], ...found.slice(0, exact), ...found.slice(exact + 1)] : found;
};

/** « Entreprise (Prénom Nom) » ou « Prénom Nom ». */
export const clientDisplayName = (client: Client): string => {
  const person = [client.FirstName, client.LastName].filter(Boolean).join(" ");
  return client.CompanyName ? `${client.CompanyName}${person ? ` (${person})` : ""}` : person || "—";
};
