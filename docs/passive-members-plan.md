# Passive Mitglieder – Umsetzung
Stand: 28.12.2026. Abgestimmtes Modul im Mitgliederportal, später separat ausgliederbar.

## Festgelegter Umfang
- Zugriff ausschließlich Vorstand und Administratoren; kein Login für passive Mitglieder.
- Stammdaten: Vorname, Nachname, Anschrift, PLZ, Ort, Geburtstag, Telefon, Mobil, E-Mail, Eintritt bei RFE, maximal eine aktive Gesellschaft des Schützenvereins (Auswahlliste oder Freitext); automatische Mitgliedsnummer, Bemerkungen.
- Beitrag standardmäßig 25 EUR, individuell anpassbar; voller Beitrag bei Eintritt im laufenden Jahr; Jahresbeiträge automatisch zum Jahreswechsel.
- Zahlung einzeln erfassen (Betrag, Datum, Zahlungsart, Bemerkung); Status offen/bezahlt; freiwillige Mehrzahlungen als Spende getrennt; Korrekturen protokolliert.
- Übersicht laufendes Jahr und zwei Vorjahre; vollständige Historie; fehlende historische Daten nicht als offen interpretieren; historische Beiträge/Zahlungen per Excel importieren.
- Status passiv/ausgetreten/verstorben, Archiv mit Reaktivierung; Austritts-/Sterbedatum taggenau, Monat/Jahr, nur Jahr oder unbekannt.
- Wechsel aktiv/passiv unter Übernahme der Stammdaten, ohne Verlust von Historie.
- Alphabetische Sortierung, aufklappbare Zeile, Suche über Stammdaten, Filter nach Zahlungsstatus, Gesellschaft, Eintrittsjahr, Mitgliedsstatus; persönliches Spaltenlayout; Klick auf Zahlungsstatus öffnet Zahlungserfassung.
- Dashboard: Mitgliederbestand, Beitragseinnahmen, offene Beträge, Spenden; Jahresstatistiken aller verfügbaren Jahre, Ein-/Austritte, Gesellschaftsauswertung und Wachstumsgrafik.
- Geburtstage einschließlich runder Geburtstage; Dokumente je Mitglied (z. B. Beitrittserklärung).
- Excel-Import mit Spaltenzuordnung/Vorschau und manueller Duplikatentscheidung; XLSX- und PDF-Export aller oder gefilterter Mitglieder sowie Jahresstatistiken.
- Keine Zahlungserinnerungen.

## Technische Umsetzung und Stand
- [x] Getrennte Datenbanktabellen, Rollenprüfung auf Server und RPC-Berechtigungen; direkte Clientzugriffe gesperrt.
- [x] Entwurf für CRUD ohne Löschung von Historie, Zahlungskorrektur, getrennte Spendenbeträge, Einstellungen und Read-API.
- [x] API-Routing auf Entwicklungszweig; keine Live-Bereitstellung.
- [x] Synthetische SQL-Testdatei für Zugriffsgrants, RLS, unbekannten Akteur, doppelte Jahresanlage und ungenaue Enddaten.
- [x] SQL-Schema und Rollen-/Zahlungslogik in temporärem PostgreSQL 17 mit synthetischen Konten ausgeführt; CI erfolgreich (Run 52334413834).\n- [ ] Ende-zu-Ende-Sitzungsprüfung gegen eine isolierte Supabase-Instanz; keine echten Mitgliedsdaten in Tests.
- [ ] Automatischen Jahreswechsel (Cron) ergänzen und testen; aktuelle Lese-API stellt die Beiträge idempotent bei Zugriff sicher.
- [ ] Mitgliedschaftszeiträume und Statuswechsel zwischen aktiv/passiv sauber modellieren; vorhandene Konten niemals automatisch löschen. Vollständige historische Auswertungen und unbekannte Datumsgenauigkeit berücksichtigen.
- [ ] Regeln für Korrekturen bei mehreren Zahlungen/Spenden, Beitragsänderungen, unbekannten historischen Jahren und Austritten prüfen; auditierbare, transaktionssichere Buchungen.
- [ ] Private Dokumentenspeicherung mit Zugriffskontrolle, separater Bucket, Dateigrößenbegrenzung und zeitlich begrenztem Download; Backup-Umfang erweitern.
- [x] Responsive UI integriert: Navigation, Dashboard, Mitgliederliste, Suche/Filter/Spalten, Stammdaten, Archiv, Zahlungserfassung und Korrekturen, Zahlungshistorie, Geburtstage, Gesellschaften, Grundstatistik. Synthetische Browser-Tests bei 320/390/768/1024/1440px erfolgreich (Run 52334124463).\n- [x] XLSX-Import mit Blatt-/Kopfzeilenauswahl, Spaltenzuordnung, Vorschau, manueller Duplikatentscheidung und historischen Beiträgen. Atomare Speicherung pro Zeile, bereits vorhandene abweichende Buchungen werden abgelehnt. Datenbanktest erfolgreich (Run 52339547760).\n- [x] XLSX- und PDF-Export für alle oder gefilterte Mitglieder sowie vorhandene Jahresstatistiken; browserseitige Dateiverarbeitung. Responsive- und Download-Tests erfolgreich (Run 52339864520).\n- [ ] Vollständige historische Statistiken und Wachstumsgrafik sowie Dokumentenverwaltung ergänzen.
- [ ] Sicherheitsaudit, Tests, Pull Request und Freigabe vor Zusammenführung/Deployment.

## Entwurfsentscheidungen
Geldwerte in Eurocent (Integer), Jahresbeitrag je Mitglied und Jahr als eigener Datensatz. Teilzahlungen gelten bis zur vollständigen Deckung als offen; freiwillige Mehrbeträge separat. Keine künstliche Vervollständigung ungenauer Daten. Mitgliedsnummern fortlaufend datenbankseitig; Lücken sind zulässig. Keine echten Mitgliederdaten im Git-Repository.

## Reihenfolge
1. SQL-Entwürfe prüfen: passive-members.sql, passive-members-write.sql, passive-members-import.sql.
2. Rollenzugriffe und fachliche Logik in isolierter Datenbank testen (supabase/tests/passive-members.sql). 
3. UI integrieren, restliche Funktionen implementieren, anschließend responsive und Sicherheitstests.
4. Erst dann Migration und Edge-Funktion bereitstellen, UI veröffentlichen.
