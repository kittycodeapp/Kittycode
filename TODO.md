# TODO

Stand: 24.12.2026. Details zum Prüfstand jeder Funktion stehen in [docs/status.md](docs/status.md).

## Erledigt

- [x] Rust-Crates, Tauri-App, Layout, Editor, Explorer, Multi-Root
- [x] Command Palette, Shortcut-Editor, Einstellungen, zehn Themes
- [x] Terminal, globale Suche, Git
- [x] LSP, Debugger (DAP), Tasks
- [x] Extension-System mit Rechten
- [x] Branding, README, Doku, CI-Workflows, Vorlagen
- [x] End-to-End-Tests der echten App (Linux), Messwerte

## Offen: braucht einen Mac

- [ ] App auf macOS bauen und starten (`npm run build`)
- [ ] Menüleiste, Cmd-Kürzel, Undo/Redo im Editor über das Menü
- [ ] `PATH` und Sprachserver beim Start aus dem Finder
- [ ] Terminal mit zsh, Umlaute
- [ ] Debugger mit dem `lldb-dap` der Command Line Tools
- [ ] `.dmg` und Ad-hoc-Signatur
- [ ] Speicher und Startzeit messen
- [ ] Command Palette: tritt der leere Kasten (docs/status.md) auf echter Grafik auf?

## Offen: braucht ein GitHub-Repository

- [ ] Workflows erstmals laufen lassen
- [ ] Private Kontaktadresse in CODE_OF_CONDUCT.md eintragen (vor der Veröffentlichung)
- [ ] Privates Melden von Sicherheitslücken aktivieren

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
