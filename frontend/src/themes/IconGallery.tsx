/** Cards to choose the icons of files and folders, each showing what it looks like. */
import { Check } from 'lucide-react';
import { FileIcon } from '../components/FileIcon';
import { FolderIcon } from '../components/FolderIcon';
import { FILE_ICON_STYLES, FOLDER_ICON_STYLES } from '../components/iconStyles';
import { updateSetting, useSetting } from '../settings/store';

const FILES = ['main.rs', 'app.ts', 'index.html', 'style.css', 'tool.py'];
const FOLDERS = ['src', 'tests', 'docs', 'assets'];

function Choice({
  setting,
  label,
  styles,
  sample,
}: {
  setting: string;
  label: string;
  styles: { value: string; label: string }[];
  sample: (look: string) => React.ReactNode;
}) {
  const chosen = useSetting<string>(setting);
  return (
    <>
      <h3>{label}</h3>
      <div className="icon-gallery" role="radiogroup" aria-label={label}>
        {styles.map((style) => (
          <button
            key={style.value}
            role="radio"
            aria-checked={style.value === chosen}
            className={`icon-card${style.value === chosen ? ' active' : ''}`}
            data-icons={style.value}
            onClick={() => void updateSetting(setting, style.value)}
          >
            <span className="icon-sample">{sample(style.value)}</span>
            <span className="theme-name">
              {style.label}
              {style.value === chosen && <Check size={14} />}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

export function IconGallery() {
  return (
    <>
      <Choice
        setting="workbench.fileIcons"
        label="File icons"
        styles={FILE_ICON_STYLES}
        sample={(look) => FILES.map((path) => <FileIcon key={path} path={path} look={look} />)}
      />
      <Choice
        setting="workbench.folderIcons"
        label="Folder icons"
        styles={FOLDER_ICON_STYLES}
        sample={(look) =>
          look === 'none' ? (
            <span className="muted">Arrows only</span>
          ) : (
            FOLDERS.map((name, i) => (
              <FolderIcon key={name} name={name} open={i === 0} look={look} />
            ))
          )
        }
      />
    </>
  );
}
