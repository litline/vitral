// The page of Vitral is the one of the server, so it always has the last version. Here, only what is seen until it
// answers
const TEXTS = navigator.language.startsWith('es')
    ? {
          opening: 'Abriendo Vitral…',
          failed: 'No se puede conectar con Vitral.',
          again: 'Reintentar',
          minimize: 'Minimizar',
          toggle_maximize: 'Maximizar',
          close: 'Cerrar la ventana',
      }
    : {
          opening: 'Opening Vitral…',
          failed: 'Vitral can not be reached.',
          again: 'Try again',
          minimize: 'Minimize',
          toggle_maximize: 'Maximize',
          close: 'Close window',
      };
const to = new URLSearchParams(location.search).get('to');
const text = document.getElementById('text');
const again = document.getElementById('again');
const { invoke } = window.__TAURI_INTERNALS__;

async function open() {
    text.textContent = TEXTS.opening;
    again.hidden = true;
    document.body.classList.add('opening');

    try {
        await fetch(new URL('/health-check', to), {
            mode: 'no-cors',
            cache: 'no-store',
            signal: AbortSignal.timeout(15_000),
        });
        location.replace(to);
    } catch {
        document.body.classList.remove('opening');
        text.textContent = TEXTS.failed;
        again.hidden = false;
    }
}

/** The bar of the window. Phones do not have one */
async function frame() {
    if (navigator.userAgent.includes('Android')) {
        return;
    }

    document.querySelectorAll('[data-does]').forEach((button) => {
        const { does } = button.dataset;

        button.ariaLabel = TEXTS[does];
        button.addEventListener('click', () => void invoke(`plugin:window|${does}`));
    });
    await invoke('frame');
    document.getElementById('bar').hidden = false;
}

document.documentElement.lang = navigator.language;
again.textContent = TEXTS.again;
again.addEventListener('click', open);
frame().catch(() => {});
void open();
