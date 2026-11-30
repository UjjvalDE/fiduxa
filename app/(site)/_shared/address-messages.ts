// Texts of the address field with suggestions (official Berlin address register).
import { defineMessages } from '@/lib/i18n/config';

const de = {
  listLabel: 'Adressvorschläge',
  loading: 'Suche Adressen …',
  didYouMean: 'Meintest du:',
  pickStreet: 'Straße wählen, dann Hausnummer ergänzen',
  addNumber: 'Bitte gib noch die Hausnummer an.',
  numberNotFound: (n: string) => `Die Hausnummer ${n} haben wir in dieser Straße nicht gefunden. Bitte prüfe sie.`,
  noMatch: 'Keine passende Berliner Adresse gefunden. Bitte prüfe die Schreibweise.',
  verified: 'Adresse gefunden',
  otherPostcode: (pc: string, own: string) => `Diese Adresse liegt in ${pc}, nicht in ${own}.`,
  usePostcode: (pc: string) => `Postleitzahl auf ${pc} ändern`,
  inPostcodes: (list: string) => `PLZ ${list}`,
  // Booking refused by the server (address vs. official Berlin register)
  notInBerlin: 'Diese Adresse haben wir in Berlin nicht gefunden. Wir reinigen nur an Berliner Adressen – bitte prüfe Straße und Schreibweise.',
  notInPostcode: (own: string, list: string) => `Diese Straße gibt es nicht in ${own}, sondern in: ${list}. Bitte prüfe Straße und Postleitzahl.`,
  postcodeConflict: (mentioned: string, own: string) => `In der Adresse steht die PLZ ${mentioned}, gebucht ist ${own}. Bitte trage nur Straße und Hausnummer ein und prüfe die Postleitzahl.`,
};

const en: typeof de = {
  listLabel: 'Address suggestions',
  loading: 'Searching addresses …',
  didYouMean: 'Did you mean:',
  pickStreet: 'Pick the street, then add the house number',
  addNumber: 'Please add the house number.',
  numberNotFound: (n) => `We could not find house number ${n} in this street. Please check it.`,
  noMatch: 'No matching Berlin address found. Please check the spelling.',
  verified: 'Address found',
  otherPostcode: (pc, own) => `This address is in ${pc}, not in ${own}.`,
  usePostcode: (pc) => `Change postcode to ${pc}`,
  inPostcodes: (list) => `Postcode ${list}`,
  notInBerlin: 'We could not find this address in Berlin. We only clean at Berlin addresses – please check the street and spelling.',
  notInPostcode: (own, list) => `This street is not in ${own} but in: ${list}. Please check street and postcode.`,
  postcodeConflict: (mentioned, own) => `The address mentions postcode ${mentioned}, but you are booking for ${own}. Please enter only street and house number and check the postcode.`,
};

const pl: typeof de = {
  listLabel: 'Propozycje adresów',
  loading: 'Szukam adresów …',
  didYouMean: 'Czy chodziło o:',
  pickStreet: 'Wybierz ulicę, potem dodaj numer domu',
  addNumber: 'Podaj jeszcze numer domu.',
  numberNotFound: (n) => `Nie znaleźliśmy numeru ${n} na tej ulicy. Sprawdź go.`,
  noMatch: 'Nie znaleziono pasującego adresu w Berlinie. Sprawdź pisownię.',
  verified: 'Adres znaleziony',
  otherPostcode: (pc, own) => `Ten adres ma kod ${pc}, a nie ${own}.`,
  usePostcode: (pc) => `Zmień kod pocztowy na ${pc}`,
  inPostcodes: (list) => `Kod ${list}`,
  notInBerlin: 'Nie znaleźliśmy tego adresu w Berlinie. Sprzątamy tylko pod berlińskimi adresami – sprawdź ulicę i pisownię.',
  notInPostcode: (own, list) => `Ta ulica nie leży w ${own}, tylko w: ${list}. Sprawdź ulicę i kod pocztowy.`,
  postcodeConflict: (mentioned, own) => `W adresie podano kod ${mentioned}, a rezerwujesz dla ${own}. Wpisz tylko ulicę i numer domu i sprawdź kod pocztowy.`,
};

export default defineMessages({ de, en, pl });
