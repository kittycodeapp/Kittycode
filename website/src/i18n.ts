/** The page in English and German. `{name}` is replaced where the text is used. */
export const en = {
  'nav.demo': 'Demo',
  'nav.themes': 'Themes',
  'nav.languages': 'Languages',
  'nav.install': 'Install',
  'nav.other': 'Deutsch',

  'hero.title': 'The code editor that purrs.',
  'hero.text':
    'KittyCode is a free, open source IDE for Windows, macOS and Linux, with a terminal, Git, a debugger and ten themes.',
  'hero.try': 'Try it in your browser',
  'hero.fine': 'MIT license. No account, no telemetry.',

  'download.for': 'Download for {system}',
  'download.mobile': 'KittyCode runs on computers',
  'download.unknown': 'Download KittyCode',
  'download.more': 'Other downloads',
  'download.all': 'All releases v{version}',

  'note.windows': 'Not signed yet: if Windows warns you, choose “More info”, then “Run anyway”.',
  'note.mac-arm':
    'Not notarized yet: allow the first start under System Settings, Privacy & Security, “Open Anyway”. For Intel Macs, pick the Intel file.',
  'note.mac-intel':
    'Not notarized yet: allow the first start under System Settings, Privacy & Security, “Open Anyway”.',
  'note.appimage': 'Make the file executable, then start it.',
  'note.deb': 'Install it with: sudo apt install ./KittyCode-linux-amd64.deb',
  'note.mobile': 'Open this page on your computer to get it.',
  'note.unknown': 'For Windows, macOS and Linux.',

  'demo.start': 'Start the demo',
  'demo.small': 'The demo needs a wider screen. Open this page on a computer.',
  'demo.full': 'Full screen',
  'demo.alt': 'KittyCode with a Rust file, the file explorer and a terminal open',
  'demo.can':
    'This is the real interface on a small made-up project: edit, split, search, commit, change themes, run JavaScript in the terminal. Nothing leaves your browser.',
  'demo.cannot':
    'The app adds your own files and shell, completion from language servers, debugging and extensions.',
  'demo.keys': 'Your browser keeps a few shortcuts, such as closing the tab, for itself.',

  'themes.title': 'Ten themes. Pick one and the page follows.',

  'languages.title': 'Not only Rust',
  'languages.text':
    'KittyCode is written in Rust, and you can write whatever you like in it. Completion and debugging come from programs you install once; KittyCode finds them.',
  'languages.language': 'Language',
  'languages.colors': 'Colors',
  'languages.completion': 'Completion and errors',
  'languages.debugging': 'Debugging',
  'languages.web': 'HTML, CSS, JSON, YAML, TOML, Markdown',
  'languages.other': 'Shell, SQL, XML',
  'languages.yes': 'yes',
  'languages.no': 'no',
  'languages.their': 'their language servers',
  'languages.untried': '{name}, not tried yet',
  'languages.tested':
    'Tried so far: rust-analyzer, typescript-language-server, Pyright, LLDB, GDB and debugpy. The others are set up but untested.',

  'inside.title': 'What is in it',
  'inside.terminal': 'Terminal',
  'inside.terminal.text':
    'Tabs, splits and search, running your own shell: PowerShell, Command Prompt, Git Bash, zsh or bash.',
  'inside.git': 'Git',
  'inside.git.text': 'Changes, diffs, commits, branches, merge conflicts, history and blame.',
  'inside.keys': 'Keyboard',
  'inside.keys.text': 'The shortcuts you know from VS Code, and every one can be changed.',
  'inside.tasks': 'Tasks',
  'inside.tasks.text': 'Runs tasks.json, npm scripts and Cargo from the command palette.',
  'inside.extensions': 'Extensions',
  'inside.extensions.text':
    'Run in a sandbox and ask before they get access. Extensions made for VS Code do not work.',

  'install.title': 'Installing it',
  'install.windows.1': 'Download the setup file and open it.',
  'install.windows.2': 'If SmartScreen appears, choose “More info”, then “Run anyway”.',
  'install.windows.3': 'Click through the steps: license, folder, install, done.',
  'install.mac.1': 'Open the .dmg and drag KittyCode into Applications.',
  'install.mac.2': 'Start it once. macOS refuses, because the app is not notarized.',
  'install.mac.3': 'Open System Settings, Privacy & Security, and choose “Open Anyway”.',
  'install.linux.1': 'Download the AppImage, or the .deb for Debian and Ubuntu.',
  'install.linux.2':
    'AppImage: run chmod +x on it. Package: sudo apt install ./ followed by its name.',
  'install.linux.3': 'Start KittyCode.',
  'install.needs':
    'Needs Windows 10 or 11, macOS 13.3 or newer, or a Linux from 2022 or newer with WebKitGTK 4.1.',

  'faq.title': 'Good to know',
  'faq.finished.q': 'Is it finished?',
  'faq.finished.a':
    'No. This is version {version}, an early one. Expect rough edges, and report them on GitHub.',
  'faq.warning.q': 'Why does my computer warn me?',
  'faq.warning.a':
    'Signing certificates cost money every year, and this project does not have one yet. The source code is public, and GitHub builds the downloads from it.',
  'faq.data.q': 'Does it send data anywhere?',
  'faq.data.a':
    'No telemetry, no account, no update check. If you use Discord, it can show the folder name, line number and language on your profile; the settings switch this off. Otherwise the network is used when you do, for example by git push.',
  'faq.vscode.q': 'Can I use my VS Code extensions?',
  'faq.vscode.a': 'No. KittyCode has its own, smaller extension system.',

  'foot.source': 'Source code',
  'foot.bug': 'Report a bug',
  'foot.license': 'MIT license',
};

