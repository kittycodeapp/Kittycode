# TODO

Stand: 25.12.2026. Details zum Prüfstand jeder Funktion stehen in [docs/status.md](docs/status.md).

## Erledigt

- [x] Rust-Crates, Tauri-App, Layout, Editor, Explorer, Multi-Root
- [x] Command Palette, Shortcut-Editor, Einstellungen, zehn Themes
- [x] Terminal, globale Suche, Git
- [x] LSP, Debugger (DAP), Tasks
- [x] Extension-System mit Rechten
- [x] Branding, README, Doku, CI-Workflows, Vorlagen
- [x] End-to-End-Tests der echten App (Linux), Messwerte
- [x] Installer: Windows-Setup, `.dmg`, AppImage, `.deb` (von der CI gebaut)
- [x] Website mit Download-Erkennung und Demo im Browser

## Offen: braucht einen Mac

- [ ] App auf macOS bauen und starten (`npm run build`)
- [ ] Menüleiste, Cmd-Kürzel, Undo/Redo im Editor über das Menü
- [ ] `PATH` und Sprachserver beim Start aus dem Finder
- [ ] Terminal mit zsh, Umlaute
- [ ] Debugger mit dem `lldb-dap` der Command Line Tools
- [ ] `.dmg` und Ad-hoc-Signatur
- [ ] Speicher und Startzeit messen
- [ ] Command Palette: tritt der leere Kasten (docs/status.md) auf echter Grafik auf?

## Offen: Windows

- [x] Unit-Tests auf Windows vollständig grün
- [ ] End-to-End-Tests auf Windows grün, dann `continue-on-error` in `package.yml` entfernen.
      Stand: auch mit passendem `msedgedriver` scheitert der Start mit `DevToolsActivePort file
      doesn't exist`. Außerdem macht der Treiber aus dem Ordner-Argument den Schalter `--c:\...`,
      den die App ignoriert.
- [ ] Installer und App an einem echten Windows-PC durchklicken

## Offen: Veröffentlichen (braucht die Freigabe des Eigentümers)

- [ ] Release `v0.1.0` erstellen und veröffentlichen
- [ ] `deploy/install.sh` auf dem eigenen Server ausführen, damit kittycode.dev online geht
- [ ] Private Kontaktadresse in CODE_OF_CONDUCT.md eintragen
- [ ] Privates Melden von Sicherheitslücken aktivieren

## Offen: Discord

- [ ] Discord Application ID eintragen (`DISCORD_APPLICATION` in `frontend/src/settings/schema.ts`)
- [ ] Mit der echten Discord-App ansehen

## Offen: Sonstiges

- [ ] Warum braucht die App auf der Linux-CI ohne Desktop rund 30 s bis zur Bedienbarkeit?
- [ ] DOMPurify in Monaco: Meldung von `npm audit` beobachten, Monaco aktualisieren, sobald möglich

## Offen: Design

- [x] kittycord.dev, zed.dev, code.visualstudio.com angesehen (Ergebnis im PROJECT_PLAN)
- [ ] Ideen daraus: kompaktere Dichte als Option, eigenes Theme aus wenigen Farben bauen

## Offen: Funktionen

- [ ] Geöffnete Editoren nach Neustart wiederherstellen
- [ ] Debugging für JavaScript/TypeScript (js-debug)
- [ ] Problem Matcher, Hintergrund-Tasks, Task-Abhängigkeiten
- [ ] Tasks und Debugger in weiteren Workspace-Ordnern
- [ ] Ordner per Drop auf das Dock-Symbol öffnen
- [ ] Editor erst bei Bedarf laden (weniger Speicher)
- [ ] Marketplace (siehe docs/marketplace.md), optionale KI (docs/ai-providers.md)
