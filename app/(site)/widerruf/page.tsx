import type { Metadata } from 'next';

import type { Locale } from '@/lib/i18n/config';
import { getLocale } from '@/lib/i18n/server';
import { COMPANY, CONTACT } from '../_shared/catalogue';
import { LegalPage, type LegalSection } from '../_shared/legal';

// Statutory model withdrawal instruction for services (Anlage 1 zu Art. 246a
// § 1 Abs. 2 S. 2 EGBGB) and the model withdrawal form (Anlage 2). Keep the
// German wording of the instruction as close to the statutory model as possible.

type Content = { title: string; intro: React.ReactNode; sections: LegalSection[] };

const CONTENT: Record<Locale, () => Content> = {
  de: () => ({
    title: 'Widerrufsbelehrung',
    intro: (
      <p className="m-0">
        Verbraucherinnen und Verbrauchern (§ 13 BGB) steht bei Verträgen, die sie über unsere Website schließen – Buchungen von
        Reinigungsleistungen und der Kauf von Gutscheinen –, ein Widerrufsrecht nach folgender Maßgabe zu.
      </p>
    ),
    sections: [
      {
        title: 'Widerrufsrecht',
        body: (
          <>
            <p>Sie haben das Recht, binnen vierzehn Tagen ohne Angabe von Gründen diesen Vertrag zu widerrufen.</p>
            <p>Die Widerrufsfrist beträgt vierzehn Tage ab dem Tag des Vertragsabschlusses.</p>
            <p>
              Um Ihr Widerrufsrecht auszuüben, müssen Sie uns ({COMPANY.name}, Inhaber {COMPANY.owner}, {COMPANY.street}, {COMPANY.postcode}{' '}
              {COMPANY.city}, Telefon: <a href={CONTACT.phoneHref}>{CONTACT.phoneDisplay}</a>, E-Mail:{' '}
              <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>) mittels einer eindeutigen Erklärung (z. B. ein mit der Post versandter
              Brief oder eine E-Mail) über Ihren Entschluss, diesen Vertrag zu widerrufen, informieren. Sie können dafür das beigefügte
              Muster-Widerrufsformular verwenden, das jedoch nicht vorgeschrieben ist.
            </p>
            <p>
              Zur Wahrung der Widerrufsfrist reicht es aus, dass Sie die Mitteilung über die Ausübung des Widerrufsrechts vor Ablauf der
              Widerrufsfrist absenden.
            </p>
          </>
        ),
      },
      {
        title: 'Folgen des Widerrufs',
        body: (
          <>
            <p>
              Wenn Sie diesen Vertrag widerrufen, haben wir Ihnen alle Zahlungen, die wir von Ihnen erhalten haben, unverzüglich und spätestens
              binnen vierzehn Tagen ab dem Tag zurückzuzahlen, an dem die Mitteilung über Ihren Widerruf dieses Vertrags bei uns eingegangen ist.
              Für diese Rückzahlung verwenden wir dasselbe Zahlungsmittel, das Sie bei der ursprünglichen Transaktion eingesetzt haben, es sei
              denn, mit Ihnen wurde ausdrücklich etwas anderes vereinbart; in keinem Fall werden Ihnen wegen dieser Rückzahlung Entgelte
              berechnet.
            </p>
            <p>
              Haben Sie verlangt, dass die Dienstleistungen während der Widerrufsfrist beginnen sollen, so haben Sie uns einen angemessenen
              Betrag zu zahlen, der dem Anteil der bis zu dem Zeitpunkt, zu dem Sie uns von der Ausübung des Widerrufsrechts hinsichtlich dieses
              Vertrags unterrichten, bereits erbrachten Dienstleistungen im Vergleich zum Gesamtumfang der im Vertrag vorgesehenen
              Dienstleistungen entspricht.
            </p>
            <p className="font-semibold">– Ende der Widerrufsbelehrung –</p>
          </>
        ),
      },
      {
        title: 'Besondere Hinweise',
        body: (
          <>
            <p>
              Bei der Buchung einer Reinigung bitten wir Sie, ausdrücklich zu verlangen, dass wir mit der Reinigung bereits vor Ablauf der
              Widerrufsfrist beginnen, und zu bestätigen, dass Ihnen bekannt ist, dass Ihr Widerrufsrecht bei vollständiger Vertragserfüllung
              durch uns erlischt.
            </p>
            <p>
              Ihr Widerrufsrecht erlischt bei einem Vertrag über die Erbringung von Dienstleistungen, wenn wir die Dienstleistung vollständig
              erbracht haben und mit der Ausführung erst begonnen haben, nachdem Sie dazu Ihre ausdrückliche Zustimmung gegeben und gleichzeitig
              Ihre Kenntnis davon bestätigt haben, dass Sie Ihr Widerrufsrecht bei vollständiger Vertragserfüllung durch uns verlieren (§ 356
              Abs. 4 BGB).
            </p>
            <p>
              Erstattungen zahlen wir in der Praxis innerhalb von 7 Werktagen zurück – bei Online-Zahlungen über Mollie auf das verwendete Zahlungsmittel; mit einem Gutschein
              bezahlte Beträge schreiben wir dem Gutschein wieder gut. Unabhängig von Ihrem Widerrufsrecht können Sie Buchungen nach unseren{' '}
              AGB stornieren.
            </p>
          </>
        ),
      },
      {
        title: 'Muster-Widerrufsformular',
        body: (
          <div className="rounded-xl border border-border bg-cream p-5 text-sm">
            <p>(Wenn Sie den Vertrag widerrufen wollen, dann füllen Sie bitte dieses Formular aus und senden Sie es zurück.)</p>
            <ul className="!mt-3">
              <li>
                An {COMPANY.name}, Inhaber {COMPANY.owner}, {COMPANY.street}, {COMPANY.postcode} {COMPANY.city}, E-Mail: {CONTACT.email}
              </li>
              <li>
                Hiermit widerrufe(n) ich/wir (*) den von mir/uns (*) abgeschlossenen Vertrag über den Kauf der folgenden Waren (*)/die Erbringung
                der folgenden Dienstleistung (*)
              </li>
              <li>Bestellt am (*)/erhalten am (*)</li>
              <li>Name des/der Verbraucher(s)</li>
              <li>Anschrift des/der Verbraucher(s)</li>
              <li>Unterschrift des/der Verbraucher(s) (nur bei Mitteilung auf Papier)</li>
              <li>Datum</li>
            </ul>
            <p className="!mt-3 text-muted-grey">(*) Unzutreffendes streichen.</p>
          </div>
        ),
      },
    ],
  }),
  en: () => ({
    title: 'Withdrawal policy',
    intro: (
      <p className="m-0">
        Consumers (Section 13 of the German Civil Code, BGB) have a right of withdrawal for contracts concluded via our website – bookings of
        cleaning services and purchases of gift cards – as set out below.
      </p>
    ),
    sections: [
      {
        title: 'Right of withdrawal',
        body: (
          <>
            <p>You have the right to withdraw from this contract within fourteen days without giving any reason.</p>
            <p>The withdrawal period is fourteen days from the day the contract is concluded.</p>
            <p>
              To exercise your right of withdrawal, you must inform us ({COMPANY.name}, owner {COMPANY.owner}, {COMPANY.street}, {COMPANY.postcode}{' '}
              {COMPANY.city}, Germany, phone: <a href={CONTACT.phoneHref}>{CONTACT.phoneDisplay}</a>, email:{' '}
              <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>) of your decision to withdraw from this contract by means of a clear
              statement (e.g. a letter sent by post or an email). You may use the attached model withdrawal form, but this is not mandatory.
            </p>
            <p>
              To meet the withdrawal deadline, it is sufficient for you to send your notice of exercising the right of withdrawal before the
              withdrawal period has expired.
            </p>
          </>
        ),
      },
      {
        title: 'Consequences of withdrawal',
        body: (
          <>
            <p>
              If you withdraw from this contract, we shall reimburse all payments received from you without undue delay and at the latest within
              fourteen days from the day on which we receive notice of your withdrawal from this contract. We will use the same means of payment
              that you used for the original transaction, unless expressly agreed otherwise with you; in no event will you be charged any fees
              for this reimbursement.
            </p>
            <p>
              If you requested that the services begin during the withdrawal period, you shall pay us a reasonable amount corresponding to the
              proportion of the services already provided up to the time you inform us of the exercise of the right of withdrawal with regard to
              this contract, compared with the full scope of services provided for in the contract.
            </p>
            <p className="font-semibold">– End of the withdrawal policy –</p>
          </>
        ),
      },
      {
        title: 'Special notes',
        body: (
          <>
            <p>
              When you book a cleaning, we ask you to expressly request that we start the cleaning before the withdrawal period ends and to
              confirm that you are aware that your right of withdrawal expires once we have fully performed the contract.
            </p>
            <p>
              For a contract for the provision of services, your right of withdrawal expires when we have fully provided the service and only
              began performing it after you gave your express consent and at the same time confirmed your knowledge that you lose your right of
              withdrawal once we have fully performed the contract (Section 356 (4) BGB).
            </p>
            <p>
              In practice, we pay refunds within 7 working days – for online payments via Mollie to the payment method used; amounts paid with a gift card are credited back
              to the gift card. Independently of your right of withdrawal, you can cancel bookings in accordance with our terms and conditions.
            </p>
          </>
        ),
      },
      {
        title: 'Model withdrawal form',
        body: (
          <div className="rounded-xl border border-border bg-cream p-5 text-sm">
            <p>(If you wish to withdraw from the contract, please complete and return this form.)</p>
            <ul className="!mt-3">
              <li>
                To {COMPANY.name}, owner {COMPANY.owner}, {COMPANY.street}, {COMPANY.postcode} {COMPANY.city}, Germany, email: {CONTACT.email}
              </li>
              <li>
                I/We (*) hereby give notice that I/we (*) withdraw from my/our (*) contract of sale of the following goods (*)/for the provision of
                the following service (*)
              </li>
              <li>Ordered on (*)/received on (*)</li>
              <li>Name of consumer(s)</li>
              <li>Address of consumer(s)</li>
              <li>Signature of consumer(s) (only if this form is notified on paper)</li>
              <li>Date</li>
            </ul>
            <p className="!mt-3 text-muted-grey">(*) Delete as appropriate.</p>
          </div>
        ),
      },
    ],
  }),
  pl: () => ({
    title: 'Pouczenie o prawie odstąpienia od umowy',
    intro: (
      <p className="m-0">
        Konsumentom (§ 13 niemieckiego kodeksu cywilnego, BGB) przysługuje prawo odstąpienia od umów zawieranych za pośrednictwem naszej strony
        – rezerwacji usług sprzątania oraz zakupu bonów podarunkowych – na poniższych zasadach.
      </p>
    ),
    sections: [
      {
        title: 'Prawo odstąpienia od umowy',
        body: (
          <>
            <p>Mają Państwo prawo odstąpić od niniejszej umowy w terminie czternastu dni bez podania jakiejkolwiek przyczyny.</p>
            <p>Termin do odstąpienia od umowy wynosi czternaście dni od dnia zawarcia umowy.</p>
            <p>
              Aby skorzystać z prawa odstąpienia od umowy, muszą Państwo poinformować nas ({COMPANY.name}, właściciel {COMPANY.owner},{' '}
              {COMPANY.street}, {COMPANY.postcode} {COMPANY.city}, Niemcy, telefon: <a href={CONTACT.phoneHref}>{CONTACT.phoneDisplay}</a>,
              e-mail: <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>) o swojej decyzji o odstąpieniu od niniejszej umowy w drodze
              jednoznacznego oświadczenia (na przykład pismo wysłane pocztą lub e-mailem). Mogą Państwo skorzystać z załączonego wzoru formularza
              odstąpienia od umowy, jednak nie jest to obowiązkowe.
            </p>
            <p>
              Aby zachować termin do odstąpienia od umowy, wystarczy wysłać informację dotyczącą wykonania przysługującego Państwu prawa
              odstąpienia od umowy przed upływem terminu do odstąpienia od umowy.
            </p>
          </>
        ),
      },
      {
        title: 'Skutki odstąpienia od umowy',
        body: (
          <>
            <p>
              W przypadku odstąpienia od niniejszej umowy zwracamy Państwu wszystkie otrzymane od Państwa płatności niezwłocznie, a w każdym
              przypadku nie później niż w ciągu czternastu dni od dnia, w którym otrzymaliśmy informację o odstąpieniu od niniejszej umowy. Zwrotu
              płatności dokonamy przy użyciu takiego samego sposobu płatności, jakiego użyli Państwo w pierwotnej transakcji, chyba że wyraźnie
              uzgodniono inaczej; w żadnym przypadku nie poniosą Państwo żadnych opłat w związku z tym zwrotem.
            </p>
            <p>
              Jeżeli zażądali Państwo rozpoczęcia świadczenia usług przed upływem terminu do odstąpienia od umowy, zapłacą nam Państwo
              odpowiednią kwotę proporcjonalną do zakresu usług spełnionych do chwili, w której poinformowali nas Państwo o odstąpieniu od
              niniejszej umowy, w stosunku do pełnego zakresu usług przewidzianych w umowie.
            </p>
            <p className="font-semibold">– Koniec pouczenia o prawie odstąpienia od umowy –</p>
          </>
        ),
      },
      {
        title: 'Informacje dodatkowe',
        body: (
          <>
            <p>
              Przy rezerwacji sprzątania prosimy o wyraźne żądanie rozpoczęcia sprzątania przed upływem terminu do odstąpienia od umowy oraz o
              potwierdzenie, że wiedzą Państwo, iż prawo odstąpienia wygasa po pełnym wykonaniu umowy przez nas.
            </p>
            <p>
              W przypadku umowy o świadczenie usług prawo odstąpienia wygasa, jeżeli w pełni wykonaliśmy usługę, a jej wykonywanie rozpoczęliśmy
              dopiero po wyrażeniu przez Państwa wyraźnej zgody i jednoczesnym potwierdzeniu przyjęcia do wiadomości, że po pełnym wykonaniu umowy
              przez nas tracą Państwo prawo odstąpienia (§ 356 ust. 4 BGB).
            </p>
            <p>
              W praktyce zwrotów dokonujemy w ciągu 7 dni roboczych – w przypadku płatności online przez Mollie na użytą metodę płatności; kwoty zapłacone bonem
              podarunkowym ponownie zapisujemy na bonie. Niezależnie od prawa odstąpienia mogą Państwo anulować rezerwacje zgodnie z naszym
              regulaminem (AGB).
            </p>
          </>
        ),
      },
      {
        title: 'Wzór formularza odstąpienia od umowy',
        body: (
          <div className="rounded-xl border border-border bg-cream p-5 text-sm">
            <p>(Formularz ten należy wypełnić i odesłać tylko w przypadku chęci odstąpienia od umowy.)</p>
            <ul className="!mt-3">
              <li>
                Adresat: {COMPANY.name}, właściciel {COMPANY.owner}, {COMPANY.street}, {COMPANY.postcode} {COMPANY.city}, Niemcy, e-mail:{' '}
                {CONTACT.email}
              </li>
              <li>
                Ja/My (*) niniejszym informuję/informujemy (*) o moim/naszym odstąpieniu od umowy sprzedaży następujących rzeczy (*)/umowy o
                świadczenie następującej usługi (*)
              </li>
              <li>Data zawarcia umowy (*)/odbioru (*)</li>
              <li>Imię i nazwisko konsumenta(-ów)</li>
              <li>Adres konsumenta(-ów)</li>
              <li>Podpis konsumenta(-ów) (tylko jeżeli formularz jest przesyłany w wersji papierowej)</li>
              <li>Data</li>
            </ul>
            <p className="!mt-3 text-muted-grey">(*) Niepotrzebne skreślić.</p>
          </div>
        ),
      },
    ],
  }),
};

export function generateMetadata(): Metadata {
  return { title: CONTENT[getLocale()]().title };
}

export default function WiderrufPage() {
  const content = CONTENT[getLocale()]();
  return <LegalPage title={content.title} intro={content.intro} sections={content.sections} />;
}
