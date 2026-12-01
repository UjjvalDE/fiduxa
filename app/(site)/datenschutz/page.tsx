import type { Metadata } from 'next';
import Link from 'next/link';

import type { Locale } from '@/lib/i18n/config';
import { getLocale } from '@/lib/i18n/server';
import { COMPANY, CONTACT } from '../_shared/catalogue';
import { LegalPage, type LegalSection } from '../_shared/legal';

// Privacy policy. Mirrors the actual processing: session cookie
// (server/src/utils/session-cookie.js), Google login (oauth.service.js),
// Berlin address register (address.service.js), R2 storage (file-store.service.js),
// encrypted bank details (utils/bank-encryption.js), retention rules
// (account-privacy.service.js, worker-application.controller.js).
// No analytics or marketing trackers are used – update this page if that changes.

type Content = { title: string; intro: React.ReactNode; sections: LegalSection[] };

const linkClass = 'font-semibold text-pine underline underline-offset-2';
const Mail = () => <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>;

const CONTENT: Record<Locale, () => Content> = {
  de: () => ({
    title: 'Datenschutzerklärung',
    intro: (
      <p className="m-0">
        Mit dieser Erklärung informieren wir dich darüber, welche personenbezogenen Daten wir verarbeiten, wenn du unsere Website nutzt, eine
        Reinigung buchst, einen Gutschein kaufst oder als Reinigungskraft mit uns arbeitest – und welche Rechte du hast.
      </p>
    ),
    sections: [
      {
        title: '1. Verantwortlicher',
        body: (
          <>
            <p>
              {COMPANY.name}, Inhaber {COMPANY.owner}
              <br />
              {COMPANY.street}, {COMPANY.postcode} {COMPANY.city}, Deutschland
              <br />
              E-Mail: <Mail />, Telefon: <a href={CONTACT.phoneHref}>{CONTACT.phoneDisplay}</a>
            </p>
            <p>
              Einen Datenschutzbeauftragten haben wir nicht benannt, da hierzu keine gesetzliche Pflicht besteht. Bei allen Fragen zum Datenschutz
              erreichst du uns unter <Mail />.
            </p>
          </>
        ),
      },
      {
        title: '2. Rechtsgrundlagen im Überblick',
        body: (
          <>
            <p>Wir verarbeiten personenbezogene Daten auf folgenden Rechtsgrundlagen der Datenschutz-Grundverordnung (DSGVO):</p>
            <ul>
              <li>Art. 6 Abs. 1 lit. b DSGVO – Erfüllung eines Vertrags oder vorvertragliche Maßnahmen (z. B. Konto, Buchung, Zahlung, Gutschein)</li>
              <li>Art. 6 Abs. 1 lit. c DSGVO – rechtliche Verpflichtungen (z. B. steuer- und handelsrechtliche Aufbewahrungspflichten)</li>
              <li>
                Art. 6 Abs. 1 lit. f DSGVO – berechtigte Interessen (z. B. sicherer Betrieb der Website, Missbrauchsverhinderung,
                Qualitätssicherung, Durchsetzung von Ansprüchen)
              </li>
              <li>Art. 6 Abs. 1 lit. a DSGVO – Einwilligung (z. B. Anmeldung mit Google)</li>
            </ul>
          </>
        ),
      },
      {
        title: '3. Aufruf der Website und Server-Logfiles',
        body: (
          <>
            <p>
              Beim Aufruf der Website verarbeiten unsere Server technisch notwendige Daten: IP-Adresse, Datum und Uhrzeit, aufgerufene Seite bzw.
              Schnittstelle, Statuscode, übertragene Datenmenge sowie Browser- und Betriebssysteminformationen. Wir nutzen diese Daten, um die
              Website auszuliefern, ihre Sicherheit zu gewährleisten (z. B. Abwehr von Angriffen, Begrenzung von Anfragen) und Fehler zu
              analysieren. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO.
            </p>
            <p>
              Server-Logfiles werden automatisch rotiert und nach kurzer Zeit überschrieben. Schriften und alle übrigen Bestandteile der Website
              liefern wir von unseren eigenen Servern aus; beim Seitenaufruf werden keine Daten an Dritte wie Schrift- oder Analyseanbieter
              übertragen.
            </p>
          </>
        ),
      },
      {
        title: '4. Cookies und lokale Speicherung',
        body: (
          <>
            <p>Wir verwenden ausschließlich technisch notwendige Cookies und Speichertechniken:</p>
            <ul>
              <li>
                <strong>fiduxa_session</strong> – hält dich nach der Anmeldung angemeldet (HttpOnly, nur über HTTPS). Laufzeit: bei Kundinnen,
                Kunden und Reinigungskräften 7 Tage (verlängert sich bei Nutzung), bei Administratoren 24 Stunden; beim Abmelden wird es gelöscht.
              </li>
              <li>
                <strong>fiduxa_oauth</strong> – nur während der Anmeldung mit Google, schützt den Anmeldevorgang vor Manipulation. Laufzeit: 10
                Minuten.
              </li>
              <li>
                <strong>fiduxa_locale</strong> – speichert die von dir gewählte Sprache. Laufzeit: 1 Jahr.
              </li>
              <li>
                Sitzungsspeicher deines Browsers (sessionStorage) – sichert Eingaben in Formularen, z. B. im Buchungsablauf, damit sie beim
                Neuladen nicht verloren gehen. Die Daten bleiben auf deinem Gerät und werden beim Schließen des Tabs gelöscht.
              </li>
            </ul>
            <p>
              Diese Speicherung ist unbedingt erforderlich, um die von dir ausdrücklich gewünschten Funktionen bereitzustellen, und bedarf daher
              keiner Einwilligung (§ 25 Abs. 2 Nr. 2 TDDDG). Die weitere Verarbeitung erfolgt nach Art. 6 Abs. 1 lit. b bzw. lit. f DSGVO. Wir
              setzen keine Analyse-, Tracking- oder Marketing-Cookies und keine Werbenetzwerke ein.
            </p>
          </>
        ),
      },
      {
        title: '5. Kundenkonto und Anmeldung',
        body: (
          <>
            <p>
              Für Buchungen und den Kauf von Gutscheinen brauchst du ein Kundenkonto. Dabei verarbeiten wir Name, E-Mail-Adresse, Telefonnummer,
              Passwort (nur als sicherer Hash gespeichert), Sprache, deine Adresse und ggf. eine abweichende Rechnungsadresse sowie Zeitpunkt und
              Version deiner Zustimmung zu AGB und Datenschutzerklärung. Zur Bestätigung deiner E-Mail-Adresse senden wir dir einen Link.
              Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.
            </p>
            <p>
              <strong>Anmeldung mit Google:</strong> Wenn du „Mit Google anmelden“ wählst, übermittelt uns Google Ireland Limited, Gordon House,
              Barrow Street, Dublin 4, Irland, nach deiner Bestätigung deinen Namen, deine E-Mail-Adresse, die Information, ob sie bestätigt ist,
              und eine Google-Kennung. Dein Google-Passwort erhalten wir nicht. Rechtsgrundlage ist deine Einwilligung (Art. 6 Abs. 1 lit. a
              DSGVO) sowie Art. 6 Abs. 1 lit. b DSGVO für die Kontoführung. Du kannst die Verbindung jederzeit in deinem Google-Konto aufheben und
              dich stattdessen mit E-Mail und Passwort anmelden. Google kann Daten auch in den USA verarbeiten (siehe Abschnitt 14). Bieten wir
              zusätzlich die Anmeldung mit Apple an, gilt dies entsprechend für Apple Distribution International Ltd., Cork, Irland.
            </p>
            <p>
              Um zu verhindern, dass Willkommensrabatte mehrfach mit verschiedenen Konten genutzt werden, gleichen wir E-Mail-Adresse,
              Telefonnummer und Adresse in vereinheitlichter Form ab (Art. 6 Abs. 1 lit. f DSGVO).
            </p>
          </>
        ),
      },
      {
        title: '6. Buchungen und Durchführung der Reinigung',
        body: (
          <>
            <p>
              Für Buchungen verarbeiten wir Adresse, Postleitzahl, Etage, Zugangshinweise, Angaben zur Wohnung (Fläche, Zustand, Haustiere),
              gewählte Leistung, Extras, Stunden, Termin, Hinweise, Preis-, Zahlungs- und Statusdaten (z. B. Stornierungen, Erstattungen,
              Verlängerungen, tatsächliche Start- und Endzeiten), Nachrichten zur Buchung zwischen dir, der Reinigungskraft und uns sowie bei
              regelmäßigen Reinigungen die Daten deines Putzplans. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.
            </p>
            <p>
              <strong>Adressprüfung:</strong> Deine Adresse gleichen wir mit dem amtlichen Berliner Adressverzeichnis ab, das wir als Kopie auf
              unseren eigenen Servern vorhalten. So erkennen wir Tippfehler und falsche Postleitzahlen; dabei werden keine Daten an Dritte
              übermittelt. Adressen, die im Verzeichnis nicht gefunden werden, markieren wir zur manuellen Prüfung (Art. 6 Abs. 1 lit. b und f
              DSGVO).
            </p>
            <p>
              <strong>Weitergabe an Reinigungskräfte:</strong> Die eingesetzte Reinigungskraft erhält nur die für den Einsatz erforderlichen
              Angaben – Name, Adresse, Telefonnummer, Zugangshinweise, Leistungsumfang und Hinweise –, aber keine Preise und keine
              E-Mail-Adresse (Art. 6 Abs. 1 lit. b DSGVO).
            </p>
          </>
        ),
      },
      {
        title: '7. Auswahl der Reinigungskraft und automatisierte Entscheidungen',
        body: (
          <>
            <p>
              Welche Reinigungskräfte einen Auftrag angeboten bekommen, ermittelt ein Algorithmus anhand von Verfügbarkeit, Entfernung,
              angebotenen Leistungen, Bewertungen, Zuverlässigkeit, Kundenwünschen (z. B. bisherige Reinigungskraft) und einer fairen
              Auslastung. Für Kundinnen und Kunden hat das keine rechtliche oder ähnlich erhebliche Wirkung; es bestimmt nur, wer den Auftrag
              ausführt.
            </p>
            <p>
              Für Reinigungskräfte werden außerdem die Provisionsstufe anhand von Aufträgen und Bewertungen sowie Zuverlässigkeitspunkte (z. B.
              bei kurzfristiger Rückgabe oder Nichterscheinen) automatisch berechnet; bei zu vielen Punkten wird ein Konto vorübergehend
              pausiert. Diese Regeln sind Teil der Zusammenarbeit (Art. 22 Abs. 2 lit. a DSGVO). Betroffene Reinigungskräfte können jederzeit
              verlangen, dass eine Person aus unserem Team die Entscheidung überprüft, ihren Standpunkt darlegen und die Entscheidung anfechten.
            </p>
          </>
        ),
      },
      {
        title: '8. Zahlungen über Mollie, Trinkgelder und Gutscheine',
        body: (
          <>
            <p>
              Online-Zahlungen, Erstattungen und Trinkgelder wickeln wir über den Zahlungsdienstleister Mollie B.V., Keizersgracht 126, 1015 CW
              Amsterdam, Niederlande, ab. Du gibst deine Zahlungsdaten direkt auf der Bezahlseite von Mollie ein; zur Abwicklung der Zahlung
              übermitteln wir Mollie Betrag, Währung und Buchungsreferenz und erhalten von Mollie Informationen zum Zahlungsstatus und eine
              Transaktionskennung. Es gilt außerdem die Datenschutzerklärung von Mollie (https://www.mollie.com/privacy). Rechtsgrundlage ist Art.
              6 Abs. 1 lit. b DSGVO, für die Aufbewahrung der Zahlungsbelege Art. 6 Abs. 1 lit. c DSGVO.
            </p>
            <p>
              Beim Kauf eines Gutscheins verarbeiten wir zusätzlich den Namen und die E-Mail-Adresse der beschenkten Person, deine Nachricht und
              das gewünschte Versanddatum. Ein Gutschein wird mit dem Kundenkonto verknüpft, das ihn zuerst einlöst; Guthabenbewegungen
              protokollieren wir (Art. 6 Abs. 1 lit. b DSGVO).
            </p>
          </>
        ),
      },
      {
        title: '9. Rechnungen',
        body: (
          <p>
            Für jede bezahlte Buchung erstellen wir eine Rechnung (PDF), senden sie dir per E-Mail und stellen sie in deinem Konto bereit. Außerdem
            kannst du dort eine Jahresbescheinigung nach § 35a EStG abrufen. Rechnungen bewahren wir nach den gesetzlichen Fristen auf (Art. 6 Abs.
            1 lit. c DSGVO, siehe Abschnitt 15).
          </p>
        ),
      },
      {
        title: '10. Bewertungen, Beschwerden und Feedback',
        body: (
          <>
            <p>
              Nach einer Reinigung kannst du die Reinigungskraft bewerten. Deine Bewertung (Sterne und Kommentar) erscheint mit deinem Vornamen und
              dem ersten Buchstaben deines Nachnamens im öffentlichen Profil der Reinigungskraft. Reinigungskräfte können einer Bewertung
              widersprechen; wir prüfen dann den Fall (Art. 6 Abs. 1 lit. b und f DSGVO).
            </p>
            <p>
              Reinigungskräfte können auch dich nach einem Einsatz bewerten und Hinweise zum Einsatz geben (z. B. kein Zugang). Diese Angaben sind
              nicht öffentlich, werden dir nicht angezeigt und dienen nur unserer Qualitätssicherung und dem Schutz unserer Reinigungskräfte (Art.
              6 Abs. 1 lit. f DSGVO).
            </p>
            <p>
              Reichst du eine Beschwerde ein, verarbeiten wir deine Angaben und hochgeladene Fotos, um den Fall zu prüfen und zu lösen (Art. 6 Abs.
              1 lit. b und f DSGVO).
            </p>
            <p>
              <strong>Trustpilot:</strong> Sobald wir echte Kundenbewertungen auf unserer Website anzeigen, laden wir dich nach einer
              abgeschlossenen Reinigung zusätzlich über die Trustpilot A/S (Pilestræde 58, 1112 Kopenhagen, Dänemark) zu einer Bewertung ein. Dazu
              erhält Trustpilot deinen Namen, deine E-Mail-Adresse und die Buchungsreferenz. Ob du eine Bewertung abgibst, entscheidest du selbst.
              Im Fußbereich der Website zeigen wir dann außerdem unsere Trustpilot-Bewertung über ein Widget von Trustpilot an; dabei wird deine
              IP-Adresse an Trustpilot übertragen. Rechtsgrundlage ist unser berechtigtes Interesse an echten, unabhängigen Kundenbewertungen (Art.
              6 Abs. 1 lit. f DSGVO). Du kannst der Einladung jederzeit widersprechen, z. B. per E-Mail an uns. Weitere Informationen:
              https://legal.trustpilot.com/for-reviewers/end-user-privacy-terms
            </p>
          </>
        ),
      },
      {
        title: '11. E-Mails',
        body: (
          <p>
            Wir senden dir E-Mails, die zur Buchung und zu deinem Konto gehören – z. B. Bestätigungen, Erinnerungen, Hinweise zu Änderungen,
            Rechnungen, Bitten um eine Bewertung und Antworten auf deine Anfragen (Art. 6 Abs. 1 lit. b und f DSGVO). Einen Newsletter versenden
            wir nicht. Für den Versand nutzen wir die E-Mail-Server der IONOS SE, Elgendorfer Str. 57, 56410 Montabaur, als Auftragsverarbeiter.
          </p>
        ),
      },
      {
        title: '12. Kontakt- und Gewerbeanfragen',
        body: (
          <p>
            Wenn du uns über das Kontaktformular, per E-Mail oder Telefon kontaktierst oder ein Angebot für Büro- und Gewerbereinigung anfragst,
            verarbeiten wir deine Angaben (z. B. Name, E-Mail, Telefon, Unternehmens- und Objektdaten, Nachricht), um deine Anfrage zu beantworten
            und ggf. ein Angebot zu erstellen (Art. 6 Abs. 1 lit. b und f DSGVO).
          </p>
        ),
      },
      {
        title: '13. Reinigungskräfte: Bewerbung und Zusammenarbeit',
        body: (
          <>
            <p>
              <strong>Bewerbung:</strong> Wenn du dich über unser Formular als Reinigungskraft bewirbst, verarbeiten wir deine Kontaktdaten (Name,
              E-Mail-Adresse, Telefonnummer, Postleitzahl), deine Antworten im Formular (z. B. Sprachen, Arbeitserlaubnis, gewünschte
              Wochenstunden, Erfahrung, Fahrzeug, wie du von uns erfahren hast, deine Nachricht) sowie – falls du ihn hochlädst – deinen
              Lebenslauf. Wir nutzen diese Daten ausschließlich, um deine Bewerbung zu prüfen, Kontakt mit dir aufzunehmen und gegebenenfalls ein
              Konto für die Zusammenarbeit anzulegen (Art. 6 Abs. 1 lit. b DSGVO). Kommt keine Zusammenarbeit zustande, löschen wir deine
              Bewerbung einschließlich Lebenslauf automatisch 6 Monate nach Eingang; eine frühere Löschung kannst du jederzeit unter <Mail />{' '}
              verlangen.
            </p>
            <p>
              <strong>Zusammenarbeit:</strong> Für Reinigungskräfte verarbeiten wir Kontaktdaten, Profilangaben (Foto, Vorname, Beschreibung,
              Leistungen, Einsatzgebiete, Arbeitszeiten, Abwesenheiten), Nachweise zur Identität, Arbeitsberechtigung und ggf. Gewerbeanmeldung
              mit Gültigkeitsdaten, Aufträge, Arbeitszeiten, Bewertungen, Zuverlässigkeitspunkte, Verdienste, Trinkgelder und Auszahlungen. Die
              Bankverbindung (IBAN) für Auszahlungen per Banküberweisung speichern wir verschlüsselt (AES-256). Verdienste eines
              Monats werden am 5. des Folgemonats ausgezahlt. Rechtsgrundlagen sind Art. 6 Abs. 1 lit. b DSGVO, für steuerliche Pflichten Art. 6
              Abs. 1 lit. c DSGVO und für Qualitätssicherung und Sicherheit Art. 6 Abs. 1 lit. f DSGVO.
            </p>
            <p>
              Im öffentlichen Profil zeigen wir Foto, Vorname, Beschreibung, Leistungen, Einsatzgebiete, Bewertungen und Kennzahlen zur
              Zuverlässigkeit. Die Sichtbarkeit des Profils kannst du einschränken. Nachweisdokumente sind nur für unser Team zugänglich.
            </p>
          </>
        ),
      },
      {
        title: '14. Empfänger, Auftragsverarbeiter und Drittlandübermittlung',
        body: (
          <>
            <p>Wir setzen folgende Dienstleister als Auftragsverarbeiter ein (Art. 28 DSGVO):</p>
            <ul>
              <li>
                Amazon Web Services EMEA SARL, 38 Avenue John F. Kennedy, L-1855 Luxemburg – Hosting der Website, der Anwendung und der Datenbank
                in einem Rechenzentrum in Stockholm, Schweden (Region eu-north-1).
              </li>
              <li>
                Cloudflare, Inc., 101 Townsend St., San Francisco, CA 94107, USA – Speicherung von Dateien (Cloudflare R2), z. B. Rechnungen,
                Profilfotos, Nachweisdokumente, Lebensläufe und Beschwerdefotos; die Dateien sind nicht öffentlich zugänglich.
              </li>
              <li>IONOS SE, Elgendorfer Str. 57, 56410 Montabaur – Versand und Empfang von E-Mails.</li>
            </ul>
            <p>
              Zur Zahlungsabwicklung übermitteln wir Daten an Mollie (Abschnitt 8). Eigenständig verantwortlich sind Google bzw. Apple bei der
              Anmeldung (Abschnitt 5). Reinigungskräfte
              erhalten die in Abschnitt 6 genannten Angaben. Soweit gesetzlich erforderlich, übermitteln wir Daten an Behörden, z. B. an
              Finanzbehörden, sowie an Steuerberater, die zur Verschwiegenheit verpflichtet sind.
            </p>
            <p>
              Amazon Web Services, Cloudflare und Google haben Muttergesellschaften bzw. Sitz in den USA; ein Zugriff aus den USA oder eine
              Verarbeitung dort ist daher nicht ausgeschlossen. Die Unternehmen sind nach dem EU-US Data Privacy Framework zertifiziert, für das
              die EU-Kommission einen Angemessenheitsbeschluss erlassen hat (Art. 45 DSGVO); ergänzend bestehen Standardvertragsklauseln der
              EU-Kommission (Art. 46 Abs. 2 lit. c DSGVO).
            </p>
          </>
        ),
      },
      {
        title: '15. Speicherdauer',
        body: (
          <>
            <p>Wir speichern personenbezogene Daten nur so lange, wie es für den jeweiligen Zweck erforderlich ist:</p>
            <ul>
              <li>Kundenkonto: bis zur Löschung des Kontos durch dich (im Kundenkonto jederzeit möglich, sofern keine offenen Buchungen bestehen).</li>
              <li>
                Buchungen, Rechnungen, Zahlungs- und Auszahlungsbelege: nach den gesetzlichen Aufbewahrungsfristen (§ 147 AO, § 14b UStG) bis zu
                10 Jahre. Löschst du dein Konto, werden alle übrigen persönlichen Angaben auf diesen Belegen anonymisiert.
              </li>
              <li>Bankverbindung von Reinigungskräften: bis alle Auszahlungen abgeschlossen sind, danach wird sie gelöscht.</li>
              <li>Bewerbungen ohne Zusammenarbeit: 6 Monate nach Eingang.</li>
              <li>
                Anfragen, Nachrichten und Beschwerden: bis zur Erledigung und darüber hinaus nur, soweit Aufbewahrungspflichten bestehen oder die
                Daten zur Abwehr von Ansprüchen erforderlich sind.
              </li>
              <li>Server-Logfiles: kurzfristig, sie werden automatisch rotiert und überschrieben.</li>
            </ul>
          </>
        ),
      },
      {
        title: '16. Pflicht zur Bereitstellung und Datensicherheit',
        body: (
          <p>
            Die Angaben, die für Konto und Buchung als Pflichtfelder gekennzeichnet sind, benötigen wir zur Vertragsdurchführung; ohne sie ist
            keine Buchung möglich. Alle Verbindungen sind TLS-verschlüsselt (HTTPS), Passwörter werden nur als Hash gespeichert, Bankverbindungen
            verschlüsselt, und der Zugriff auf Daten ist auf die Personen beschränkt, die ihn für ihre Aufgabe brauchen.
          </p>
        ),
      },
      {
        title: '17. Deine Rechte',
        body: (
          <>
            <p>Du hast nach Maßgabe der DSGVO das Recht auf:</p>
            <ul>
              <li>Auskunft (Art. 15 DSGVO)</li>
              <li>Berichtigung (Art. 16 DSGVO)</li>
              <li>Löschung (Art. 17 DSGVO)</li>
              <li>Einschränkung der Verarbeitung (Art. 18 DSGVO)</li>
              <li>Datenübertragbarkeit (Art. 20 DSGVO)</li>
              <li>Widerruf erteilter Einwilligungen mit Wirkung für die Zukunft (Art. 7 Abs. 3 DSGVO)</li>
            </ul>
            <p>
              <strong>Widerspruchsrecht (Art. 21 DSGVO):</strong> Verarbeiten wir Daten auf Grundlage berechtigter Interessen (Art. 6 Abs. 1 lit.
              f DSGVO), kannst du aus Gründen, die sich aus deiner besonderen Situation ergeben, jederzeit widersprechen.
            </p>
            <p>
              Deine Daten kannst du im Kundenkonto selbst exportieren und dein Konto dort löschen. Für alle anderen Anliegen genügt eine Nachricht
              an <Mail />.
            </p>
            <p>
              Du hast außerdem das Recht, dich bei einer Datenschutz-Aufsichtsbehörde zu beschweren (Art. 77 DSGVO). Für uns zuständig ist die
              Berliner Beauftragte für Datenschutz und Informationsfreiheit, Alt-Moabit 59–61, 10555 Berlin.
            </p>
          </>
        ),
      },
      {
        title: '18. Änderungen dieser Erklärung',
        body: (
          <p>
            Wir passen diese Datenschutzerklärung an, wenn sich unsere Leistungen oder die Rechtslage ändern. Es gilt die jeweils auf dieser Seite
            veröffentlichte Fassung. Informationen zu unseren Vertragsbedingungen findest du in den{' '}
            <Link href="/agb" className={linkClass}>
              AGB
            </Link>
            .
          </p>
        ),
      },
    ],
  }),
  en: () => ({
    title: 'Privacy policy',
    intro: (
      <p className="m-0">
        This policy explains which personal data we process when you use our website, book a cleaning, buy a gift card or work with us as a
        cleaner – and what rights you have.
      </p>
    ),
    sections: [
      {
        title: '1. Controller',
        body: (
          <>
            <p>
              {COMPANY.name}, owner {COMPANY.owner}
              <br />
              {COMPANY.street}, {COMPANY.postcode} {COMPANY.city}, Germany
              <br />
              Email: <Mail />, phone: <a href={CONTACT.phoneHref}>{CONTACT.phoneDisplay}</a>
            </p>
            <p>
              We have not appointed a data protection officer as there is no legal obligation to do so. For any questions about data protection,
              you can reach us at <Mail />.
            </p>
          </>
        ),
      },
      {
        title: '2. Legal bases at a glance',
        body: (
          <>
            <p>We process personal data on the following legal bases of the General Data Protection Regulation (GDPR):</p>
            <ul>
              <li>Art. 6(1)(b) GDPR – performance of a contract or pre-contractual steps (e.g. account, booking, payment, gift card)</li>
              <li>Art. 6(1)(c) GDPR – legal obligations (e.g. retention obligations under tax and commercial law)</li>
              <li>
                Art. 6(1)(f) GDPR – legitimate interests (e.g. secure operation of the website, prevention of misuse, quality assurance,
                enforcement of claims)
              </li>
              <li>Art. 6(1)(a) GDPR – consent (e.g. sign-in with Google)</li>
            </ul>
          </>
        ),
      },
      {
        title: '3. Visiting the website and server log files',
        body: (
          <>
            <p>
              When you visit the website, our servers process technically necessary data: IP address, date and time, page or interface accessed,
              status code, amount of data transferred and browser and operating system information. We use this data to deliver the website,
              ensure its security (e.g. defending against attacks, limiting requests) and analyse errors. The legal basis is Art. 6(1)(f) GDPR.
            </p>
            <p>
              Server log files are rotated automatically and overwritten after a short time. We serve fonts and all other parts of the website from
              our own servers; no data is transferred to third parties such as font or analytics providers when you visit a page.
            </p>
          </>
        ),
      },
      {
        title: '4. Cookies and local storage',
        body: (
          <>
            <p>We only use technically necessary cookies and storage technologies:</p>
            <ul>
              <li>
                <strong>fiduxa_session</strong> – keeps you signed in (HttpOnly, HTTPS only). Lifetime: 7 days for customers and cleaners
                (renewed when used), 24 hours for administrators; deleted when you sign out.
              </li>
              <li>
                <strong>fiduxa_oauth</strong> – only during sign-in with Google, protects the sign-in process against manipulation. Lifetime: 10
                minutes.
              </li>
              <li>
                <strong>fiduxa_locale</strong> – stores the language you chose. Lifetime: 1 year.
              </li>
              <li>
                Your browser’s session storage – keeps what you enter in forms, e.g. in the booking process, so that it is not lost when the page
                reloads. The data stays on your device and is deleted when you close the tab.
              </li>
            </ul>
            <p>
              This storage is strictly necessary to provide the functions you have expressly requested and therefore does not require consent
              (Section 25 (2) No. 2 TDDDG). Further processing is based on Art. 6(1)(b) or (f) GDPR. We do not use analytics, tracking or
              marketing cookies or advertising networks.
            </p>
          </>
        ),
      },
      {
        title: '5. Customer account and sign-in',
        body: (
          <>
            <p>
              You need a customer account to book and to buy gift cards. We process your name, email address, phone number, password (stored only
              as a secure hash), language, your address and any separate billing address, as well as the time and version of your acceptance of
              the terms and conditions and privacy policy. We send you a link to confirm your email address. The legal basis is Art. 6(1)(b)
              GDPR.
            </p>
            <p>
              <strong>Sign-in with Google:</strong> If you choose “Sign in with Google”, Google Ireland Limited, Gordon House, Barrow Street,
              Dublin 4, Ireland, transmits your name, your email address, whether it has been verified and a Google identifier to us after you
              confirm. We do not receive your Google password. The legal basis is your consent (Art. 6(1)(a) GDPR) and Art. 6(1)(b) GDPR for
              managing your account. You can remove the connection in your Google account at any time and sign in with email and password instead.
              Google may also process data in the USA (see section 14). If we additionally offer sign-in with Apple, the same applies to Apple
              Distribution International Ltd., Cork, Ireland.
            </p>
            <p>
              To prevent welcome discounts from being used several times with different accounts, we compare email addresses, phone numbers and
              addresses in a normalised form (Art. 6(1)(f) GDPR).
            </p>
          </>
        ),
      },
      {
        title: '6. Bookings and carrying out the cleaning',
        body: (
          <>
            <p>
              For bookings we process the address, postcode, floor, access notes, details of the home (size, condition, pets), chosen service,
              extras, hours, appointment, notes, price, payment and status data (e.g. cancellations, refunds, extensions, actual start and end
              times), messages about the booking between you, the cleaner and us and, for regular cleaning, the details of your cleaning plan. The
              legal basis is Art. 6(1)(b) GDPR.
            </p>
            <p>
              <strong>Address check:</strong> We compare your address with the official Berlin address register, a copy of which we keep on our own
              servers. This lets us detect typing errors and wrong postcodes; no data is transferred to third parties. Addresses not found in the
              register are flagged for manual review (Art. 6(1)(b) and (f) GDPR).
            </p>
            <p>
              <strong>Disclosure to cleaners:</strong> The assigned cleaner only receives the details needed for the job – name, address, phone
              number, access notes, scope of services and notes – but no prices and no email address (Art. 6(1)(b) GDPR).
            </p>
          </>
        ),
      },
      {
        title: '7. Choosing the cleaner and automated decisions',
        body: (
          <>
            <p>
              An algorithm determines which cleaners are offered a job, based on availability, distance, services offered, ratings, reliability,
              customer preferences (e.g. previous cleaner) and a fair workload. For customers, this has no legal or similarly significant effect;
              it only determines who carries out the job.
            </p>
            <p>
              For cleaners, the commission level (based on jobs and ratings) and reliability points (e.g. for handing back a job at short notice
              or not showing up) are also calculated automatically; with too many points an account is paused temporarily. These rules are part of
              working together (Art. 22(2)(a) GDPR). Cleaners concerned can at any time request that a member of our team reviews the decision,
              express their point of view and contest the decision.
            </p>
          </>
        ),
      },
      {
        title: '8. Payments via Mollie, tips and gift cards',
        body: (
          <>
            <p>
              Online payments, refunds and tips are processed via the payment service provider Mollie B.V., Keizersgracht 126, 1015 CW Amsterdam,
              the Netherlands. You enter your payment details directly on Mollie’s payment page; to process the payment we send Mollie the amount,
              currency and booking reference and receive information on the payment status and a transaction ID from Mollie. Mollie’s privacy
              statement also applies (https://www.mollie.com/privacy). The legal basis is Art. 6(1)(b) GDPR, and Art. 6(1)(c) GDPR for keeping
              payment records.
            </p>
            <p>
              When you buy a gift card, we also process the name and email address of the recipient, your message and the desired delivery date. A
              gift card is linked to the customer account that redeems it first; we log balance changes (Art. 6(1)(b) GDPR).
            </p>
          </>
        ),
      },
      {
        title: '9. Invoices',
        body: (
          <p>
            For every paid booking we create an invoice (PDF), send it to you by email and make it available in your account. You can also
            download an annual statement under Section 35a EStG there. We keep invoices for the statutory periods (Art. 6(1)(c) GDPR, see section 15).
          </p>
        ),
      },
      {
        title: '10. Reviews, complaints and feedback',
        body: (
          <>
            <p>
              After a cleaning you can rate the cleaner. Your review (stars and comment) appears with your first name and the first letter of your
              last name on the cleaner’s public profile. Cleaners can object to a review; we then review the case (Art. 6(1)(b) and (f) GDPR).
            </p>
            <p>
              Cleaners can also rate you after a job and give notes about the job (e.g. no access). This information is not public, is not shown
              to you and is used only for our quality assurance and to protect our cleaners (Art. 6(1)(f) GDPR).
            </p>
            <p>
              If you submit a complaint, we process your details and uploaded photos in order to review and resolve the case (Art. 6(1)(b) and (f)
              GDPR).
            </p>
            <p>
              <strong>Trustpilot:</strong> Once we show real customer reviews on our website, we additionally invite you to leave a review via
              Trustpilot A/S (Pilestræde 58, 1112 Copenhagen, Denmark) after a completed cleaning. For this, Trustpilot receives your name, email
              address and booking reference. Whether you leave a review is up to you. In the website footer we then also show our Trustpilot rating
              via a Trustpilot widget, which transfers your IP address to Trustpilot. The legal basis is our legitimate interest in genuine,
              independent customer reviews (Art. 6(1)(f) GDPR). You can object to the invitation at any time, e.g. by emailing us. More information:
              https://legal.trustpilot.com/for-reviewers/end-user-privacy-terms
            </p>
          </>
        ),
      },
      {
        title: '11. Emails',
        body: (
          <p>
            We send you emails related to your booking and account – e.g. confirmations, reminders, notices of changes, invoices, requests for a
            review and replies to your enquiries (Art. 6(1)(b) and (f) GDPR). We do not send a newsletter. For sending emails we use the mail
            servers of IONOS SE, Elgendorfer Str. 57, 56410 Montabaur, Germany, as a processor.
          </p>
        ),
      },
      {
        title: '12. Contact and business enquiries',
        body: (
          <p>
            If you contact us via the contact form, by email or phone, or request a quotation for office and commercial cleaning, we process your
            details (e.g. name, email, phone, company and property details, message) to answer your enquiry and, where applicable, prepare a
            quotation (Art. 6(1)(b) and (f) GDPR).
          </p>
        ),
      },
      {
        title: '13. Cleaners: application and working together',
        body: (
          <>
            <p>
              <strong>Application:</strong> If you apply as a cleaner via our form, we process your contact details (name, email address, phone
              number, postcode), your answers in the form (e.g. languages, work permit, preferred weekly hours, experience, vehicle, how you heard
              about us, your message) and – if you upload it – your CV. We use this data solely to review your application, contact you and,
              where applicable, set up an account for working together (Art. 6(1)(b) GDPR). If no collaboration comes about, we delete your
              application including your CV automatically 6 months after we receive it; you can request earlier deletion at any time at <Mail />.
            </p>
            <p>
              <strong>Working together:</strong> For cleaners we process contact details, profile details (photo, first name, description,
              services, service areas, working hours, absences), proof of identity, right to work and, where applicable, business registration
              with validity dates, jobs, working times, ratings, reliability points, earnings, tips and payouts. We store bank details (IBAN)
              for payouts by bank transfer encrypted (AES-256). Earnings of a month are paid out on the 5th of the following
              month. The legal bases are Art. 6(1)(b) GDPR, Art. 6(1)(c) GDPR for tax obligations and Art. 6(1)(f) GDPR for quality assurance and
              security.
            </p>
            <p>
              The public profile shows the photo, first name, description, services, service areas, ratings and reliability figures. You can
              restrict the visibility of your profile. Documents are only accessible to our team.
            </p>
          </>
        ),
      },
      {
        title: '14. Recipients, processors and third-country transfers',
        body: (
          <>
            <p>We use the following service providers as processors (Art. 28 GDPR):</p>
            <ul>
              <li>
                Amazon Web Services EMEA SARL, 38 Avenue John F. Kennedy, L-1855 Luxembourg – hosting of the website, the application and the
                database in a data centre in Stockholm, Sweden (region eu-north-1).
              </li>
              <li>
                Cloudflare, Inc., 101 Townsend St., San Francisco, CA 94107, USA – file storage (Cloudflare R2), e.g. invoices, profile photos,
                documents, CVs and complaint photos; the files are not publicly accessible.
              </li>
              <li>IONOS SE, Elgendorfer Str. 57, 56410 Montabaur, Germany – sending and receiving emails.</li>
            </ul>
            <p>
              To process payments we transfer data to Mollie (section 8). Google or Apple for sign-in (section 5) are independent controllers.
              Cleaners receive the details listed in
              section 6. Where required by law, we transfer data to authorities, e.g. tax authorities, and to tax advisers who are bound to
              confidentiality.
            </p>
            <p>
              Amazon Web Services, Cloudflare and Google have parent companies or registered offices in the USA; access from or processing in the
              USA can therefore not be ruled out. These companies are certified under the EU-US Data Privacy Framework, for which the European
              Commission has adopted an adequacy decision (Art. 45 GDPR); in addition, standard contractual clauses of the European Commission are
              in place (Art. 46(2)(c) GDPR).
            </p>
          </>
        ),
      },
      {
        title: '15. Storage period',
        body: (
          <>
            <p>We store personal data only for as long as necessary for the respective purpose:</p>
            <ul>
              <li>Customer account: until you delete the account (possible at any time in the customer account if there are no open bookings).</li>
              <li>
                Bookings, invoices, payment and payout records: for the statutory retention periods (Section 147 AO, Section 14b UStG) of up to 10
                years. If you delete your account, all other personal details on these records are anonymised.
              </li>
              <li>Cleaners’ bank details: until all payouts have been completed, then they are deleted.</li>
              <li>Applications without collaboration: 6 months after receipt.</li>
              <li>
                Enquiries, messages and complaints: until they have been dealt with, and beyond that only where retention obligations apply or the
                data is needed to defend against claims.
              </li>
              <li>Server log files: short-term, they are rotated automatically and overwritten.</li>
            </ul>
          </>
        ),
      },
      {
        title: '16. Obligation to provide data and data security',
        body: (
          <p>
            We need the details marked as mandatory for the account and booking in order to perform the contract; without them, no booking is
            possible. All connections are TLS-encrypted (HTTPS), passwords are stored only as hashes, bank details are encrypted and access to
            data is limited to the people who need it for their tasks.
          </p>
        ),
      },
      {
        title: '17. Your rights',
        body: (
          <>
            <p>Under the GDPR you have the right to:</p>
            <ul>
              <li>access (Art. 15 GDPR)</li>
              <li>rectification (Art. 16 GDPR)</li>
              <li>erasure (Art. 17 GDPR)</li>
              <li>restriction of processing (Art. 18 GDPR)</li>
              <li>data portability (Art. 20 GDPR)</li>
              <li>withdraw consent with effect for the future (Art. 7(3) GDPR)</li>
            </ul>
            <p>
              <strong>Right to object (Art. 21 GDPR):</strong> Where we process data on the basis of legitimate interests (Art. 6(1)(f) GDPR), you
              can object at any time on grounds relating to your particular situation.
            </p>
            <p>
              You can export your data yourself in the customer account and delete your account there. For all other requests, a message to{' '}
              <Mail /> is enough.
            </p>
            <p>
              You also have the right to lodge a complaint with a data protection supervisory authority (Art. 77 GDPR). The authority responsible
              for us is the Berlin Commissioner for Data Protection and Freedom of Information (Berliner Beauftragte für Datenschutz und
              Informationsfreiheit), Alt-Moabit 59–61, 10555 Berlin, Germany.
            </p>
          </>
        ),
      },
      {
        title: '18. Changes to this policy',
        body: (
          <p>
            We update this privacy policy when our services or the legal situation change. The version published on this page applies. Information
            on our contract terms can be found in the{' '}
            <Link href="/agb" className={linkClass}>
              terms and conditions
            </Link>
            .
          </p>
        ),
      },
    ],
  }),
  pl: () => ({
    title: 'Polityka prywatności',
    intro: (
      <p className="m-0">
        W niniejszej polityce informujemy, jakie dane osobowe przetwarzamy, gdy korzystasz z naszej strony, rezerwujesz sprzątanie, kupujesz bon
        podarunkowy lub współpracujesz z nami jako osoba sprzątająca – oraz jakie masz prawa.
      </p>
    ),
    sections: [
      {
        title: '1. Administrator',
        body: (
          <>
            <p>
              {COMPANY.name}, właściciel {COMPANY.owner}
              <br />
              {COMPANY.street}, {COMPANY.postcode} {COMPANY.city}, Niemcy
              <br />
              E-mail: <Mail />, telefon: <a href={CONTACT.phoneHref}>{CONTACT.phoneDisplay}</a>
            </p>
            <p>
              Nie wyznaczyliśmy inspektora ochrony danych, ponieważ nie mamy takiego obowiązku prawnego. We wszystkich sprawach dotyczących
              ochrony danych możesz się z nami skontaktować pod adresem <Mail />.
            </p>
          </>
        ),
      },
      {
        title: '2. Podstawy prawne w skrócie',
        body: (
          <>
            <p>Przetwarzamy dane osobowe na następujących podstawach prawnych ogólnego rozporządzenia o ochronie danych (RODO):</p>
            <ul>
              <li>art. 6 ust. 1 lit. b RODO – wykonanie umowy lub działania przed jej zawarciem (np. konto, rezerwacja, płatność, bon)</li>
              <li>art. 6 ust. 1 lit. c RODO – obowiązki prawne (np. obowiązki przechowywania wynikające z prawa podatkowego i handlowego)</li>
              <li>
                art. 6 ust. 1 lit. f RODO – prawnie uzasadnione interesy (np. bezpieczne działanie strony, zapobieganie nadużyciom, kontrola
                jakości, dochodzenie roszczeń)
              </li>
              <li>art. 6 ust. 1 lit. a RODO – zgoda (np. logowanie przez Google)</li>
            </ul>
          </>
        ),
      },
      {
        title: '3. Odwiedzanie strony i logi serwera',
        body: (
          <>
            <p>
              Podczas odwiedzania strony nasze serwery przetwarzają technicznie niezbędne dane: adres IP, datę i godzinę, wywołaną stronę lub
              interfejs, kod statusu, ilość przesłanych danych oraz informacje o przeglądarce i systemie operacyjnym. Wykorzystujemy je do
              udostępniania strony, zapewnienia jej bezpieczeństwa (np. odpieranie ataków, ograniczanie liczby zapytań) i analizy błędów.
              Podstawą prawną jest art. 6 ust. 1 lit. f RODO.
            </p>
            <p>
              Logi serwera są automatycznie rotowane i po krótkim czasie nadpisywane. Czcionki i wszystkie inne elementy strony udostępniamy z
              naszych własnych serwerów; przy odwiedzaniu strony żadne dane nie są przekazywane osobom trzecim, takim jak dostawcy czcionek lub
              narzędzi analitycznych.
            </p>
          </>
        ),
      },
      {
        title: '4. Pliki cookie i pamięć lokalna',
        body: (
          <>
            <p>Używamy wyłącznie technicznie niezbędnych plików cookie i technik przechowywania danych:</p>
            <ul>
              <li>
                <strong>fiduxa_session</strong> – utrzymuje zalogowanie (HttpOnly, tylko przez HTTPS). Czas przechowywania: 7 dni dla klientów i
                osób sprzątających (przedłużany przy korzystaniu), 24 godziny dla administratorów; usuwany po wylogowaniu.
              </li>
              <li>
                <strong>fiduxa_oauth</strong> – tylko podczas logowania przez Google, chroni proces logowania przed manipulacją. Czas
                przechowywania: 10 minut.
              </li>
              <li>
                <strong>fiduxa_locale</strong> – zapisuje wybrany język. Czas przechowywania: 1 rok.
              </li>
              <li>
                Pamięć sesji przeglądarki (sessionStorage) – zachowuje dane wpisane w formularzach, np. podczas rezerwacji, aby nie zginęły po
                odświeżeniu strony. Dane pozostają na Twoim urządzeniu i są usuwane po zamknięciu karty.
              </li>
            </ul>
            <p>
              Takie przechowywanie jest bezwzględnie niezbędne do świadczenia funkcji, o które wyraźnie prosisz, i dlatego nie wymaga zgody (§ 25
              ust. 2 pkt 2 TDDDG). Dalsze przetwarzanie odbywa się na podstawie art. 6 ust. 1 lit. b lub f RODO. Nie używamy plików cookie
              analitycznych, śledzących ani marketingowych ani sieci reklamowych.
            </p>
          </>
        ),
      },
      {
        title: '5. Konto klienta i logowanie',
        body: (
          <>
            <p>
              Do rezerwacji i zakupu bonów potrzebne jest konto klienta. Przetwarzamy imię i nazwisko, adres e-mail, numer telefonu, hasło
              (przechowywane wyłącznie jako bezpieczny skrót), język, Twój adres i ewentualnie inny adres do faktury, a także datę i wersję
              akceptacji regulaminu i polityki prywatności. Aby potwierdzić adres e-mail, wysyłamy Ci link. Podstawą prawną jest art. 6 ust. 1
              lit. b RODO.
            </p>
            <p>
              <strong>Logowanie przez Google:</strong> Jeśli wybierzesz „Zaloguj się przez Google”, Google Ireland Limited, Gordon House, Barrow
              Street, Dublin 4, Irlandia, po Twoim potwierdzeniu przekazuje nam Twoje imię i nazwisko, adres e-mail, informację, czy jest on
              potwierdzony, oraz identyfikator Google. Nie otrzymujemy Twojego hasła do Google. Podstawą prawną jest Twoja zgoda (art. 6 ust. 1
              lit. a RODO) oraz art. 6 ust. 1 lit. b RODO w zakresie prowadzenia konta. Połączenie możesz w każdej chwili usunąć w swoim koncie
              Google i logować się zamiast tego adresem e-mail i hasłem. Google może przetwarzać dane także w USA (zob. punkt 14). Jeśli dodatkowo
              udostępnimy logowanie przez Apple, odpowiednio dotyczy to Apple Distribution International Ltd., Cork, Irlandia.
            </p>
            <p>
              Aby zapobiec wielokrotnemu korzystaniu z rabatów powitalnych przy użyciu różnych kont, porównujemy adresy e-mail, numery telefonów i
              adresy w ujednoliconej formie (art. 6 ust. 1 lit. f RODO).
            </p>
          </>
        ),
      },
      {
        title: '6. Rezerwacje i wykonanie sprzątania',
        body: (
          <>
            <p>
              Przy rezerwacjach przetwarzamy adres, kod pocztowy, piętro, wskazówki dotyczące dostępu, dane mieszkania (powierzchnia, stan,
              zwierzęta), wybraną usługę, dodatki, godziny, termin, uwagi, dane o cenie, płatności i statusie (np. anulowania, zwroty,
              przedłużenia, faktyczne godziny rozpoczęcia i zakończenia), wiadomości dotyczące rezerwacji między Tobą, osobą sprzątającą a nami
              oraz – przy regularnym sprzątaniu – dane Twojego planu sprzątania. Podstawą prawną jest art. 6 ust. 1 lit. b RODO.
            </p>
            <p>
              <strong>Sprawdzanie adresu:</strong> Twój adres porównujemy z urzędowym rejestrem adresów Berlina, którego kopię przechowujemy na
              naszych własnych serwerach. Dzięki temu wykrywamy literówki i błędne kody pocztowe; żadne dane nie są przy tym przekazywane osobom
              trzecim. Adresy nieznalezione w rejestrze oznaczamy do ręcznej weryfikacji (art. 6 ust. 1 lit. b i f RODO).
            </p>
            <p>
              <strong>Przekazywanie danych osobom sprzątającym:</strong> Przydzielona osoba sprzątająca otrzymuje tylko dane potrzebne do
              wykonania zlecenia – imię i nazwisko, adres, numer telefonu, wskazówki dotyczące dostępu, zakres usług i uwagi – ale bez cen i adresu
              e-mail (art. 6 ust. 1 lit. b RODO).
            </p>
          </>
        ),
      },
      {
        title: '7. Wybór osoby sprzątającej i zautomatyzowane decyzje',
        body: (
          <>
            <p>
              O tym, którym osobom sprzątającym zostanie zaproponowane zlecenie, decyduje algorytm na podstawie dostępności, odległości,
              oferowanych usług, opinii, niezawodności, preferencji klienta (np. dotychczasowa osoba sprzątająca) i sprawiedliwego obciążenia. Dla
              klientów nie wywołuje to skutków prawnych ani w podobny sposób istotnych; określa jedynie, kto wykona zlecenie.
            </p>
            <p>
              W przypadku osób sprzątających automatycznie obliczane są również poziom prowizji (na podstawie zleceń i opinii) oraz punkty
              niezawodności (np. za oddanie zlecenia w krótkim terminie lub niestawienie się); przy zbyt wielu punktach konto jest tymczasowo
              wstrzymywane. Zasady te są częścią współpracy (art. 22 ust. 2 lit. a RODO). Osoby sprzątające mogą w każdej chwili zażądać, aby
              decyzję sprawdziła osoba z naszego zespołu, przedstawić swoje stanowisko i zakwestionować decyzję.
            </p>
          </>
        ),
      },
      {
        title: '8. Płatności przez Mollie, napiwki i bony',
        body: (
          <>
            <p>
              Płatności online, zwroty i napiwki realizujemy za pośrednictwem operatora płatności Mollie B.V., Keizersgracht 126, 1015 CW
              Amsterdam, Niderlandy. Dane płatnicze wprowadzasz bezpośrednio na stronie płatności Mollie; w celu realizacji płatności przekazujemy
              Mollie kwotę, walutę i numer rezerwacji, a od Mollie otrzymujemy informacje o statusie płatności i identyfikator transakcji.
              Obowiązuje także polityka prywatności Mollie (https://www.mollie.com/privacy). Podstawą prawną
              jest art. 6 ust. 1 lit. b RODO, a w zakresie przechowywania dowodów płatności – art. 6 ust. 1 lit. c RODO.
            </p>
            <p>
              Przy zakupie bonu przetwarzamy dodatkowo imię i adres e-mail obdarowanej osoby, Twoją wiadomość oraz wybraną datę wysyłki. Bon zostaje
              powiązany z kontem klienta, które zrealizuje go jako pierwsze; zmiany salda rejestrujemy (art. 6 ust. 1 lit. b RODO).
            </p>
          </>
        ),
      },
      {
        title: '9. Faktury',
        body: (
          <p>
            Za każdą opłaconą rezerwację wystawiamy fakturę (PDF), wysyłamy ją e-mailem i udostępniamy na Twoim koncie. Możesz tam też
            pobrać roczne zaświadczenie zgodnie z § 35a EStG. Faktury przechowujemy przez ustawowe okresy (art. 6 ust. 1 lit. c RODO, zob. punkt 15).
          </p>
        ),
      },
      {
        title: '10. Opinie, reklamacje i informacje zwrotne',
        body: (
          <>
            <p>
              Po sprzątaniu możesz ocenić osobę sprzątającą. Twoja opinia (gwiazdki i komentarz) pojawia się z Twoim imieniem i pierwszą literą
              nazwiska w publicznym profilu osoby sprzątającej. Osoby sprzątające mogą zakwestionować opinię; wtedy sprawdzamy sprawę (art. 6 ust.
              1 lit. b i f RODO).
            </p>
            <p>
              Osoby sprzątające mogą również ocenić Ciebie po zleceniu i przekazać uwagi dotyczące zlecenia (np. brak dostępu). Te informacje nie
              są publiczne, nie są Ci wyświetlane i służą wyłącznie naszej kontroli jakości oraz ochronie osób sprzątających (art. 6 ust. 1 lit. f
              RODO).
            </p>
            <p>
              Jeśli złożysz reklamację, przetwarzamy Twoje dane i przesłane zdjęcia, aby sprawdzić i rozwiązać sprawę (art. 6 ust. 1 lit. b i f
              RODO).
            </p>
            <p>
              <strong>Trustpilot:</strong> Gdy zaczniemy pokazywać na stronie prawdziwe opinie klientów, po zakończonym sprzątaniu zaprosimy Cię
              dodatkowo do wystawienia opinii za pośrednictwem Trustpilot A/S (Pilestræde 58, 1112 Kopenhaga, Dania). W tym celu Trustpilot
              otrzymuje Twoje imię i nazwisko, adres e-mail oraz numer rezerwacji. To, czy wystawisz opinię, zależy wyłącznie od Ciebie. W stopce
              strony pokazujemy wtedy również naszą ocenę Trustpilot za pomocą widżetu Trustpilot – Twój adres IP jest przy tym przekazywany do
              Trustpilot. Podstawą prawną jest nasz prawnie uzasadniony interes w prawdziwych, niezależnych opiniach klientów (art. 6 ust. 1 lit. f
              RODO). W każdej chwili możesz sprzeciwić się zaproszeniu, np. pisząc do nas e-mail. Więcej informacji:
              https://legal.trustpilot.com/for-reviewers/end-user-privacy-terms
            </p>
          </>
        ),
      },
      {
        title: '11. E-maile',
        body: (
          <p>
            Wysyłamy Ci e-maile związane z rezerwacją i kontem – np. potwierdzenia, przypomnienia, informacje o zmianach, faktury, prośby o opinię
            i odpowiedzi na zapytania (art. 6 ust. 1 lit. b i f RODO). Nie wysyłamy newslettera. Do wysyłki korzystamy z serwerów pocztowych IONOS
            SE, Elgendorfer Str. 57, 56410 Montabaur, Niemcy, jako podmiotu przetwarzającego.
          </p>
        ),
      },
      {
        title: '12. Zapytania kontaktowe i biznesowe',
        body: (
          <p>
            Jeśli kontaktujesz się z nami przez formularz kontaktowy, e-mailem lub telefonicznie albo prosisz o ofertę na sprzątanie biur i lokali,
            przetwarzamy Twoje dane (np. imię i nazwisko, e-mail, telefon, dane firmy i obiektu, wiadomość), aby odpowiedzieć na zapytanie i
            ewentualnie przygotować ofertę (art. 6 ust. 1 lit. b i f RODO).
          </p>
        ),
      },
      {
        title: '13. Osoby sprzątające: zgłoszenie i współpraca',
        body: (
          <>
            <p>
              <strong>Zgłoszenie:</strong> Jeśli zgłaszasz się przez nasz formularz jako osoba sprzątająca, przetwarzamy Twoje dane kontaktowe (imię
              i nazwisko, adres e-mail, numer telefonu, kod pocztowy), odpowiedzi w formularzu (np. języki, pozwolenie na pracę, preferowana
              liczba godzin tygodniowo, doświadczenie, pojazd, skąd o nas wiesz, Twoja wiadomość) oraz – jeśli je prześlesz – CV. Dane
              wykorzystujemy wyłącznie do rozpatrzenia zgłoszenia, kontaktu z Tobą i ewentualnego założenia konta do współpracy (art. 6 ust. 1 lit.
              b RODO). Jeśli do współpracy nie dojdzie, automatycznie usuwamy zgłoszenie wraz z CV po 6 miesiącach od jego otrzymania; wcześniejszego
              usunięcia możesz zażądać w każdej chwili pod adresem <Mail />.
            </p>
            <p>
              <strong>Współpraca:</strong> W przypadku osób sprzątających przetwarzamy dane kontaktowe, dane profilu (zdjęcie, imię, opis, usługi,
              obszary działania, godziny pracy, nieobecności), dokumenty potwierdzające tożsamość, prawo do pracy i ewentualnie rejestrację
              działalności wraz z datami ważności, zlecenia, czas pracy, opinie, punkty niezawodności, zarobki, napiwki i wypłaty. Dane rachunku
              bankowego (IBAN) do wypłat przelewem przechowujemy w formie zaszyfrowanej (AES-256). Zarobki z danego miesiąca są
              wypłacane 5. dnia następnego miesiąca. Podstawami prawnymi są art. 6 ust. 1 lit. b RODO, art. 6 ust. 1 lit. c RODO w zakresie
              obowiązków podatkowych oraz art. 6 ust. 1 lit. f RODO w zakresie kontroli jakości i bezpieczeństwa.
            </p>
            <p>
              W publicznym profilu pokazujemy zdjęcie, imię, opis, usługi, obszary działania, opinie i wskaźniki niezawodności. Widoczność profilu
              możesz ograniczyć. Dokumenty są dostępne wyłącznie dla naszego zespołu.
            </p>
          </>
        ),
      },
      {
        title: '14. Odbiorcy, podmioty przetwarzające i przekazywanie do państw trzecich',
        body: (
          <>
            <p>Korzystamy z następujących usługodawców jako podmiotów przetwarzających (art. 28 RODO):</p>
            <ul>
              <li>
                Amazon Web Services EMEA SARL, 38 Avenue John F. Kennedy, L-1855 Luksemburg – hosting strony, aplikacji i bazy danych w centrum
                danych w Sztokholmie w Szwecji (region eu-north-1).
              </li>
              <li>
                Cloudflare, Inc., 101 Townsend St., San Francisco, CA 94107, USA – przechowywanie plików (Cloudflare R2), np. faktur, zdjęć
                profilowych, dokumentów, CV i zdjęć do reklamacji; pliki nie są publicznie dostępne.
              </li>
              <li>IONOS SE, Elgendorfer Str. 57, 56410 Montabaur, Niemcy – wysyłanie i odbieranie e-maili.</li>
            </ul>
            <p>
              W celu realizacji płatności przekazujemy dane do Mollie (punkt 8). Samodzielnymi administratorami są Google lub Apple przy logowaniu
              (punkt 5). Osoby sprzątające otrzymują dane
              wymienione w punkcie 6. Jeśli wymagają tego przepisy, przekazujemy dane organom, np. organom podatkowym, oraz doradcom podatkowym
              zobowiązanym do zachowania tajemnicy.
            </p>
            <p>
              Amazon Web Services, Cloudflare i Google mają spółki dominujące lub siedzibę w USA; nie można więc wykluczyć dostępu z USA lub
              przetwarzania tam danych. Firmy te są certyfikowane w ramach EU-US Data Privacy Framework, dla którego Komisja Europejska wydała
              decyzję stwierdzającą odpowiedni stopień ochrony (art. 45 RODO); dodatkowo obowiązują standardowe klauzule umowne Komisji Europejskiej
              (art. 46 ust. 2 lit. c RODO).
            </p>
          </>
        ),
      },
      {
        title: '15. Okres przechowywania',
        body: (
          <>
            <p>Przechowujemy dane osobowe tylko tak długo, jak jest to konieczne dla danego celu:</p>
            <ul>
              <li>Konto klienta: do usunięcia konta przez Ciebie (możliwe w każdej chwili na koncie klienta, jeśli nie ma otwartych rezerwacji).</li>
              <li>
                Rezerwacje, faktury, dowody płatności i wypłat: przez ustawowe okresy przechowywania (§ 147 AO, § 14b UStG) do 10 lat. Po usunięciu
                konta wszystkie pozostałe dane osobowe w tych dokumentach są anonimizowane.
              </li>
              <li>Dane bankowe osób sprzątających: do zakończenia wszystkich wypłat, następnie są usuwane.</li>
              <li>Zgłoszenia bez współpracy: 6 miesięcy od otrzymania.</li>
              <li>
                Zapytania, wiadomości i reklamacje: do czasu ich załatwienia, a dłużej tylko wtedy, gdy istnieją obowiązki przechowywania lub dane są
                potrzebne do obrony przed roszczeniami.
              </li>
              <li>Logi serwera: krótkoterminowo, są automatycznie rotowane i nadpisywane.</li>
            </ul>
          </>
        ),
      },
      {
        title: '16. Obowiązek podania danych i bezpieczeństwo danych',
        body: (
          <p>
            Dane oznaczone jako obowiązkowe przy koncie i rezerwacji są nam potrzebne do wykonania umowy; bez nich rezerwacja nie jest możliwa.
            Wszystkie połączenia są szyfrowane TLS (HTTPS), hasła są przechowywane wyłącznie jako skróty, dane bankowe są szyfrowane, a dostęp do
            danych mają tylko osoby, które potrzebują go do wykonywania swoich zadań.
          </p>
        ),
      },
      {
        title: '17. Twoje prawa',
        body: (
          <>
            <p>Zgodnie z RODO przysługuje Ci prawo do:</p>
            <ul>
              <li>dostępu do danych (art. 15 RODO)</li>
              <li>sprostowania (art. 16 RODO)</li>
              <li>usunięcia (art. 17 RODO)</li>
              <li>ograniczenia przetwarzania (art. 18 RODO)</li>
              <li>przenoszenia danych (art. 20 RODO)</li>
              <li>wycofania zgody ze skutkiem na przyszłość (art. 7 ust. 3 RODO)</li>
            </ul>
            <p>
              <strong>Prawo sprzeciwu (art. 21 RODO):</strong> Jeśli przetwarzamy dane na podstawie prawnie uzasadnionych interesów (art. 6 ust. 1
              lit. f RODO), możesz w każdej chwili wnieść sprzeciw z przyczyn związanych z Twoją szczególną sytuacją.
            </p>
            <p>
              Swoje dane możesz samodzielnie wyeksportować na koncie klienta i tam też usunąć konto. W pozostałych sprawach wystarczy wiadomość na
              adres <Mail />.
            </p>
            <p>
              Masz również prawo wnieść skargę do organu nadzorczego ds. ochrony danych (art. 77 RODO). Właściwym organem jest Berliński Pełnomocnik
              ds. Ochrony Danych i Wolności Informacji (Berliner Beauftragte für Datenschutz und Informationsfreiheit), Alt-Moabit 59–61, 10555
              Berlin, Niemcy.
            </p>
          </>
        ),
      },
      {
        title: '18. Zmiany niniejszej polityki',
        body: (
          <p>
            Aktualizujemy niniejszą politykę prywatności, gdy zmieniają się nasze usługi lub sytuacja prawna. Obowiązuje wersja opublikowana na tej
            stronie. Informacje o warunkach umowy znajdziesz w{' '}
            <Link href="/agb" className={linkClass}>
              regulaminie (AGB)
            </Link>
            .
          </p>
        ),
      },
    ],
  }),
};

export function generateMetadata(): Metadata {
  return { title: CONTENT[getLocale()]().title };
}

export default function DatenschutzPage() {
  const content = CONTENT[getLocale()]();
  return <LegalPage title={content.title} intro={content.intro} sections={content.sections} />;
}
