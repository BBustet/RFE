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
- [x] SQL-Schema und Rollen-/Zahlungslogik in temporärem PostgreSQL 17 mit synthetischen Konten ausgeführt; CI erfolgreich (Run 52334413834).
- [ ] Ende-zu-Ende-Sitzungsprüfung gegen eine isolierte Supabase-Instanz; keine echten Mitgliedsdaten in Tests.
- [x] Jahresanlage idempotent inklusive Systemprotokoll; Cron-SQL für tägliche Ausführung um 23:05 UTC (am Jahreswechsel 00:05 Berlin). Live-Cron noch nicht aktiviert.
- [x] Passive Mitgliedschaftsphasen, Gesellschaftsverlauf und Wechsel aktiv/passiv mit verknüpftem Konto und unveränderter Mitgliedsnummer. Gewöhnliche Aktivkonten werden deaktiviert statt gelöscht; Vorstands-/Admin-/Mehrfachrollen sind geschützt. Bei fehlendem Zugang muss ein Administrator das aktive Konto zunächst anlegen.
- [ ] Regeln für Korrekturen bei mehreren Zahlungen/Spenden, Beitragsänderungen, unbekannten historischen Jahren und Austritten prüfen; auditierbare, transaktionssichere Buchungen.
- [x] Dokumentenverwaltung im Entwicklungszweig: eigener privater Bucket, rollenbeschränkte API, temporärer Download (60 Sekunden), Upload/Entfernen und Protokollierung. PDF/JPG/PNG/WebP, 5 MiB je Datei, 20 Dateien je Mitglied, 100 MiB insgesamt. Storage-Integration und Backup-Verfahren vor Live-Bereitstellung prüfen.
- [x] Responsive UI integriert: Navigation, Dashboard, Mitgliederliste, Suche/Filter/Spalten, Stammdaten, Archiv, Zahlungserfassung und Korrekturen, Zahlungshistorie, Geburtstage, Gesellschaften, Grundstatistik. Synthetische Browser-Tests bei 320/390/768/1024/1440px erfolgreich (Run 52334124463).
- [x] XLSX-Import mit Blatt-/Kopfzeilenauswahl, Spaltenzuordnung, Vorschau, manueller Duplikatentscheidung und historischen Beiträgen. Atomare Speicherung pro Zeile, bereits vorhandene abweichende Buchungen werden abgelehnt. Datenbanktest erfolgreich (Run 52339547760).
- [x] XLSX- und PDF-Export für alle oder gefilterte Mitglieder sowie vorhandene Jahresstatistiken; browserseitige Dateiverarbeitung. Responsive- und Download-Tests erfolgreich (Run 52339864520).
- [x] Historische Jahresstatistiken (Jahresendbestand, laufendes Jahr heutiger Stand, unklare Zeiträume separat), Gesellschaften und Wachstumsgrafik; Excel/PDF-Export, Mitgliedschaftsphasen im Mitgliederexport. Initialer Beginn aus Eintritt bei RFE, falls kein abweichender Beginn vorliegt; historische Gesellschaften nur soweit dokumentiert.
- [ ] Sicherheitsaudit, Tests, Pull Request und Freigabe vor Zusammenführung/Deployment.

## Entwurfsentscheidungen
Geldwerte in Eurocent (Integer), Jahresbeitrag je Mitglied und Jahr als eigener Datensatz. Teilzahlungen gelten bis zur vollständigen Deckung als offen; freiwillige Mehrbeträge separat. Keine künstliche Vervollständigung ungenauer Daten. Mitgliedsnummern fortlaufend datenbankseitig; Lücken sind zulässig. Keine echten Mitgliederdaten im Git-Repository.

## Reihenfolge
1. SQL-Entwürfe prüfen: passive-members.sql, passive-members-write.sql, passive-members-import.sql, passive-members-transfer.sql, passive-members-documents.sql, passive-members-storage.sql, passive-members-cron.sql (letzte zwei nur Supabase).
2. Rollenzugriffe und fachliche Logik in isolierter Datenbank testen (supabase/tests/passive-members.sql). 
3. UI integrieren, restliche Funktionen implementieren, anschließend responsive und Sicherheitstests.
4. Erst dann Migration und Edge-Funktion bereitstellen, UI veröffentlichen.


## Freigabeprüfung
- Live-Vorprüfung (nur Metadaten, 28.12.2026): benötigte Konto-/Profilspalten, Service-Rollenrechte, Session-RPC und Storage-RLS vorhanden. Cron vorhanden und Zeitzone GMT; neue Tabellen und Bucket noch nicht produktiv.
- Bestehende Supabase-Advisor-Hinweise: pg_net im public-Schema; Schutz vor bekannten kompromittierten Passwörtern deaktiviert. RLS ohne Client-Policies ist bei den service-only-Tabellen beabsichtigt. Keine Änderung der bestehenden Portal-Konfiguration bei dieser Prüfung.
- Zusätzliche Tests: Edge-Code mit simuliertem Backend, echte Auth-/REST-/Storage-Integration in einem lokalen, kurzlebigen Supabase-Stack im CI; keinerlei echte Mitgliedsdaten.
- Produktionsfreigabe erst nach bestandenen Prüfungen, vorhandener Datensicherung und ausdrücklicher Freigabe; keine neue Supabase-Cloud-Instanz ohne Abstimmung.
- Deployment-Reihenfolge: Schema (Basis, Schreib-, Import-, Transfer-, Dokument-RPC, Storage), anschließend Cron; bestehende Edge-Version und Main-Commit als Rückfallstand sichern, neue Edge-Funktion bereitstellen (bisherige JWT-Konfiguration beibehalten, interne Sessionprüfung), Rechte/Storage/Cron prüfen; erst danach Frontend veröffentlichen. Bei Fehlern vor Veröffentlichung den bisherigen Edge-Code weiterverwenden; neue Tabellen/Dokumente niemals ungeprüft löschen. Nach Freigabe werden Datenbank- und Dokumentensicherungen getrennt geprüft, denn ein DB-Backup allein enthält nicht die Storage-Dateiinhalte.
