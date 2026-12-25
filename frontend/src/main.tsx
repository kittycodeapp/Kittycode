import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/fredoka';
import './styles/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { bootstrap } from './app/bootstrap';
import { api } from './ipc';
import { errorMessage } from './lib/errors';

const container = document.getElementById('root')!;

bootstrap()
  .then((info) => {
    createRoot(container).render(
      <StrictMode>
        <App mac={info.platform === 'macos'} />
      </StrictMode>,
    );
    requestAnimationFrame(() => requestAnimationFrame(() => void api.appReady()));
  })
  .catch((error: unknown) => {
    // Shown instead of an empty window so that a failed start can be reported.
    console.error(error);
    container.textContent = `KittyCode could not start: ${errorMessage(error)}`;
  });
