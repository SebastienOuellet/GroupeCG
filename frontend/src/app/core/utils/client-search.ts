import { Client } from "../models/domain.model";
import { buildSearchIndex, searchIndex, SearchEntry } from "./text-search";

/** Texte cherchable d'un client : numéro, prénom, nom, entreprise, courriel, téléphone. */
export const buildClientSearchIndex = (clients: Client[]): SearchEntry<Client>[] =>
  buildSearchIndex(clients, (client) => [
    client.ClientNumber,
    client.FirstName,
    client.LastName,
    client.CompanyName,
    client.Email,
    client.Phone
  ]);

/** Numéro de client exact en tête. */
export const searchClients = (index: SearchEntry<Client>[], query: string): Client[] =>
  searchIndex(index, query, (client, term) => String(client.ClientNumber) === term);

/** « Entreprise (Prénom Nom) » ou « Prénom Nom ». */
export const clientDisplayName = (client: Client): string => {
  const person = [client.FirstName, client.LastName].filter(Boolean).join(" ");
  return client.CompanyName ? `${client.CompanyName}${person ? ` (${person})` : ""}` : person || "—";
};
