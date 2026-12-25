# KittyCode: Projektplan

KittyCode ist eine Open-Source-IDE (MIT) mit Rust/Tauri-2-Kern und React/Monaco-Oberfläche.
Den Namen hat der Eigentümer am 25.12.2026 gewählt, die Domain ist kittycode.dev. Er liegt nah
an KittyCord, das beim Design als Anregung diente. Eine markenrechtliche Prüfung gab es nicht.

## Architektur

```
frontend/ (React, TypeScript, Monaco, Shiki, xterm.js)
    |  Tauri IPC (invoke + Channels)
apps/desktop/src-tauri/   dünne Schicht: nur Commands, Fenster, Menü
    |
crates/  fs  search  git  terminal  protocol  language-server  debugger  settings  extensions
         (ohne Tauri-Abhängigkeit, headless testbar)
```

Entscheidungen:

- **LSP/DAP:** Rust verwaltet Prozesse und Framing. Die Protokolllogik liegt in TypeScript hinter
  einer `Transport`-Schnittstelle, damit sie mit Node gegen echte Server und Adapter getestet wird.
- **Git:** über die `git`-CLI, damit SSH-Schlüssel und Credential-Helper des Nutzers funktionieren.
- **Highlighting:** Shiki (TextMate-Grammatiken wie VS Code) statt Tree-sitter. Monaco braucht
  Tokens, die Shiki für alle Zielsprachen inklusive TSX und TOML fertig liefert.
- **Befehle:** eine Registry speist Palette, Shortcuts, Menüs und Buttons.
- **Sicherheit:** Workspace-Trust, strikte CSP, Extensions in Web Workern mit Rechteprüfung in Rust.
- **Design:** eigene Token pro Theme (`themes/<id>/theme.json`). KittyCord (GPL-3.0) diente nur als
  Inspiration. Es wurde kein Code, CSS oder Asset übernommen.

## Reihenfolge (jede Scheibe läuft in der echten App, bevor die nächste beginnt)

1. Fenster, Layout, Ordner öffnen, Bearbeiten, Speichern, Tabs
2. Befehle, Command Palette, Shortcut-Manager, persistente Einstellungen
3. Zehn Themes mit Live-Vorschau
4. Terminal
5. Git und globale Suche
6. LSP
7. Debugger (DAP)
8. Extensions
9. Branding, Doku, CI, Messwerte

## Designvergleich (24.12.2026)

Angesehen wurden die öffentlichen Seiten selbst. Zed und VS Code wurden nur anhand der dort
gezeigten Bilder beurteilt, nicht als laufende Programme. Übernommen wurde kein Code, CSS oder Asset.

| Beobachtung | Folge für KittyCode |
| --- | --- |
| Zed: wenig Farbe in der Oberfläche, feine Linien, Radien meist 4 px, viel Platz für den Editor | Schwebende, runde Flächen bleiben (im Auftrag verlangt). Dichte-Option ist eine Idee für später |
| Zed und VS Code: Einrückungslinien im Dateibaum bzw. Editor | Einrückungslinien im Explorer ergänzt |
| VS Code: zentrierte Suche in der Titelleiste, Übergänge 0,15–0,18 s | Schon so (0,12–0,16 s) |
| KittyCord-Seite: warmes Fast-Schwarz mit Pink; Theme aus vier Farben | Glass Pink deckt die Stimmung ab. Theme-Baukasten als Idee notiert |

## Verifikation

Entwickelt und geprüft wird in einem Linux-Container: Unit-Tests gegen echte Sprachserver und
Debug-Adapter, End-to-End-Tests gegen die gebaute App. Alles macOS-Spezifische ist dort **nicht**
lauffähig getestet. Die Workflows unter `.github/workflows/` sind geschrieben, aber noch nie
gelaufen.

## Stand

Die Scheiben 1 bis 9 sind umgesetzt. Offene Punkte stehen in [TODO.md](TODO.md), der Prüfstand
jeder Funktion in [docs/status.md](docs/status.md).
