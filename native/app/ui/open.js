// The page of Vitral is the one of the server, so it always has the last version. Here, only what is seen until it
// answers
const TEXTS = navigator.language.startsWith('es')
    ? { opening: 'Abriendo Vitral…', failed: 'No se puede conectar con Vitral.', again: 'Reintentar' }
    : { opening: 'Opening Vitral…', failed: 'Vitral can not be reached.', again: 'Try again' };
const to = new URLSearchParams(location.search).get('to');
const text = document.getElementById('text');
const again = document.getElementById('again');

async function open() {
    text.textContent = TEXTS.opening;
    again.hidden = true;

    try {
        await fetch(new URL('/health-check', to), {
            mode: 'no-cors',
            cache: 'no-store',
            signal: AbortSignal.timeout(15_000),
        });
        location.replace(to);
    } catch {
        text.textContent = TEXTS.failed;
        again.hidden = false;
    }
}

document.documentElement.lang = navigator.language;
again.textContent = TEXTS.again;
again.addEventListener('click', open);
void open();