export type Key = keyof typeof en;

export const de: Record<Key, string> = {
  'nav.demo': 'Demo',
  'nav.themes': 'Themes',
  'nav.languages': 'Sprachen',
  'nav.install': 'Installieren',
  'nav.other': 'English',

  'hero.title': 'Der Code-Editor, der schnurrt.',
  'hero.text':
    'KittyCode ist eine kostenlose Open-Source-IDE für Windows, macOS und Linux, mit Terminal, Git, Debugger und zehn Themes.',
  'hero.try': 'Im Browser ausprobieren',
  'hero.fine': 'MIT-Lizenz. Kein Konto, keine Telemetrie.',

  'download.for': 'Für {system} herunterladen',
  'download.mobile': 'KittyCode läuft auf Computern',
  'download.unknown': 'KittyCode herunterladen',
  'download.more': 'Andere Downloads',
  'download.all': 'Alle Versionen v{version}',

  'note.windows':
    'Noch nicht signiert: Warnt Windows, klick auf „Weitere Informationen“ und dann „Trotzdem ausführen“.',
  'note.mac-arm':
    'Noch nicht notarisiert: Erlaube den ersten Start unter Systemeinstellungen, Datenschutz & Sicherheit, „Dennoch öffnen“. Für Intel-Macs die Intel-Datei wählen.',
  'note.mac-intel':
    'Noch nicht notarisiert: Erlaube den ersten Start unter Systemeinstellungen, Datenschutz & Sicherheit, „Dennoch öffnen“.',
  'note.appimage': 'Die Datei ausführbar machen und dann starten.',
  'note.deb': 'Installieren mit: sudo apt install ./KittyCode-linux-amd64.deb',
  'note.mobile': 'Öffne diese Seite auf deinem Computer, um KittyCode zu laden.',
  'note.unknown': 'Für Windows, macOS und Linux.',

  'demo.start': 'Demo starten',
  'demo.small': 'Die Demo braucht einen breiteren Bildschirm. Öffne die Seite am Computer.',
  'demo.full': 'Vollbild',
  'demo.alt': 'KittyCode mit einer Rust-Datei, dem Explorer und einem Terminal',
  'demo.can':
    'Das ist die echte Oberfläche mit einem kleinen erfundenen Projekt: bearbeiten, teilen, suchen, committen, Themes wechseln, JavaScript im Terminal ausführen. Nichts verlässt deinen Browser.',
  'demo.cannot':
    'Die App bringt dazu deine eigenen Dateien und deine Shell, Vervollständigung durch Sprachserver, Debugging und Erweiterungen.',
  'demo.keys': 'Ein paar Tastenkürzel, etwa zum Schließen des Tabs, behält der Browser für sich.',

  'themes.title': 'Zehn Themes. Such eins aus, die Seite zieht mit.',

  'languages.title': 'Nicht nur Rust',
  'languages.text':
    'KittyCode ist in Rust geschrieben, aber du kannst darin schreiben, was du willst. Vervollständigung und Debugging kommen von Programmen, die du einmal installierst; KittyCode findet sie.',
  'languages.language': 'Sprache',
  'languages.colors': 'Farben',
  'languages.completion': 'Vervollständigung und Fehler',
  'languages.debugging': 'Debugging',
  'languages.web': 'HTML, CSS, JSON, YAML, TOML, Markdown',
  'languages.other': 'Shell, SQL, XML',
  'languages.yes': 'ja',
  'languages.no': 'nein',
  'languages.their': 'deren Sprachserver',
  'languages.untried': '{name}, noch nicht erprobt',
  'languages.tested':
    'Bisher erprobt: rust-analyzer, typescript-language-server, Pyright, LLDB, GDB und debugpy. Die anderen sind eingerichtet, aber ungetestet.',

  'inside.title': 'Was drin ist',
  'inside.terminal': 'Terminal',
  'inside.terminal.text':
    'Tabs, Teilen und Suche, mit deiner eigenen Shell: PowerShell, Eingabeaufforderung, Git Bash, zsh oder bash.',
  'inside.git': 'Git',
  'inside.git.text': 'Änderungen, Diffs, Commits, Branches, Merge-Konflikte, Verlauf und Blame.',
  'inside.keys': 'Tastatur',
  'inside.keys.text': 'Die Kürzel, die du aus VS Code kennst, und jedes lässt sich ändern.',
  'inside.tasks': 'Aufgaben',
  'inside.tasks.text': 'Führt tasks.json, npm-Skripte und Cargo über die Befehlspalette aus.',
  'inside.extensions': 'Erweiterungen',
  'inside.extensions.text':
    'Laufen abgeschottet und fragen, bevor sie Zugriff bekommen. Erweiterungen für VS Code funktionieren nicht.',

  'install.title': 'So installierst du es',
  'install.windows.1': 'Lade die Setup-Datei herunter und öffne sie.',
  'install.windows.2':
    'Erscheint SmartScreen, klick auf „Weitere Informationen“ und dann „Trotzdem ausführen“.',
  'install.windows.3': 'Klick dich durch: Lizenz, Ordner, Installieren, Fertig.',
  'install.mac.1': 'Öffne die .dmg und zieh KittyCode in den Ordner „Programme“.',
  'install.mac.2': 'Starte es einmal. macOS lehnt ab, weil die App nicht notarisiert ist.',
  'install.mac.3':
    'Öffne Systemeinstellungen, Datenschutz & Sicherheit, und wähle „Dennoch öffnen“.',
  'install.linux.1': 'Lade das AppImage oder für Debian und Ubuntu das .deb herunter.',
  'install.linux.2':
    'AppImage: mit chmod +x ausführbar machen. Paket: sudo apt install ./ und dahinter der Dateiname.',
  'install.linux.3': 'Starte KittyCode.',
  'install.needs':
    'Braucht Windows 10 oder 11, macOS 13.3 oder neuer, oder ein Linux ab 2022 mit WebKitGTK 4.1.',

  'faq.title': 'Gut zu wissen',
  'faq.finished.q': 'Ist es fertig?',
  'faq.finished.a':
    'Nein. Das ist Version {version}, eine frühe. Rechne mit Ecken und Kanten und melde sie auf GitHub.',
  'faq.warning.q': 'Warum warnt mich mein Computer?',
  'faq.warning.a':
    'Zertifikate zum Signieren kosten jedes Jahr Geld, und dieses Projekt hat noch keins. Der Quellcode ist öffentlich, und GitHub baut die Downloads daraus.',
  'faq.data.q': 'Werden Daten irgendwohin gesendet?',
  'faq.data.a':
    'Keine Telemetrie, kein Konto, keine Update-Prüfung. Wenn du Discord nutzt, kann dein Profil Ordnernamen, Zeilennummer und Sprache zeigen; in den Einstellungen lässt sich das abschalten. Sonst wird das Netz nur genutzt, wenn du es nutzt, etwa mit git push.',
  'faq.vscode.q': 'Kann ich meine VS-Code-Erweiterungen verwenden?',
  'faq.vscode.a': 'Nein. KittyCode hat ein eigenes, kleineres Erweiterungssystem.',

  'foot.source': 'Quellcode',
  'foot.bug': 'Fehler melden',
  'foot.license': 'MIT-Lizenz',
};

export type Language = 'en' | 'de';
export const DICTIONARIES: Record<Language, Record<Key, string>> = { en, de };

export const fill = (text: string, values: Record<string, string>): string =>
  text.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
