import type { Metadata } from 'next';
import Link from 'next/link';

import type { Locale } from '@/lib/i18n/config';
import { getLocale } from '@/lib/i18n/server';
import { COMPANY, CONTACT } from '../_shared/catalogue';
import { LegalPage, type LegalSection } from '../_shared/legal';

// AGB for customers. Content mirrors how the platform actually works
// (server/src/config/pricing.js: OPERATIONS, POLICIES, GIFT_CARDS, TIPS,
// CLEANER_CODES; extra-time / late-start / complaint services). When a rule
// changes there, update the wording here (de/en/pl) and bump the date.

type Content = { metaTitle: string; title: string; intro: React.ReactNode; sections: LegalSection[] };

const linkClass = 'font-semibold text-pine underline underline-offset-2';

const CONTENT: Record<Locale, () => Content> = {
  de: () => ({
    metaTitle: 'Allgemeine Geschäftsbedingungen',
    title: 'Allgemeine Geschäftsbedingungen (AGB)',
    intro: (
      <p className="m-0">
        Diese AGB regeln die Buchung von Reinigungsleistungen und den Kauf von Gutscheinen über fiduxa-cleaning.com. Bitte lies sie vor deiner
        Buchung aufmerksam durch.
      </p>
    ),
    sections: [
      {
        title: '§ 1 Geltungsbereich',
        body: (
          <>
            <p>
              (1) Diese AGB gelten für alle Verträge über Reinigungsleistungen und über den Kauf von Gutscheinen, die über die Website
              fiduxa-cleaning.com geschlossen werden, zwischen {COMPANY.name}, Inhaber {COMPANY.owner}, {COMPANY.street}, {COMPANY.postcode}{' '}
              {COMPANY.city} (nachfolgend „Fiduxa“ oder „wir“) und ihren Kundinnen und Kunden (nachfolgend „Kunde“).
            </p>
            <p>
              (2) Verbraucher ist jede natürliche Person, die ein Rechtsgeschäft zu Zwecken abschließt, die überwiegend weder ihrer gewerblichen
              noch ihrer selbstständigen beruflichen Tätigkeit zugerechnet werden können (§ 13 BGB). Unternehmer ist eine natürliche oder
              juristische Person oder eine rechtsfähige Personengesellschaft, die bei Abschluss des Vertrags in Ausübung ihrer gewerblichen oder
              selbstständigen beruflichen Tätigkeit handelt (§ 14 BGB). Regelungen, die nur für Verbraucher oder nur für Unternehmer gelten, sind
              als solche gekennzeichnet.
            </p>
            <p>
              (3) Abweichende oder ergänzende Bedingungen des Kunden werden nicht Vertragsbestandteil, es sei denn, Fiduxa stimmt ihrer Geltung
              ausdrücklich zu. Individuelle Vereinbarungen – insbesondere ein angenommenes Angebot für Büro- und Gewerbereinigung – haben Vorrang
              vor diesen AGB.
            </p>
            <p>(4) Vertragssprache ist Deutsch. Übersetzungen dieser AGB dienen nur der Information.</p>
          </>
        ),
      },
      {
        title: '§ 2 Vertragspartner und Reinigungskräfte',
        body: (
          <>
            <p>
              (1) Vertragspartner des Kunden ist ausschließlich Fiduxa. Fiduxa erbringt die gebuchten Reinigungsleistungen durch ausgewählte
              Reinigungskräfte, deren Identität und Arbeitsberechtigung Fiduxa vor der ersten Zusammenarbeit prüft und die Fiduxa zur Erfüllung
              ihrer Verpflichtungen einsetzt. Zwischen dem Kunden und der Reinigungskraft kommt kein eigener Vertrag zustande.
            </p>
            <p>
              (2) Fiduxa wählt die Reinigungskraft für jeden Termin aus – insbesondere nach Verfügbarkeit, Entfernung, angebotenen Leistungen,
              Bewertungen und Zuverlässigkeit. Wünsche des Kunden (z. B. die Reinigungskraft eines Putzplans, eine frühere Reinigungskraft oder
              die Reinigungskraft, deren Rabattcode verwendet wurde) berücksichtigt Fiduxa nach Möglichkeit; ein Anspruch auf eine bestimmte
              Reinigungskraft besteht nicht. Fällt die eingeplante Reinigungskraft aus, darf Fiduxa eine gleichwertige Ersatzkraft einsetzen und
              informiert den Kunden darüber.
            </p>
          </>
        ),
      },
      {
        title: '§ 3 Leistungen',
        body: (
          <>
            <p>
              (1) Fiduxa bietet in Berlin (Servicegebiet nach Postleitzahl) Wohnungsreinigung (einmalig oder regelmäßig), Grundreinigung und
              Umzugsreinigung, jeweils mit wählbaren Zusatzleistungen (Extras), sowie Büro- und Gewerbereinigung nach individuellem Angebot an.
            </p>
            <p>
              (2) Der Leistungsumfang ergibt sich aus der Leistungsbeschreibung auf der Website (Seite „Leistungen“) und den bei der Buchung
              gewählten Angaben (Leistung, Angaben zur Wohnung, Extras, gebuchte Stunden), bei Gewerbekunden aus dem angenommenen Angebot. Fiduxa
              schuldet die sorgfältige Ausführung der beschriebenen Reinigungsarbeiten innerhalb der gebuchten Zeit. Bucht der Kunde weniger
              Stunden als empfohlen, werden möglicherweise nicht alle Arbeiten erledigt; Prioritäten kann der Kunde in den Hinweisen zur Buchung
              angeben.
            </p>
            <p>(3) Bei allen Leistungen ausgeschlossen sind:</p>
            <ul>
              <li>Schimmel-, Schädlings- und Gefahrstoffbeseitigung,</li>
              <li>Außenfenster in Höhe und andere unsichere Bereiche, Leiter- und Dacharbeiten,</li>
              <li>das Heben und Verrücken schwerer oder großer Möbel,</li>
              <li>spezielle Fleckentfernung und Reparaturen.</li>
            </ul>
            <p>
              Bei der Umzugsreinigung sind außerdem Renovierungs- und Malerarbeiten, die Entsorgung von Möbeln und Sperrmüll sowie die
              Beseitigung von Schäden ausgeschlossen; Innenfenster werden nach Absprache gereinigt. Für einzelne Extras gelten die bei der
              Buchung genannten Voraussetzungen (z. B. Kühlschrank geleert und Gefrierfach abgetaut, Schränke leer oder freigeräumt, Backofen
              ohne Gefahrstoffe). Bei der Büro- und Gewerbereinigung sind Fenster-, Teppich- und Sonderreinigungen nur nach gesondertem Angebot
              umfasst.
            </p>
            <p>
              (4) Die Reinigungskraft darf Arbeiten ablehnen, die nicht zum gebuchten Umfang gehören oder die sie nicht gefahrlos ausführen kann.
            </p>
          </>
        ),
      },
      {
        title: '§ 4 Buchung und Vertragsschluss',
        body: (
          <>
            <p>
              (1) Haushaltsreinigungen werden online über ein Kundenkonto gebucht. Der Kunde wählt Leistung, Angaben zur Wohnung, Extras, die
              Anzahl der Stunden und einen freien Termin. Vor dem Absenden werden alle Angaben einschließlich des Gesamtpreises
              zusammengefasst; Eingabefehler können bis dahin über die Schritte des Buchungsablaufs korrigiert werden.
            </p>
            <p>
              (2) Mit dem Klick auf „Jetzt buchen &amp; bezahlen“ gibt der Kunde ein verbindliches Angebot ab. Der Termin wird dann für eine
              begrenzte Zeit (derzeit 35 Minuten) für die Zahlung reserviert. Wird die Zahlung in dieser Zeit nicht abgeschlossen, verfällt die
              Reservierung und es kommt kein Vertrag zustande.
            </p>
            <p>
              (3) Der Vertrag kommt zustande, wenn Fiduxa die Buchung bestätigt. Die Bestätigung erfolgt automatisch nach erfolgreicher Zahlung
              per E-Mail und im Kundenkonto. Ist die Online-Zahlung ausnahmsweise nicht verfügbar, bestätigt Fiduxa die Buchung direkt und
              stellt eine Rechnung.
            </p>
            <p>
              (4) Findet Fiduxa für einen bestätigten Termin ausnahmsweise keine passende Reinigungskraft, informiert Fiduxa den Kunden. Der
              Kunde kann dann einen anderen Termin wählen oder die Buchung kostenlos mit voller Erstattung stornieren.
            </p>
            <p>
              (5) Fiduxa speichert den Vertragstext. Die Buchungsdaten sind in der Buchungsbestätigung und im Kundenkonto abrufbar, diese AGB
              jederzeit auf dieser Seite.
            </p>
            <p>
              (6) Büro- und Gewerbereinigungen werden über eine unverbindliche Angebotsanfrage vereinbart. Der Vertrag kommt mit der Annahme des
              von Fiduxa erstellten Angebots durch den Kunden zustande.
            </p>
          </>
        ),
      },
      {
        title: '§ 5 Regelmäßige Reinigung (Putzplan)',
        body: (
          <>
            <p>
              (1) Die Wohnungsreinigung kann wöchentlich, alle 2 Wochen oder alle 4 Wochen gebucht werden. Die einzelnen Termine eines Putzplans
              legt Fiduxa fortlaufend im Voraus an (derzeit 14 Tage vorher). Jeder Termin wird gesondert bezahlt; der Vertrag über einen Termin
              kommt mit dessen Bestätigung nach Zahlung zustande. Wird ein Termin nicht rechtzeitig bezahlt, verfällt er.
            </p>
            <p>
              (2) Der Kunde kann einen Putzplan jederzeit kostenlos im Kundenkonto pausieren, einzelne Termine auslassen oder den Plan beenden.
              Für bereits bestätigte Termine gilt § 8. Ob für einen Rhythmus ein Rabatt gilt, ist auf der Preisseite und bei der Buchung
              angegeben.
            </p>
          </>
        ),
      },
      {
        title: '§ 6 Preise, Rabatte und Zahlung',
        body: (
          <>
            <p>
              (1) Es gilt der bei der Buchung angezeigte Festpreis (gebuchte Stunden × Stundensatz, abzüglich etwaiger Rabatte), bei
              Gewerbekunden der im angenommenen Angebot genannte Preis. Alle angegebenen Preise sind Endpreise einschließlich der gesetzlichen
              Umsatzsteuer. Anfahrts- oder sonstige Zusatzkosten fallen nicht an.
            </p>
            <p>
              (2) Der Preis ist bei der Buchung fällig und wird online über den Zahlungsdienstleister Mollie B.V., Keizersgracht 126, 1015 CW
              Amsterdam, Niederlande, bezahlt. Stellt Fiduxa ausnahmsweise eine Rechnung (§ 4 Abs. 3), ist diese ohne Abzug innerhalb der darin genannten
              Frist zu zahlen.
            </p>
            <p>
              (3) Rabattcodes (z. B. Aktions- oder Willkommensrabatte) gelten zu den beim Einlösen angezeigten Bedingungen. Reinigungskräfte
              können ihren eigenen Kunden persönliche Rabattcodes geben: Wer einen solchen Code verwendet, wird nach Möglichkeit von dieser
              Reinigungskraft betreut; jeder Kunde kann einen Code einmal nutzen, der Code ist zeitlich begrenzt gültig. Rabatte werden nicht bar
              ausgezahlt.
            </p>
            <p>
              (4) Nach einer abgeschlossenen Reinigung kann der Kunde der Reinigungskraft freiwillig ein Trinkgeld online über Mollie geben (derzeit
              innerhalb von 60 Tagen). Das Trinkgeld geht zu 100 % an die Reinigungskraft; Fiduxa behält davon nichts ein.
            </p>
            <p>(5) Rechnungen erhält der Kunde elektronisch (PDF) per E-Mail und im Kundenkonto.</p>
          </>
        ),
      },
      {
        title: '§ 7 Termin, Zugang und Mitwirkung',
        body: (
          <>
            <p>
              (1) Der Kunde stellt sicher, dass die Reinigungskraft die Räume zum gebuchten Termin betreten kann, und gibt in den
              Zugangshinweisen an, wie das geschieht (z. B. Kunde ist anwesend, Schlüssel ist hinterlegt oder eine andere Person öffnet).
              Übergebene Schlüssel werden sorgfältig verwahrt und wie vereinbart zurückgegeben.
            </p>
            <p>
              (2) Der Kunde stellt Wasser, Strom und ausreichende Beleuchtung zur Verfügung. Welche Reinigungsmittel und Geräte benötigt werden
              und wer sie mitbringt, wird abgestimmt; Wünsche gibt der Kunde in den Hinweisen zur Buchung an.
            </p>
            <p>
              (3) Der Kunde gibt bei der Buchung an, ob Haustiere im Haushalt leben, und sorgt dafür, dass von ihnen keine Gefahr ausgeht. Er
              verwahrt Bargeld, Schmuck und andere Wertgegenstände sicher und weist auf empfindliche Oberflächen, Materialien und besondere
              Pflegehinweise hin.
            </p>
            <p>
              (4) Erhält die Reinigungskraft zum gebuchten Termin aus Gründen, die der Kunde zu vertreten hat, keinen Zugang (z. B. niemand
              öffnet, der Schlüssel ist nicht hinterlegt), prüft Fiduxa die Meldung der Reinigungskraft. Bestätigt sich der fehlende Zugang,
              gilt die Buchung als kurzfristig storniert: Es fällt die Gebühr nach § 8 Abs. 3 an, der übrige bereits gezahlte Betrag wird
              erstattet.
            </p>
            <p>
              (5) Beginnt die Reinigung aus Gründen, die Fiduxa zu vertreten hat, mehr als 15 Minuten später als vereinbart, wird die versäumte
              Zeit ohne Aufpreis am Ende angehängt, soweit der Zeitplan der Reinigungskraft das zulässt. Ist das nicht vollständig möglich,
              bleiben die gesetzlichen Rechte des Kunden (insbesondere die Minderung) unberührt; der Kunde kann sie über die Beschwerdefunktion
              im Kundenkonto geltend machen.
            </p>
          </>
        ),
      },
      {
        title: '§ 8 Stornierung und Erstattung',
        body: (
          <>
            <p>(1) Buchungen, deren Zahlung noch aussteht, kann der Kunde jederzeit kostenlos im Kundenkonto stornieren.</p>
            <p>
              (2) Bestätigte Buchungen kann der Kunde bis 24 Stunden vor dem vereinbarten Beginn kostenlos online im Kundenkonto stornieren;
              bereits gezahlte Beträge werden vollständig erstattet.
            </p>
            <p>
              (3) Bei einer späteren Stornierung, also innerhalb von 24 Stunden vor dem vereinbarten Beginn, sowie im Fall des § 7 Abs. 4 fällt
              eine Stornogebühr von 20 % des Preises an; der übrige bereits gezahlte Betrag wird erstattet. Der Großteil der Gebühr (derzeit 80 %)
              geht an die eingeplante Reinigungskraft als Ausgleich für die freigehaltene Zeit. Dem Kunden bleibt der Nachweis gestattet, dass
              Fiduxa kein oder ein wesentlich geringerer Schaden entstanden ist. Weitere Gebühren fallen nicht an.
            </p>
            <p>
              (4) Storniert Fiduxa einen Termin oder kann Fiduxa keine Reinigungskraft stellen, ist die Stornierung für den Kunden kostenlos und
              er erhält den vollen Betrag zurück.
            </p>
            <p>
              (5) Erstattungen – nach einer Stornierung, einem Widerruf oder einer Beschwerde – erhält der Kunde innerhalb von 7 Werktagen auf
              das bei der Zahlung verwendete Zahlungsmittel zurück. Mit einem Gutschein bezahlte Beträge werden dem Gutschein wieder gutgeschrieben.
            </p>
            <p>(6) Das gesetzliche Widerrufsrecht von Verbrauchern (§ 14) bleibt unberührt.</p>
          </>
        ),
      },
      {
        title: '§ 9 Verlängerung eines Termins',
        body: (
          <p>
            Ein Termin kann vor oder während der Reinigung nur verlängert werden, wenn Kunde und Reinigungskraft beide zustimmen. Die Anfrage kann
            von beiden Seiten kommen; die andere Seite darf sie ohne Angabe von Gründen ablehnen (z. B. weil die Reinigungskraft einen
            Folgetermin hat). Die zusätzliche Zeit wird zum geltenden Stundensatz berechnet und vorab online bezahlt; erst nach der Zahlung
            verlängert sich der Termin.
          </p>
        ),
      },
      {
        title: '§ 10 Mängel und Beschwerden',
        body: (
          <>
            <p>
              (1) Es gelten die gesetzlichen Rechte. Ist der Kunde mit einer Reinigung nicht zufrieden, kann er über das Kundenkonto bei der
              betreffenden Buchung eine Beschwerde einreichen (z. B. zu Qualität, Schäden, Verspätung oder Verhalten), auf Wunsch mit Fotos.
              Damit Fiduxa den Sachverhalt prüfen und gegebenenfalls nachbessern kann, sollte die Beschwerde möglichst zeitnah nach dem Termin
              eingehen; Schäden sollten möglichst sofort gemeldet werden.
            </p>
            <p>
              (2) Fiduxa prüft jede Beschwerde und informiert über das Ergebnis per E-Mail und im Kundenkonto. Je nach Fall bietet Fiduxa eine
              kostenlose Nachreinigung, eine teilweise oder vollständige Erstattung oder einen Gutschein an. Die gesetzlichen Rechte des Kunden
              bleiben unberührt.
            </p>
          </>
        ),
      },
      {
        title: '§ 11 Haftung',
        body: (
          <>
            <p>
              (1) Fiduxa haftet unbeschränkt bei Vorsatz und grober Fahrlässigkeit, bei Verletzung des Lebens, des Körpers oder der Gesundheit,
              nach dem Produkthaftungsgesetz, bei arglistigem Verschweigen eines Mangels sowie im Umfang einer übernommenen Garantie.
            </p>
            <p>
              (2) Bei leichter Fahrlässigkeit haftet Fiduxa nur bei Verletzung einer wesentlichen Vertragspflicht, deren Erfüllung die
              ordnungsgemäße Durchführung des Vertrags überhaupt erst ermöglicht und auf deren Einhaltung der Kunde regelmäßig vertrauen darf
              (Kardinalpflicht). In diesem Fall ist die Haftung auf den vorhersehbaren, vertragstypischen Schaden begrenzt.
            </p>
            <p>(3) Im Übrigen ist die Haftung von Fiduxa ausgeschlossen.</p>
            <p>
              (4) Die vorstehenden Regelungen gelten auch zugunsten der gesetzlichen Vertreter und Erfüllungsgehilfen von Fiduxa, insbesondere
              der eingesetzten Reinigungskräfte.
            </p>
          </>
        ),
      },
      {
        title: '§ 12 Gutscheine',
        body: (
          <>
            <p>
              (1) Gutscheine können mit einem Kundenkonto gekauft und online über Mollie bezahlt werden. Sie werden sofort nach der Zahlung oder
              am gewählten Tag per E-Mail an die angegebene Person versandt und sind außerdem im Kundenkonto abrufbar.
            </p>
            <p>
              (2) Gutscheine können bei Buchungen auf fiduxa-cleaning.com eingelöst werden (derzeit bis zu 3 Gutscheine pro Buchung). Ein
              Gutschein ist eine Zahlungsart und kann mit Rabattcodes kombiniert werden.
            </p>
            <p>
              (3) Gutscheine sind 3 Jahre gültig, gerechnet ab dem Ende des Jahres, in dem sie gekauft wurden (bis 31. Dezember). Das genaue
              Datum steht auf dem Gutschein.
            </p>
            <p>
              (4) Ein Gutschein wird mit dem Kundenkonto verknüpft, mit dem er zum ersten Mal eingelöst wird; ein Restguthaben kann nur mit diesem
              Konto genutzt werden. Eine Barauszahlung des Guthabens ist ausgeschlossen, soweit gesetzlich nichts anderes vorgeschrieben ist.
            </p>
            <p>
              (5) Der Kunde hält den Gutscheincode geheim. Für Schäden aus der missbräuchlichen Verwendung eines Codes durch Dritte haftet Fiduxa
              nur nach § 11.
            </p>
            <p>(6) Verbrauchern steht auch beim Kauf eines Gutscheins das gesetzliche Widerrufsrecht zu (§ 14).</p>
          </>
        ),
      },
      {
        title: '§ 13 Bewertungen und Kundenkonto',
        body: (
          <>
            <p>
              (1) Nach einer abgeschlossenen Reinigung kann der Kunde die Reinigungskraft innerhalb von 60 Tagen bewerten. Bewertungen können
              nur von Kunden abgegeben werden, die die bewertete Reinigung über Fiduxa gebucht haben und deren Termin stattgefunden hat. Sie
              werden mit Vorname und abgekürztem Nachnamen im öffentlichen Profil der Reinigungskraft angezeigt.
            </p>
            <p>
              (2) Bewertungen müssen wahrheitsgemäß sein und dürfen keine beleidigenden, rechtswidrigen oder personenbezogenen Inhalte Dritter
              enthalten. Fiduxa darf solche Bewertungen ausblenden. Reinigungskräfte können einer Bewertung widersprechen; Fiduxa entscheidet
              dann über die Anzeige.
            </p>
            <p>
              (3) Reinigungskräfte können ihre Kunden ihrerseits bewerten. Diese Bewertungen sind nicht öffentlich und dienen ausschließlich der
              internen Qualitätssicherung.
            </p>
            <p>
              (4) Der Kunde macht bei der Registrierung und Buchung wahrheitsgemäße Angaben und hält seine Zugangsdaten geheim. Er kann sein
              Konto jederzeit im Kundenkonto löschen, sofern keine offenen Buchungen bestehen. Fiduxa kann ein Konto bei schwerwiegenden
              Verstößen gegen diese AGB, insbesondere bei respektlosem oder gefährdendem Verhalten gegenüber Reinigungskräften, sperren.
            </p>
          </>
        ),
      },
      {
        title: '§ 14 Widerrufsrecht für Verbraucher',
        body: (
          <p>
            Verbrauchern steht ein gesetzliches Widerrufsrecht zu. Einzelheiten, auch zum vorzeitigen Erlöschen des Widerrufsrechts bei
            vollständig erbrachten Reinigungen, ergeben sich aus der{' '}
            <Link href="/widerruf" className={linkClass}>
              Widerrufsbelehrung
            </Link>
            .
          </p>
        ),
      },
      {
        title: '§ 15 Streitbeilegung',
        body: (
          <p>
            Fiduxa ist nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.
            Bei Fragen oder Beschwerden erreichst du uns unter <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>.
          </p>
        ),
      },
      {
        title: '§ 16 Schlussbestimmungen',
        body: (
          <>
            <p>
              (1) Es gilt das Recht der Bundesrepublik Deutschland unter Ausschluss des UN-Kaufrechts. Gegenüber Verbrauchern gilt diese
              Rechtswahl nur, soweit dadurch nicht der Schutz durch zwingende Bestimmungen des Rechts des Staates entzogen wird, in dem der
              Verbraucher seinen gewöhnlichen Aufenthalt hat.
            </p>
            <p>
              (2) Ist der Kunde Kaufmann, eine juristische Person des öffentlichen Rechts oder ein öffentlich-rechtliches Sondervermögen, ist
              Gerichtsstand für alle Streitigkeiten aus dem Vertrag Berlin.
            </p>
            <p>
              (3) Sollten einzelne Bestimmungen dieser AGB unwirksam sein oder werden, bleibt die Wirksamkeit der übrigen Bestimmungen unberührt.
              An die Stelle der unwirksamen Bestimmung treten die gesetzlichen Vorschriften.
            </p>
          </>
        ),
      },
    ],
  }),
  en: () => ({
    metaTitle: 'Terms and conditions',
    title: 'General terms and conditions',
    intro: (
      <p className="m-0">
        These terms govern the booking of cleaning services and the purchase of gift cards via fiduxa-cleaning.com. Please read them carefully
        before booking.
      </p>
    ),
    sections: [
      {
        title: '§ 1 Scope',
        body: (
          <>
            <p>
              (1) These terms apply to all contracts for cleaning services and for the purchase of gift cards concluded via the website
              fiduxa-cleaning.com between {COMPANY.name}, owner {COMPANY.owner}, {COMPANY.street}, {COMPANY.postcode} {COMPANY.city}, Germany
              (“Fiduxa” or “we”) and its customers (“customer”).
            </p>
            <p>
              (2) A consumer is any natural person who enters into a legal transaction for purposes that are predominantly outside their trade,
              business or profession (Section 13 BGB). A business is a natural or legal person or a partnership with legal capacity that, when
              concluding the contract, acts in the exercise of its trade, business or profession (Section 14 BGB). Provisions that apply only to
              consumers or only to businesses are marked as such.
            </p>
            <p>
              (3) Deviating or supplementary terms of the customer do not become part of the contract unless Fiduxa expressly agrees to them.
              Individual agreements – in particular an accepted quotation for office and commercial cleaning – take precedence over these terms.
            </p>
            <p>(4) The contract language is German. Translations of these terms are for information only.</p>
          </>
        ),
      },
      {
        title: '§ 2 Contracting party and cleaners',
        body: (
          <>
            <p>
              (1) The customer’s sole contracting party is Fiduxa. Fiduxa provides the booked cleaning services through selected cleaners whose
              identity and right to work Fiduxa checks before working with them for the first time and whom Fiduxa uses to fulfil its
              obligations. No separate contract is concluded between the customer and the cleaner.
            </p>
            <p>
              (2) Fiduxa selects the cleaner for each appointment – in particular according to availability, distance, services offered,
              ratings and reliability. Fiduxa takes the customer’s wishes into account where possible (e.g. the cleaner of a cleaning plan, a
              previous cleaner or the cleaner whose discount code was used); there is no entitlement to a particular cleaner. If the scheduled
              cleaner is unavailable, Fiduxa may send an equivalent replacement and will inform the customer.
            </p>
          </>
        ),
      },
      {
        title: '§ 3 Services',
        body: (
          <>
            <p>
              (1) In Berlin (service area by postcode), Fiduxa offers home cleaning (one-time or regular), deep cleaning and end-of-tenancy
              cleaning, each with optional extras, as well as office and commercial cleaning based on an individual quotation.
            </p>
            <p>
              (2) The scope of services results from the service description on the website (“Services” page) and the details chosen when
              booking (service, details of the home, extras, hours booked), and for business customers from the accepted quotation. Fiduxa owes
              the careful performance of the described cleaning work within the booked time. If the customer books fewer hours than recommended,
              not all tasks may be completed; the customer can set priorities in the booking notes.
            </p>
            <p>(3) The following are excluded from all services:</p>
            <ul>
              <li>mould, pest and hazardous substance removal,</li>
              <li>exterior windows at height and other unsafe areas, work on ladders or roofs,</li>
              <li>lifting and moving heavy or large furniture,</li>
              <li>special stain removal and repairs.</li>
            </ul>
            <p>
              End-of-tenancy cleaning additionally excludes renovation and painting work, disposal of furniture and bulky waste and the repair of
              damage; interior windows are cleaned by arrangement. Individual extras are subject to the conditions stated when booking (e.g.
              fridge emptied and freezer defrosted, cupboards empty or cleared, oven without hazardous substances). For office and commercial
              cleaning, window, carpet and special cleaning are only included under a separate quotation.
            </p>
            <p>(4) The cleaner may refuse work that is not part of the booked scope or that cannot be carried out safely.</p>
          </>
        ),
      },
      {
        title: '§ 4 Booking and conclusion of contract',
        body: (
          <>
            <p>
              (1) Household cleaning is booked online via a customer account. The customer chooses the service, details of the home, extras, the
              number of hours and a free slot. Before submitting, all details including the total price are summarised; input errors can be
              corrected up to that point using the steps of the booking process.
            </p>
            <p>
              (2) By clicking “Book & pay now”, the customer makes a binding offer. The slot is then reserved for a limited time (currently 35
              minutes) so that payment can be completed. If payment is not completed within this time, the reservation lapses and no contract is
              concluded.
            </p>
            <p>
              (3) The contract is concluded when Fiduxa confirms the booking. Confirmation is sent automatically by email and shown in the
              customer account once payment has been completed. If online payment is exceptionally unavailable, Fiduxa confirms the booking
              straight away and issues an invoice.
            </p>
            <p>
              (4) If, exceptionally, Fiduxa cannot find a suitable cleaner for a confirmed appointment, Fiduxa will inform the customer. The
              customer can then choose another appointment or cancel the booking free of charge with a full refund.
            </p>
            <p>
              (5) Fiduxa stores the contract text. The booking details are available in the booking confirmation and in the customer account;
              these terms are available on this page at any time.
            </p>
            <p>
              (6) Office and commercial cleaning is agreed via a non-binding quotation request. The contract is concluded when the customer
              accepts the quotation prepared by Fiduxa.
            </p>
          </>
        ),
      },
      {
        title: '§ 5 Regular cleaning (cleaning plan)',
        body: (
          <>
            <p>
              (1) Home cleaning can be booked weekly, every 2 weeks or every 4 weeks. Fiduxa creates the individual appointments of a cleaning
              plan on a rolling basis in advance (currently 14 days ahead). Each appointment is paid separately; the contract for an appointment
              is concluded when it is confirmed after payment. If an appointment is not paid in time, it lapses.
            </p>
            <p>
              (2) The customer can pause a cleaning plan, skip individual appointments or end the plan free of charge at any time in the customer
              account. § 8 applies to appointments that have already been confirmed. Whether a discount applies to a rhythm is shown on the
              prices page and when booking.
            </p>
          </>
        ),
      },
      {
        title: '§ 6 Prices, discounts and payment',
        body: (
          <>
            <p>
              (1) The fixed price shown when booking applies (hours booked × hourly rate, less any discounts); for business customers, the price
              stated in the accepted quotation. All prices shown are final prices including statutory VAT. There are no travel or other
              additional costs.
            </p>
            <p>
              (2) The price is due when booking and is paid online via the payment service provider Mollie B.V., Keizersgracht 126, 1015 CW Amsterdam, the Netherlands. If Fiduxa
              exceptionally issues an invoice (§ 4 (3)), it must be paid without deduction within the period stated in it.
            </p>
            <p>
              (3) Discount codes (e.g. promotional or welcome discounts) apply under the conditions shown when they are redeemed. Cleaners can
              give personal discount codes to their own customers: a customer who uses such a code is looked after by that cleaner where
              possible; each customer can use a code once and codes are valid for a limited time. Discounts are not paid out in cash.
            </p>
            <p>
              (4) After a completed cleaning, the customer can voluntarily give the cleaner a tip online via Mollie (currently within 60 days). 100 % of
              the tip goes to the cleaner; Fiduxa keeps nothing.
            </p>
            <p>(5) The customer receives invoices electronically (PDF) by email and in the customer account.</p>
          </>
        ),
      },
      {
        title: '§ 7 Appointment, access and cooperation',
        body: (
          <>
            <p>
              (1) The customer ensures that the cleaner can enter the premises at the booked time and states in the access notes how this will
              happen (e.g. the customer is present, a key is left or another person opens the door). Keys handed over are kept carefully and
              returned as agreed.
            </p>
            <p>
              (2) The customer provides water, electricity and adequate lighting. Which cleaning products and equipment are needed and who brings
              them is agreed; the customer states any wishes in the booking notes.
            </p>
            <p>
              (3) When booking, the customer states whether pets live in the household and ensures that they pose no danger. The customer keeps
              cash, jewellery and other valuables safe and points out sensitive surfaces, materials and special care instructions.
            </p>
            <p>
              (4) If the cleaner cannot access the premises at the booked time for reasons for which the customer is responsible (e.g. nobody
              opens the door, the key has not been left), Fiduxa reviews the cleaner’s report. If the lack of access is confirmed, the booking is
              treated as a late cancellation: the fee under § 8 (3) applies and the rest of any amount already paid is refunded.
            </p>
            <p>
              (5) If the cleaning starts more than 15 minutes later than agreed for reasons for which Fiduxa is responsible, the missed time is
              added at the end at no extra charge, insofar as the cleaner’s schedule allows. If this is not fully possible, the customer’s
              statutory rights (in particular price reduction) remain unaffected; the customer can assert them via the complaint function in the
              customer account.
            </p>
          </>
        ),
      },
      {
        title: '§ 8 Cancellation and refund',
        body: (
          <>
            <p>(1) Bookings whose payment is still pending can be cancelled free of charge in the customer account at any time.</p>
            <p>
              (2) Confirmed bookings can be cancelled free of charge online in the customer account up to 24 hours before the agreed start; any
              amounts already paid are refunded in full.
            </p>
            <p>
              (3) For a later cancellation, i.e. within 24 hours before the agreed start, and in the case of § 7 (4), a cancellation fee of 20 %
              of the price applies; the rest of any amount already paid is refunded. Most of the fee (currently 80 %) goes to the scheduled
              cleaner as compensation for the time kept free. The customer may prove that Fiduxa incurred no loss or a significantly lower loss.
              No other fees apply.
            </p>
            <p>
              (4) If Fiduxa cancels an appointment or cannot provide a cleaner, the cancellation is free of charge for the customer and the full
              amount is refunded.
            </p>
            <p>
              (5) Refunds – after a cancellation, a withdrawal or a complaint – are paid back to the customer’s original payment method within 7 working days.
              Amounts paid with a gift card are credited back to the gift card.
            </p>
            <p>(6) The statutory right of withdrawal of consumers (§ 14) remains unaffected.</p>
          </>
        ),
      },
      {
        title: '§ 9 Extending an appointment',
        body: (
          <p>
            An appointment can only be extended before or during the cleaning if both the customer and the cleaner agree. Either side can make
            the request; the other side may decline it without giving reasons (e.g. because the cleaner has a following appointment). The
            additional time is charged at the applicable hourly rate and paid online in advance; the appointment is only extended after payment.
          </p>
        ),
      },
      {
        title: '§ 10 Defects and complaints',
        body: (
          <>
            <p>
              (1) Statutory rights apply. If the customer is not satisfied with a cleaning, they can submit a complaint for the booking concerned
              in the customer account (e.g. about quality, damage, lateness or behaviour), with photos if desired. So that Fiduxa can review the
              matter and remedy it where necessary, the complaint should be made as soon as possible after the appointment; damage should be
              reported immediately if possible.
            </p>
            <p>
              (2) Fiduxa reviews every complaint and informs the customer of the outcome by email and in the customer account. Depending on the
              case, Fiduxa offers a free re-clean, a partial or full refund or a gift card. The customer’s statutory rights remain unaffected.
            </p>
          </>
        ),
      },
      {
        title: '§ 11 Liability',
        body: (
          <>
            <p>
              (1) Fiduxa is liable without limitation for intent and gross negligence, for injury to life, body or health, under the German
              Product Liability Act (Produkthaftungsgesetz), for fraudulent concealment of a defect and to the extent of any guarantee given.
            </p>
            <p>
              (2) In the case of slight negligence, Fiduxa is only liable for breach of an essential contractual obligation whose fulfilment is
              essential for the proper performance of the contract and on whose fulfilment the customer may regularly rely (cardinal obligation).
              In this case, liability is limited to the foreseeable damage typical for this type of contract.
            </p>
            <p>(3) Otherwise, Fiduxa’s liability is excluded.</p>
            <p>
              (4) The above provisions also apply in favour of Fiduxa’s legal representatives and vicarious agents, in particular the cleaners
              deployed.
            </p>
          </>
        ),
      },
      {
        title: '§ 12 Gift cards',
        body: (
          <>
            <p>
              (1) Gift cards can be bought with a customer account and paid online via Mollie. They are sent by email to the person specified
              immediately after payment or on the chosen day and are also available in the customer account.
            </p>
            <p>
              (2) Gift cards can be redeemed for bookings on fiduxa-cleaning.com (currently up to 3 gift cards per booking). A gift card is a
              means of payment and can be combined with discount codes.
            </p>
            <p>
              (3) Gift cards are valid for 3 years, counted from the end of the year in which they were bought (until 31 December). The exact date
              is shown on the gift card.
            </p>
            <p>
              (4) A gift card is linked to the customer account with which it is first redeemed; any remaining balance can only be used with that
              account. The balance is not paid out in cash unless required by law.
            </p>
            <p>
              (5) The customer keeps the gift card code secret. Fiduxa is liable for damage resulting from the misuse of a code by third parties
              only in accordance with § 11.
            </p>
            <p>(6) Consumers also have the statutory right of withdrawal when buying a gift card (§ 14).</p>
          </>
        ),
      },
      {
        title: '§ 13 Reviews and customer account',
        body: (
          <>
            <p>
              (1) After a completed cleaning, the customer can rate the cleaner within 60 days. Reviews can only be submitted by customers who
              booked the reviewed cleaning via Fiduxa and whose appointment took place. They are shown with the first name and abbreviated last
              name on the cleaner’s public profile.
            </p>
            <p>
              (2) Reviews must be truthful and must not contain offensive or unlawful content or personal data of third parties. Fiduxa may hide
              such reviews. Cleaners can object to a review; Fiduxa then decides whether it is shown.
            </p>
            <p>
              (3) Cleaners can in turn rate their customers. These ratings are not public and are used exclusively for internal quality
              assurance.
            </p>
            <p>
              (4) The customer provides truthful information when registering and booking and keeps their login details secret. The customer can
              delete their account at any time in the customer account, provided there are no open bookings. Fiduxa may block an account in the
              event of serious breaches of these terms, in particular disrespectful or dangerous behaviour towards cleaners.
            </p>
          </>
        ),
      },
      {
        title: '§ 14 Right of withdrawal for consumers',
        body: (
          <p>
            Consumers have a statutory right of withdrawal. Details, including the early expiry of the right of withdrawal for fully performed
            cleanings, can be found in the{' '}
            <Link href="/widerruf" className={linkClass}>
              withdrawal policy
            </Link>
            .
          </p>
        ),
      },
      {
        title: '§ 15 Dispute resolution',
        body: (
          <p>
            Fiduxa is neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board. If you
            have questions or complaints, you can reach us at <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>.
          </p>
        ),
      },
      {
        title: '§ 16 Final provisions',
        body: (
          <>
            <p>
              (1) The law of the Federal Republic of Germany applies, excluding the UN Convention on Contracts for the International Sale of
              Goods. For consumers, this choice of law applies only insofar as it does not deprive them of the protection of mandatory provisions
              of the law of the country in which they have their habitual residence.
            </p>
            <p>
              (2) If the customer is a merchant (Kaufmann), a legal entity under public law or a special fund under public law, the place of
              jurisdiction for all disputes arising from the contract is Berlin.
            </p>
            <p>
              (3) Should individual provisions of these terms be or become invalid, the validity of the remaining provisions remains unaffected.
              The invalid provision is replaced by the statutory provisions.
            </p>
          </>
        ),
      },
    ],
  }),
  pl: () => ({
    metaTitle: 'Regulamin',
    title: 'Ogólne warunki handlowe (regulamin)',
    intro: (
      <p className="m-0">
        Niniejszy regulamin określa zasady rezerwacji usług sprzątania oraz zakupu bonów podarunkowych za pośrednictwem fiduxa-cleaning.com.
        Prosimy o uważne zapoznanie się z nim przed rezerwacją.
      </p>
    ),
    sections: [
      {
        title: '§ 1 Zakres obowiązywania',
        body: (
          <>
            <p>
              (1) Niniejszy regulamin obowiązuje w odniesieniu do wszystkich umów o usługi sprzątania oraz umów zakupu bonów podarunkowych
              zawieranych za pośrednictwem strony fiduxa-cleaning.com między {COMPANY.name}, właściciel {COMPANY.owner}, {COMPANY.street},{' '}
              {COMPANY.postcode} {COMPANY.city}, Niemcy („Fiduxa” lub „my”) a jej klientami („Klient”).
            </p>
            <p>
              (2) Konsumentem jest każda osoba fizyczna, która dokonuje czynności prawnej w celach, które w przeważającej mierze nie są związane
              z jej działalnością gospodarczą ani zawodową (§ 13 BGB). Przedsiębiorcą jest osoba fizyczna lub prawna albo posiadająca zdolność
              prawną spółka osobowa, która przy zawieraniu umowy działa w ramach swojej działalności gospodarczej lub zawodowej (§ 14 BGB).
              Postanowienia dotyczące wyłącznie konsumentów lub wyłącznie przedsiębiorców są odpowiednio oznaczone.
            </p>
            <p>
              (3) Odmienne lub uzupełniające warunki Klienta nie stają się częścią umowy, chyba że Fiduxa wyraźnie wyrazi na nie zgodę.
              Indywidualne ustalenia – w szczególności przyjęta oferta na sprzątanie biur i lokali – mają pierwszeństwo przed niniejszym
              regulaminem.
            </p>
            <p>(4) Językiem umowy jest język niemiecki. Tłumaczenia regulaminu mają charakter wyłącznie informacyjny.</p>
          </>
        ),
      },
      {
        title: '§ 2 Strona umowy i osoby sprzątające',
        body: (
          <>
            <p>
              (1) Jedyną stroną umowy z Klientem jest Fiduxa. Fiduxa świadczy zarezerwowane usługi sprzątania za pośrednictwem wybranych osób
              sprzątających, których tożsamość i prawo do pracy Fiduxa sprawdza przed rozpoczęciem współpracy i którymi posługuje się przy
              wykonywaniu swoich zobowiązań. Między Klientem a osobą sprzątającą nie zostaje zawarta odrębna umowa.
            </p>
            <p>
              (2) Fiduxa wybiera osobę sprzątającą na każdy termin – w szczególności według dostępności, odległości, oferowanych usług, opinii i
              niezawodności. Życzenia Klienta (np. osoba sprzątająca z planu sprzątania, poprzednia osoba sprzątająca lub osoba, której kod
              rabatowy został użyty) Fiduxa uwzględnia w miarę możliwości; Klientowi nie przysługuje prawo do określonej osoby sprzątającej. Jeśli
              zaplanowana osoba nie może przyjść, Fiduxa może wysłać równorzędne zastępstwo i informuje o tym Klienta.
            </p>
          </>
        ),
      },
      {
        title: '§ 3 Usługi',
        body: (
          <>
            <p>
              (1) Fiduxa oferuje w Berlinie (obszar usług według kodu pocztowego) sprzątanie mieszkań (jednorazowo lub regularnie), gruntowne
              sprzątanie i sprzątanie po przeprowadzce, każde z możliwością wyboru dodatków, a także sprzątanie biur i lokali na podstawie
              indywidualnej oferty.
            </p>
            <p>
              (2) Zakres usług wynika z opisu usług na stronie (strona „Usługi”) oraz z danych wybranych przy rezerwacji (usługa, dane mieszkania,
              dodatki, zarezerwowane godziny), a w przypadku klientów biznesowych – z przyjętej oferty. Fiduxa zobowiązuje się do starannego
              wykonania opisanych prac w zarezerwowanym czasie. Jeśli Klient zarezerwuje mniej godzin niż zalecane, nie wszystkie prace mogą zostać
              wykonane; priorytety Klient może wskazać w uwagach do rezerwacji.
            </p>
            <p>(3) Ze wszystkich usług wyłączone są:</p>
            <ul>
              <li>usuwanie pleśni, szkodników i substancji niebezpiecznych,</li>
              <li>okna zewnętrzne na wysokości i inne niebezpieczne miejsca, prace na drabinie lub dachu,</li>
              <li>podnoszenie i przesuwanie ciężkich lub dużych mebli,</li>
              <li>specjalne usuwanie plam oraz naprawy.</li>
            </ul>
            <p>
              Sprzątanie po przeprowadzce nie obejmuje ponadto prac remontowych i malarskich, wywozu mebli i odpadów wielkogabarytowych ani
              usuwania szkód; okna wewnętrzne są myte po uzgodnieniu. Dla poszczególnych dodatków obowiązują warunki podane przy rezerwacji (np.
              lodówka opróżniona, zamrażarka rozmrożona, szafki puste lub uprzątnięte, piekarnik bez substancji niebezpiecznych). W przypadku
              sprzątania biur i lokali mycie okien, czyszczenie wykładzin i sprzątanie specjalne są objęte wyłącznie odrębną ofertą.
            </p>
            <p>
              (4) Osoba sprzątająca może odmówić wykonania prac, które nie należą do zarezerwowanego zakresu lub których nie może wykonać
              bezpiecznie.
            </p>
          </>
        ),
      },
      {
        title: '§ 4 Rezerwacja i zawarcie umowy',
        body: (
          <>
            <p>
              (1) Sprzątanie domów rezerwuje się online za pośrednictwem konta klienta. Klient wybiera usługę, dane mieszkania, dodatki, liczbę
              godzin oraz wolny termin. Przed wysłaniem wszystkie dane, łącznie z ceną całkowitą, są podsumowywane; do tego momentu błędy można
              poprawić, wracając do poprzednich kroków rezerwacji.
            </p>
            <p>
              (2) Klikając „Rezerwuję i płacę”, Klient składa wiążącą ofertę. Termin zostaje wówczas zarezerwowany na ograniczony czas (obecnie
              35 minut) w celu dokonania płatności. Jeśli płatność nie zostanie zakończona w tym czasie, rezerwacja wygasa i umowa nie zostaje
              zawarta.
            </p>
            <p>
              (3) Umowa zostaje zawarta z chwilą potwierdzenia rezerwacji przez Fiduxa. Potwierdzenie następuje automatycznie po udanej płatności
              e-mailem i na koncie klienta. Jeśli płatność online jest wyjątkowo niedostępna, Fiduxa potwierdza rezerwację od razu i wystawia
              fakturę.
            </p>
            <p>
              (4) Jeśli wyjątkowo Fiduxa nie znajdzie odpowiedniej osoby sprzątającej na potwierdzony termin, informuje o tym Klienta. Klient może
              wtedy wybrać inny termin lub bezpłatnie anulować rezerwację z pełnym zwrotem.
            </p>
            <p>
              (5) Fiduxa przechowuje treść umowy. Dane rezerwacji są dostępne w potwierdzeniu rezerwacji i na koncie klienta, a niniejszy
              regulamin – w każdej chwili na tej stronie.
            </p>
            <p>
              (6) Sprzątanie biur i lokali uzgadnia się na podstawie niewiążącego zapytania ofertowego. Umowa zostaje zawarta z chwilą przyjęcia
              przez Klienta oferty przygotowanej przez Fiduxa.
            </p>
          </>
        ),
      },
      {
        title: '§ 5 Regularne sprzątanie (plan sprzątania)',
        body: (
          <>
            <p>
              (1) Sprzątanie mieszkania można zarezerwować co tydzień, co 2 tygodnie lub co 4 tygodnie. Poszczególne terminy planu sprzątania
              Fiduxa tworzy na bieżąco z wyprzedzeniem (obecnie 14 dni wcześniej). Każdy termin jest opłacany osobno; umowa dotycząca terminu
              zostaje zawarta z chwilą jego potwierdzenia po płatności. Jeśli termin nie zostanie opłacony na czas, wygasa.
            </p>
            <p>
              (2) Klient może w każdej chwili bezpłatnie wstrzymać plan sprzątania na koncie klienta, pominąć poszczególne terminy lub zakończyć
              plan. Do terminów już potwierdzonych stosuje się § 8. Informacja, czy dla danego rytmu obowiązuje rabat, znajduje się na stronie z
              cenami i przy rezerwacji.
            </p>
          </>
        ),
      },
      {
        title: '§ 6 Ceny, rabaty i płatność',
        body: (
          <>
            <p>
              (1) Obowiązuje stała cena wyświetlona przy rezerwacji (zarezerwowane godziny × stawka godzinowa, pomniejszona o ewentualne rabaty),
              a w przypadku klientów biznesowych – cena podana w przyjętej ofercie. Wszystkie podane ceny są cenami końcowymi i zawierają ustawowy
              podatek VAT. Nie ma kosztów dojazdu ani innych dodatkowych opłat.
            </p>
            <p>
              (2) Cena jest płatna przy rezerwacji online za pośrednictwem operatora płatności Mollie B.V., Keizersgracht 126, 1015 CW Amsterdam, Niderlandy. Jeśli
              Fiduxa wyjątkowo wystawi fakturę (§ 4 ust. 3), należy ją zapłacić bez potrąceń w podanym w niej terminie.
            </p>
            <p>
              (3) Kody rabatowe (np. promocyjne lub powitalne) obowiązują na warunkach wyświetlanych przy ich realizacji. Osoby sprzątające mogą
              przekazywać swoim klientom osobiste kody rabatowe: Klient, który użyje takiego kodu, jest w miarę możliwości obsługiwany przez tę
              osobę; każdy Klient może użyć kodu jeden raz, a kody są ważne przez ograniczony czas. Rabaty nie są wypłacane w gotówce.
            </p>
            <p>
              (4) Po zakończonym sprzątaniu Klient może dobrowolnie przekazać osobie sprzątającej napiwek online przez Mollie (obecnie w ciągu 60 dni).
              Napiwek w 100 % trafia do osoby sprzątającej; Fiduxa nic z niego nie zatrzymuje.
            </p>
            <p>(5) Faktury Klient otrzymuje elektronicznie (PDF) e-mailem i na koncie klienta.</p>
          </>
        ),
      },
      {
        title: '§ 7 Termin, dostęp i współdziałanie',
        body: (
          <>
            <p>
              (1) Klient zapewnia, że osoba sprzątająca może wejść do pomieszczeń w zarezerwowanym terminie, i podaje we wskazówkach dotyczących
              dostępu, jak to nastąpi (np. Klient jest obecny, klucz jest zostawiony lub drzwi otworzy inna osoba). Przekazane klucze są starannie
              przechowywane i zwracane zgodnie z ustaleniami.
            </p>
            <p>
              (2) Klient zapewnia dostęp do wody, prądu i odpowiedniego oświetlenia. To, jakie środki czystości i sprzęt są potrzebne i kto je
              przynosi, jest uzgadniane; swoje życzenia Klient podaje w uwagach do rezerwacji.
            </p>
            <p>
              (3) Przy rezerwacji Klient podaje, czy w gospodarstwie domowym są zwierzęta, i dba o to, aby nie stanowiły zagrożenia. Klient
              bezpiecznie przechowuje gotówkę, biżuterię i inne kosztowności oraz informuje o wrażliwych powierzchniach, materiałach i szczególnych
              zaleceniach pielęgnacyjnych.
            </p>
            <p>
              (4) Jeśli osoba sprzątająca nie uzyska dostępu do pomieszczeń w zarezerwowanym terminie z przyczyn leżących po stronie Klienta (np.
              nikt nie otwiera, klucz nie został zostawiony), Fiduxa sprawdza zgłoszenie osoby sprzątającej. Jeśli brak dostępu się potwierdzi,
              rezerwację traktuje się jak anulowaną w krótkim terminie: obowiązuje opłata zgodnie z § 8 ust. 3, a pozostała część zapłaconej kwoty
              zostaje zwrócona.
            </p>
            <p>
              (5) Jeśli sprzątanie rozpocznie się z przyczyn leżących po stronie Fiduxa ponad 15 minut później niż uzgodniono, utracony czas
              zostaje bez dopłaty dodany na końcu, o ile pozwala na to harmonogram osoby sprzątającej. Jeśli nie jest to w pełni możliwe, ustawowe
              prawa Klienta (w szczególności obniżenie ceny) pozostają nienaruszone; Klient może je zgłosić za pomocą funkcji reklamacji na koncie
              klienta.
            </p>
          </>
        ),
      },
      {
        title: '§ 8 Anulowanie i zwrot',
        body: (
          <>
            <p>(1) Rezerwacje, których płatność jest jeszcze w toku, Klient może w każdej chwili bezpłatnie anulować na koncie klienta.</p>
            <p>
              (2) Potwierdzone rezerwacje Klient może bezpłatnie anulować online na koncie klienta do 24 godzin przed uzgodnionym rozpoczęciem;
              już zapłacone kwoty są zwracane w całości.
            </p>
            <p>
              (3) W przypadku późniejszego anulowania, tj. w ciągu 24 godzin przed uzgodnionym rozpoczęciem, oraz w przypadku z § 7 ust. 4
              pobierana jest opłata za anulowanie w wysokości 20 % ceny; pozostała część zapłaconej kwoty zostaje zwrócona. Większa część opłaty
              (obecnie 80 %) trafia do zaplanowanej osoby sprzątającej jako rekompensata za zarezerwowany czas. Klient może wykazać, że Fiduxa nie
              poniosła szkody lub poniosła szkodę znacznie mniejszą. Innych opłat nie ma.
            </p>
            <p>
              (4) Jeśli Fiduxa anuluje termin lub nie może zapewnić osoby sprzątającej, anulowanie jest dla Klienta bezpłatne i otrzymuje on
              zwrot pełnej kwoty.
            </p>
            <p>
              (5) Zwroty – po anulowaniu, odstąpieniu od umowy lub reklamacji – Klient otrzymuje na metodę płatności użytą przy zapłacie w ciągu 7 dni roboczych. Kwoty
              zapłacone bonem podarunkowym są ponownie zapisywane na bonie.
            </p>
            <p>(6) Ustawowe prawo odstąpienia od umowy przysługujące konsumentom (§ 14) pozostaje nienaruszone.</p>
          </>
        ),
      },
      {
        title: '§ 9 Przedłużenie terminu',
        body: (
          <p>
            Termin można przedłużyć przed sprzątaniem lub w jego trakcie tylko wtedy, gdy zgodzą się na to zarówno Klient, jak i osoba
            sprzątająca. Prośba może wyjść od każdej ze stron; druga strona może ją odrzucić bez podania przyczyny (np. dlatego, że osoba
            sprzątająca ma kolejny termin). Dodatkowy czas jest rozliczany według obowiązującej stawki godzinowej i opłacany z góry online;
            termin zostaje przedłużony dopiero po płatności.
          </p>
        ),
      },
      {
        title: '§ 10 Wady i reklamacje',
        body: (
          <>
            <p>
              (1) Obowiązują przepisy ustawowe. Jeśli Klient nie jest zadowolony ze sprzątania, może złożyć reklamację na koncie klienta przy danej
              rezerwacji (np. dotyczącą jakości, szkód, spóźnienia lub zachowania), w razie potrzeby ze zdjęciami. Aby Fiduxa mogła sprawdzić
              sprawę i w razie potrzeby ją naprawić, reklamację należy zgłosić możliwie szybko po terminie; szkody najlepiej zgłaszać od razu.
            </p>
            <p>
              (2) Fiduxa rozpatruje każdą reklamację i informuje o wyniku e-mailem oraz na koncie klienta. W zależności od przypadku Fiduxa
              oferuje bezpłatne ponowne sprzątanie, częściowy lub pełny zwrot albo bon podarunkowy. Ustawowe prawa Klienta pozostają nienaruszone.
            </p>
          </>
        ),
      },
      {
        title: '§ 11 Odpowiedzialność',
        body: (
          <>
            <p>
              (1) Fiduxa ponosi nieograniczoną odpowiedzialność za winę umyślną i rażące niedbalstwo, za szkody na życiu, ciele lub zdrowiu,
              zgodnie z niemiecką ustawą o odpowiedzialności za produkt (Produkthaftungsgesetz), w przypadku podstępnego zatajenia wady oraz w
              zakresie udzielonej gwarancji.
            </p>
            <p>
              (2) W przypadku lekkiego niedbalstwa Fiduxa odpowiada wyłącznie za naruszenie istotnego obowiązku umownego, którego wykonanie
              warunkuje w ogóle prawidłową realizację umowy i na którego dotrzymanie Klient może regularnie polegać (obowiązek kardynalny). W takim
              przypadku odpowiedzialność jest ograniczona do przewidywalnej szkody typowej dla umowy.
            </p>
            <p>(3) Poza tym odpowiedzialność Fiduxa jest wyłączona.</p>
            <p>
              (4) Powyższe postanowienia obowiązują również na rzecz przedstawicieli ustawowych i osób, którymi Fiduxa posługuje się przy
              wykonywaniu zobowiązań, w szczególności osób sprzątających.
            </p>
          </>
        ),
      },
      {
        title: '§ 12 Bony podarunkowe',
        body: (
          <>
            <p>
              (1) Bony podarunkowe można kupić, mając konto klienta, i zapłacić za nie online przez Mollie. Są wysyłane e-mailem do wskazanej osoby
              od razu po płatności lub w wybranym dniu i są również dostępne na koncie klienta.
            </p>
            <p>
              (2) Bony można realizować przy rezerwacjach na fiduxa-cleaning.com (obecnie do 3 bonów na rezerwację). Bon jest formą płatności i
              można go łączyć z kodami rabatowymi.
            </p>
            <p>
              (3) Bony są ważne 3 lata, licząc od końca roku, w którym zostały kupione (do 31 grudnia). Dokładna data jest podana na bonie.
            </p>
            <p>
              (4) Bon zostaje powiązany z kontem klienta, przy użyciu którego zostanie zrealizowany po raz pierwszy; pozostałe saldo można
              wykorzystać wyłącznie z tym kontem. Saldo nie jest wypłacane w gotówce, chyba że wymagają tego przepisy prawa.
            </p>
            <p>
              (5) Klient zachowuje kod bonu w tajemnicy. Za szkody wynikające z nadużycia kodu przez osoby trzecie Fiduxa odpowiada wyłącznie
              zgodnie z § 11.
            </p>
            <p>(6) Konsumentom przysługuje ustawowe prawo odstąpienia od umowy również przy zakupie bonu (§ 14).</p>
          </>
        ),
      },
      {
        title: '§ 13 Opinie i konto klienta',
        body: (
          <>
            <p>
              (1) Po zakończonym sprzątaniu Klient może ocenić osobę sprzątającą w ciągu 60 dni. Opinie mogą wystawiać wyłącznie Klienci, którzy
              zarezerwowali ocenianą usługę przez Fiduxa i których termin się odbył. Są one wyświetlane z imieniem i skrótem nazwiska w publicznym
              profilu osoby sprzątającej.
            </p>
            <p>
              (2) Opinie muszą być zgodne z prawdą i nie mogą zawierać obraźliwych ani niezgodnych z prawem treści ani danych osobowych osób
              trzecich. Fiduxa może takie opinie ukryć. Osoby sprzątające mogą zakwestionować opinię; o jej wyświetlaniu decyduje wtedy Fiduxa.
            </p>
            <p>
              (3) Osoby sprzątające mogą ze swojej strony oceniać Klientów. Te oceny nie są publiczne i służą wyłącznie wewnętrznej kontroli
              jakości.
            </p>
            <p>
              (4) Klient podaje prawdziwe dane przy rejestracji i rezerwacji oraz zachowuje dane logowania w tajemnicy. Może w każdej chwili
              usunąć swoje konto na koncie klienta, o ile nie ma otwartych rezerwacji. Fiduxa może zablokować konto w przypadku poważnego naruszenia
              regulaminu, w szczególności niegrzecznego lub niebezpiecznego zachowania wobec osób sprzątających.
            </p>
          </>
        ),
      },
      {
        title: '§ 14 Prawo odstąpienia dla konsumentów',
        body: (
          <p>
            Konsumentom przysługuje ustawowe prawo odstąpienia od umowy. Szczegóły, również dotyczące wcześniejszego wygaśnięcia prawa odstąpienia
            po pełnym wykonaniu sprzątania, zawiera{' '}
            <Link href="/widerruf" className={linkClass}>
              pouczenie o prawie odstąpienia
            </Link>
            .
          </p>
        ),
      },
      {
        title: '§ 15 Rozstrzyganie sporów',
        body: (
          <p>
            Fiduxa nie jest gotowa ani zobowiązana do udziału w postępowaniu w sprawie rozstrzygania sporów przed konsumenckim organem
            rozjemczym. W razie pytań lub reklamacji prosimy o kontakt: <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>.
          </p>
        ),
      },
      {
        title: '§ 16 Postanowienia końcowe',
        body: (
          <>
            <p>
              (1) Obowiązuje prawo Republiki Federalnej Niemiec z wyłączeniem Konwencji ONZ o umowach międzynarodowej sprzedaży towarów. Wobec
              konsumentów wybór prawa obowiązuje tylko w zakresie, w jakim nie pozbawia ich ochrony wynikającej z bezwzględnie obowiązujących
              przepisów prawa państwa, w którym mają miejsce zwykłego pobytu.
            </p>
            <p>
              (2) Jeśli Klient jest kupcem (Kaufmann), osobą prawną prawa publicznego lub publicznoprawnym funduszem specjalnym, sądem właściwym
              dla wszystkich sporów wynikających z umowy jest sąd w Berlinie.
            </p>
            <p>
              (3) Jeśli poszczególne postanowienia regulaminu są lub staną się nieważne, nie narusza to ważności pozostałych postanowień. W miejsce
              nieważnego postanowienia stosuje się przepisy ustawowe.
            </p>
          </>
        ),
      },
    ],
  }),
};

export function generateMetadata(): Metadata {
  return { title: CONTENT[getLocale()]().metaTitle };
}

export default function AgbPage() {
  const content = CONTENT[getLocale()]();
  return <LegalPage title={content.title} intro={content.intro} sections={content.sections} />;
}
