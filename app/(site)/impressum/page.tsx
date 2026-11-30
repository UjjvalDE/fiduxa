import type { Metadata } from 'next';

import type { Locale } from '@/lib/i18n/config';
import { getLocale } from '@/lib/i18n/server';
import { COMPANY, CONTACT } from '../_shared/catalogue';
import { LegalPage, type LegalSection } from '../_shared/legal';

// Impressum of a sole proprietorship (Einzelunternehmen): no commercial register
// entry, no VAT ID yet (a missing USt-IdNr. is simply not listed).

type Content = { title: string; intro: React.ReactNode; sections: LegalSection[] };

const Address = ({ country }: { country: string }) => (
  <>
    {COMPANY.street}
    <br />
    {COMPANY.postcode} {COMPANY.city}
    <br />
    {country}
  </>
);

const Email = ({ address }: { address: string }) => <a href={`mailto:${address}`}>{address}</a>;

const CONTENT: Record<Locale, () => Content> = {
  de: () => ({
    title: 'Impressum',
    intro: <p className="m-0">Angaben gemäß § 5 Digitale-Dienste-Gesetz (DDG)</p>,
    sections: [
      {
        title: 'Anbieter',
        body: (
          <>
            <p>
              {COMPANY.name}
              <br />
              Inhaber: {COMPANY.owner}
              <br />
              <Address country="Deutschland" />
            </p>
            <p>Rechtsform: Einzelunternehmen</p>
          </>
        ),
      },
      {
        title: 'Kontakt',
        body: (
          <p>
            Telefon: <a href={CONTACT.phoneHref}>{CONTACT.phoneDisplay}</a>
            <br />
            E-Mail: <Email address={CONTACT.email} />
            <br />
            Fragen zu Rechnungen: <Email address={COMPANY.billingEmail} />
          </p>
        ),
      },
      {
        title: 'Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV',
        body: (
          <p>
            {COMPANY.owner}, {COMPANY.street}, {COMPANY.postcode} {COMPANY.city}
          </p>
        ),
      },
      {
        title: 'Verbraucherstreitbeilegung',
        body: (
          <>
            <p>
              Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.
              Bei Fragen oder Beschwerden wende dich bitte direkt an uns – wir finden gern gemeinsam eine Lösung.
            </p>
            <p>
              Hinweis: Die frühere Plattform der Europäischen Kommission zur Online-Streitbeilegung (OS-Plattform) wurde im Juli 2025 eingestellt.
            </p>
          </>
        ),
      },
      {
        title: 'Haftung für Inhalte und Links',
        body: (
          <>
            <p>
              Die Inhalte dieser Website erstellen wir mit Sorgfalt. Für die Richtigkeit, Vollständigkeit und Aktualität allgemeiner
              Informationen können wir jedoch keine Gewähr übernehmen. Maßgeblich für deine Buchung sind die bei der Buchung angezeigten Angaben
              sowie unsere AGB.
            </p>
            <p>
              Bewertungen und Profiltexte von Reinigungskräften stammen von Kundinnen und Kunden bzw. von den Reinigungskräften selbst. Wir
              prüfen Hinweise auf rechtswidrige Inhalte und entfernen solche Inhalte, sobald wir davon Kenntnis erhalten.
            </p>
            <p>
              Diese Website kann Links zu Websites Dritter enthalten (z. B. PayPal). Für deren Inhalte sind ausschließlich die jeweiligen
              Anbieter verantwortlich. Werden uns Rechtsverletzungen bekannt, entfernen wir den betreffenden Link umgehend.
            </p>
          </>
        ),
      },
    ],
  }),
  en: () => ({
    title: 'Legal notice',
    intro: <p className="m-0">Information pursuant to Section 5 of the German Digital Services Act (Digitale-Dienste-Gesetz, DDG)</p>,
    sections: [
      {
        title: 'Provider',
        body: (
          <>
            <p>
              {COMPANY.name}
              <br />
              Owner: {COMPANY.owner}
              <br />
              <Address country="Germany" />
            </p>
            <p>Legal form: sole proprietorship (Einzelunternehmen)</p>
          </>
        ),
      },
      {
        title: 'Contact',
        body: (
          <p>
            Phone: <a href={CONTACT.phoneHref}>{CONTACT.phoneDisplay}</a>
            <br />
            Email: <Email address={CONTACT.email} />
            <br />
            Questions about invoices: <Email address={COMPANY.billingEmail} />
          </p>
        ),
      },
      {
        title: 'Responsible for the content pursuant to Section 18 (2) MStV',
        body: (
          <p>
            {COMPANY.owner}, {COMPANY.street}, {COMPANY.postcode} {COMPANY.city}
          </p>
        ),
      },
      {
        title: 'Consumer dispute resolution',
        body: (
          <>
            <p>
              We are neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board. If you have
              any questions or complaints, please contact us directly – we will be happy to find a solution together.
            </p>
            <p>Note: the European Commission’s former online dispute resolution platform (ODR platform) was discontinued in July 2025.</p>
          </>
        ),
      },
      {
        title: 'Liability for content and links',
        body: (
          <>
            <p>
              We create the content of this website with care. However, we cannot guarantee that general information is correct, complete and up
              to date. For your booking, the details shown during the booking process and our terms and conditions apply.
            </p>
            <p>
              Reviews and cleaner profile texts come from customers or from the cleaners themselves. We check reports of unlawful content and
              remove such content as soon as we become aware of it.
            </p>
            <p>
              This website may contain links to third-party websites (e.g. PayPal). The respective providers alone are responsible for their
              content. If we become aware of any legal violations, we will remove the link concerned immediately.
            </p>
          </>
        ),
      },
    ],
  }),
  pl: () => ({
    title: 'Nota prawna',
    intro: <p className="m-0">Informacje zgodnie z § 5 niemieckiej ustawy o usługach cyfrowych (Digitale-Dienste-Gesetz, DDG)</p>,
    sections: [
      {
        title: 'Usługodawca',
        body: (
          <>
            <p>
              {COMPANY.name}
              <br />
              Właściciel: {COMPANY.owner}
              <br />
              <Address country="Niemcy" />
            </p>
            <p>Forma prawna: jednoosobowa działalność gospodarcza (Einzelunternehmen)</p>
          </>
        ),
      },
      {
        title: 'Kontakt',
        body: (
          <p>
            Telefon: <a href={CONTACT.phoneHref}>{CONTACT.phoneDisplay}</a>
            <br />
            E-mail: <Email address={CONTACT.email} />
            <br />
            Pytania dotyczące faktur: <Email address={COMPANY.billingEmail} />
          </p>
        ),
      },
      {
        title: 'Odpowiedzialny za treść zgodnie z § 18 ust. 2 MStV',
        body: (
          <p>
            {COMPANY.owner}, {COMPANY.street}, {COMPANY.postcode} {COMPANY.city}
          </p>
        ),
      },
      {
        title: 'Pozasądowe rozstrzyganie sporów konsumenckich',
        body: (
          <>
            <p>
              Nie jesteśmy gotowi ani zobowiązani do udziału w postępowaniu w sprawie rozstrzygania sporów przed konsumenckim organem
              rozjemczym. W razie pytań lub reklamacji prosimy o bezpośredni kontakt – chętnie wspólnie znajdziemy rozwiązanie.
            </p>
            <p>Uwaga: dawna platforma Komisji Europejskiej do internetowego rozstrzygania sporów (platforma ODR) została zamknięta w lipcu 2025 r.</p>
          </>
        ),
      },
      {
        title: 'Odpowiedzialność za treści i linki',
        body: (
          <>
            <p>
              Treści tej strony tworzymy starannie. Nie możemy jednak zagwarantować poprawności, kompletności i aktualności ogólnych informacji.
              Dla rezerwacji decydujące są dane wyświetlone podczas rezerwacji oraz nasz regulamin (AGB).
            </p>
            <p>
              Opinie oraz teksty profili osób sprzątających pochodzą od klientów lub od samych osób sprzątających. Sprawdzamy zgłoszenia
              dotyczące treści niezgodnych z prawem i usuwamy takie treści, gdy tylko się o nich dowiemy.
            </p>
            <p>
              Ta strona może zawierać linki do stron osób trzecich (np. PayPal). Za ich treść odpowiadają wyłącznie ich operatorzy. Jeśli
              dowiemy się o naruszeniu prawa, niezwłocznie usuniemy dany link.
            </p>
          </>
        ),
      },
    ],
  }),
};

export function generateMetadata(): Metadata {
  return { title: CONTENT[getLocale()]().title };
}

export default function ImpressumPage() {
  const content = CONTENT[getLocale()]();
  return <LegalPage title={content.title} intro={content.intro} sections={content.sections} />;
}
